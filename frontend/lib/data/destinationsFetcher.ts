import 'server-only';
import { SUPPORTED_TOKENS } from '@/constants/tokens';
import { LISTED_VAULTS } from '@/constants/vaults';
import { CHAIN_REGISTRY } from '@/lib/plugins/chains';
import { PROTOCOL_REGISTRY } from '@/lib/plugins/protocols';
import type { DepositDestination } from '@/lib/sequenceBuilder/types';
import { checkVault } from '@/lib/server/vaultChecks';
import type { ChainId, ProtocolId } from '@/types/shared';
import { type DefillamaPool, fetchPoolApys } from './defillama';
import { fetchListedMorphoVaults, type ListedMorphoVault } from './morphoApi';

const MIN_TVL_USD = 1_000_000;
const EXCLUDED_CATEGORIES = ['Liquidity Pool', 'LP'];
const INCLUDED_EXPOSURE: Array<DefillamaPool['exposure']> = ['single', null];

// DeFi Llama category strings that correspond to lending/supply/staking
const INCLUDED_CATEGORIES = ['Lending', 'CDP', 'Staking', 'Yield', 'Restaking'];

/**
 * Derives a Verdant ChainId from DeFi Llama's chain name string.
 * Built from the chain registry — no hardcoding.
 */
function buildChainLookup(): Record<string, ChainId> {
  const lookup: Record<string, ChainId> = {};
  for (const plugin of Object.values(CHAIN_REGISTRY)) {
    lookup[plugin.defillamaChain.toLowerCase()] = plugin.id;
  }
  return lookup;
}

/**
 * Builds a lookup from DeFi Llama project slug → ProtocolId.
 * Derived from the protocol registry — no hardcoding.
 */
function buildProtocolLookup(): Record<string, ProtocolId> {
  const lookup: Record<string, ProtocolId> = {};
  for (const plugin of Object.values(PROTOCOL_REGISTRY)) {
    if (plugin.defillamaSlug) lookup[plugin.defillamaSlug.toLowerCase()] = plugin.id;
  }
  return lookup;
}

/**
 * Extracts the primary input token symbol from a DeFi Llama pool symbol.
 *
 * DeFi Llama symbols are varied:
 *   'USDC'               → 'USDC'
 *   'USDC-WETH'          → null (LP, excluded by exposure filter already)
 *   'WETH (Re7 WETH)'    → 'WETH'
 *   'DAI+'               → 'DAI'
 *
 * Returns null if the symbol appears to be multi-asset.
 */
function extractInputToken(symbol: string): string | null {
  if (symbol.includes('-')) return null; // LP pair
  const cleaned = symbol
    .replace(/\(.*?\)/g, '') // remove parenthetical annotations
    .replace(/[+*]/g, '') // remove modifier characters
    .trim()
    .toUpperCase();
  if (!cleaned) return null;
  return cleaned;
}

/**
 * Derives a display name from the pool data.
 * Format: '{ProtocolDisplayName} — {poolMeta or symbol}'
 */
function buildDisplayName(pool: DefillamaPool, protocolDisplayName: string, token: string): string {
  if (pool.poolMeta) {
    // poolMeta contains vault-specific names like 'Gauntlet USDC Core'
    return `${protocolDisplayName} — ${pool.poolMeta}`;
  }
  // Fall back to the already-extracted token symbol
  return `${protocolDisplayName} — ${token}`;
}

// Receipt-token symbol prefix per protocol (e.g. aUSDC, eUSDC)
const RECEIPT_TOKEN_PREFIX: Partial<Record<ProtocolId, string>> = {
  aave: 'a',
  euler: 'e',
};

/**
 * Extracts lock period information from a pool.
 *
 * DeFi Llama does not have a structured lock field. We use poolMeta
 * text analysis as the signal: pools with lock/vesting language in
 * poolMeta have a non-null lockDescription. Exact day count is
 * extracted if a number precedes 'day' or 'd' in the meta text.
 */
function extractLockInfo(pool: DefillamaPool): {
  lockPeriodDays: number | null;
  lockDescription: string | null;
} {
  if (!pool.poolMeta) return { lockPeriodDays: null, lockDescription: null };

  const meta = pool.poolMeta.toLowerCase();
  const lockKeywords = ['lock', 'vest', 'locked', 'vesting', 'unbonding', 'cooldown'];
  const hasLock = lockKeywords.some((kw) => meta.includes(kw));

  if (!hasLock) return { lockPeriodDays: null, lockDescription: null };

  // Try to extract a day count: "90d", "90 days", "90-day"
  const dayMatch = meta.match(/(\d+)\s*-?\s*d(ay)?s?/);
  const lockPeriodDays = dayMatch ? parseInt(dayMatch[1], 10) : null;

  return {
    lockPeriodDays,
    lockDescription: pool.poolMeta, // show the original text in the UI
  };
}

/**
 * Filters a DeFi Llama pool against Verdant's inclusion criteria. The feed says
 * nothing about audits: only protocols in the registry are offered, and that is
 * the vetting.
 */
function isEligible(pool: DefillamaPool): boolean {
  // Must be above TVL floor
  if (pool.tvlUsd < MIN_TVL_USD) return false;

  // Must be single-asset exposure (excludes LPs)
  if (!INCLUDED_EXPOSURE.includes(pool.exposure)) return false;

  const category = pool.category?.toLowerCase();
  if (category) {
    // Must not be an LP category even if exposure was null
    if (EXCLUDED_CATEGORIES.some((c) => category.includes(c.toLowerCase()))) return false;
    // Must be a lending/supply/staking category (uncategorised pools pass)
    if (!INCLUDED_CATEGORIES.some((c) => category.includes(c.toLowerCase()))) return false;
  }

  // Parseable single-asset symbol is re-checked in the main loop (extractInputToken)

  return true;
}

/** A vault's symbol as DefiLlama writes it (`formatSymbol` in its yield-server). */
const llamaSymbol = (symbol: string) =>
  symbol
    .replace(/[_+:/]/g, '-')
    .replace(/\s/g, '')
    .toUpperCase();

/**
 * Finds the vault behind each Morpho pool, by pool id. DefiLlama names a pool after
 * its vault and gives the token, but not the vault's address. A pool is left out
 * unless exactly one listed vault fits it and no other pool fits that vault.
 */
async function matchMorphoVaults(
  pools: DefillamaPool[],
  chainId: ChainId,
): Promise<Map<string, ListedMorphoVault>> {
  const matches = new Map<string, ListedMorphoVault>();
  const evmChainId = CHAIN_REGISTRY[chainId].chainIdOrNetwork;
  if (pools.length === 0 || typeof evmChainId !== 'number') return matches;

  let vaults: ListedMorphoVault[];
  try {
    vaults = await fetchListedMorphoVaults(evmChainId);
  } catch (err) {
    console.error('Morpho vaults are left out, because their list did not load:', err);
    return matches;
  }

  const keyOf = (symbol: string, asset?: string) =>
    `${llamaSymbol(symbol)}:${asset?.toLowerCase()}`;
  const poolKey = (p: DefillamaPool) => keyOf(p.symbol, p.underlyingTokens?.[0]);
  for (const pool of pools) {
    const fits = vaults.filter((v) => keyOf(v.symbol, v.asset) === poolKey(pool));
    const isOnlyPool = pools.filter((p) => poolKey(p) === poolKey(pool)).length === 1;
    if (fits.length === 1 && isOnlyPool) matches.set(pool.pool, fits[0]);
  }
  return matches;
}

function tokenByAddress(address: string, chain: ChainId): string | null {
  const token = Object.values(SUPPORTED_TOKENS).find(
    (t) => t.addresses[chain]?.toLowerCase() === address.toLowerCase(),
  );
  return token?.symbol ?? null;
}

/**
 * Fetches all deposit destinations across all registered protocols and chains.
 * Cached at the DeFi Llama fetch layer (15 min).
 *
 * @param filterToken  Optional — filter to a specific token symbol (e.g. 'USDC')
 * @param filterChain  Optional — filter to a specific chain
 */
export async function fetchDepositDestinations(
  filterToken?: string,
  filterChain?: ChainId,
): Promise<DepositDestination[]> {
  const pools = await fetchPoolApys();
  const chainLookup = buildChainLookup();
  const protocolLookup = buildProtocolLookup();

  const destinations: DepositDestination[] = [];

  // Before the size filter: a small pool with the same name still makes a match unsure.
  const morphoVaults = new Map<string, ListedMorphoVault>();
  await Promise.all(
    Object.values(CHAIN_REGISTRY)
      .filter((c) => !filterChain || c.id === filterChain)
      .map(async (c) => {
        const chainPools = pools.filter(
          (p) =>
            protocolLookup[p.project.toLowerCase()] === 'morpho' &&
            chainLookup[p.chain.toLowerCase()] === c.id,
        );
        const matches = await matchMorphoVaults(chainPools, c.id);
        for (const [poolId, vault] of matches) morphoVaults.set(poolId, vault);
      }),
  );

  for (const pool of pools) {
    if (!isEligible(pool)) continue;

    // Match chain
    const chainId = chainLookup[pool.chain.toLowerCase()];
    if (!chainId) continue; // chain not supported by Verdant
    if (filterChain && chainId !== filterChain) continue;

    // Match protocol
    const protocolId = protocolLookup[pool.project.toLowerCase()];
    if (!protocolId) continue; // protocol not registered
    const protocolPlugin = PROTOCOL_REGISTRY[protocolId];

    if (protocolPlugin.unavailableReason) continue;

    // The Aave plugin deposits into each chain's main market. The feed names every
    // other one in `poolMeta` (Umbrella, Prime, Horizon), so offering them would
    // show a rate the deposit does not earn.
    if (protocolId === 'aave' && pool.poolMeta) continue;

    // Ensure the protocol supports supply/deposit operations
    if (!protocolPlugin.supportedPositionTypes.includes('supply')) continue;

    // Match token
    const vault = morphoVaults.get(pool.pool);
    if (protocolId === 'morpho' && !vault) continue;
    const token = vault ? tokenByAddress(vault.asset, chainId) : extractInputToken(pool.symbol);
    if (!token) continue;
    if (filterToken && token.toUpperCase() !== filterToken.toUpperCase()) continue;

    const { lockPeriodDays, lockDescription } = extractLockInfo(pool);

    // Derive receipt token outputTokenSymbol (e.g. aUSDC, eUSDC)
    const receiptPrefix = RECEIPT_TOKEN_PREFIX[protocolId];
    const outputTokenSymbol = receiptPrefix
      ? `${receiptPrefix}${token}`
      : (vault?.symbol ?? pool.symbol);

    destinations.push({
      id: pool.pool, // DeFi Llama UUID — stable
      protocol: protocolId,
      chain: chainId,
      token,
      ...ratesOf(pool),
      displayName: vault
        ? `${protocolPlugin.displayName} — ${vault.name || vault.symbol}`
        : buildDisplayName(pool, protocolPlugin.displayName, token),
      vaultAddress: vault?.address,
      outputTokenSymbol,
      apyType: 'variable',
      tvlUsd: pool.tvlUsd,
      rewardTokens: pool.rewardTokens ?? [],
      lockPeriodDays,
      lockDescription,
    });
  }

  // Sort: highest current APY first. The checked vaults follow by name, because
  // Verdant does not rank them.
  return [
    ...destinations.sort((a, b) => b.apy - a.apy),
    ...(await fetchVaultDestinations(pools, filterToken, filterChain)),
  ];
}

/** The listed vaults that pass their checks now. One without a known rate is left out. */
async function fetchVaultDestinations(
  pools: DefillamaPool[],
  filterToken?: string,
  filterChain?: ChainId,
): Promise<DepositDestination[]> {
  const wanted = LISTED_VAULTS.filter(
    (v) =>
      !v.closed &&
      (!filterToken || v.asset === filterToken.toUpperCase()) &&
      (!filterChain || v.chain === filterChain),
  );
  const found = await Promise.all(
    wanted.map(async (vault): Promise<DepositDestination[]> => {
      const pool = pools.find((p) => p.pool === vault.poolId);
      if (!pool) return [];
      const check = await checkVault(vault);
      if (!check.ok) {
        console.warn(`[vaults] not offered on ${vault.chain}: ${check.problem}`);
        return [];
      }
      return [
        {
          id: pool.pool,
          protocol: 'erc4626',
          chain: vault.chain,
          token: vault.asset,
          ...ratesOf(pool),
          displayName: vault.name,
          outputTokenSymbol: `${vault.name} shares`,
          apyType: 'variable',
          tvlUsd: check.depositsUsd,
          vaultAddress: vault.address,
          vaultHistory: {
            shareValueChange30d: check.shareValueChange30d,
            depositsChange90d: check.depositsChange90d,
          },
          rewardTokens: pool.rewardTokens ?? [],
          ...extractLockInfo(pool),
        },
      ];
    }),
  );
  return found.flat().sort((a, b) => a.displayName.localeCompare(b.displayName));
}

/** DefiLlama returns percentages; Verdant counts in decimals. */
function ratesOf(pool: DefillamaPool) {
  const decimal = (percent: number | null) => (percent != null ? percent / 100 : null);
  return {
    apy: pool.apy / 100,
    apyMean30d: decimal(pool.apyMean30d),
    apyBase: decimal(pool.apyBase),
    apyReward: decimal(pool.apyReward),
  };
}
