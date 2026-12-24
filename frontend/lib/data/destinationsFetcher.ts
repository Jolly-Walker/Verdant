import 'server-only';
import { LISTED_VAULTS } from '@/constants/vaults';
import { CHAIN_REGISTRY } from '@/lib/plugins/chains';
import { PROTOCOL_REGISTRY } from '@/lib/plugins/protocols';
import type { ChainPlugin } from '@/lib/plugins/types/chain-plugin';
import type { DepositTarget, ProtocolPlugin } from '@/lib/plugins/types/protocol-plugin';
import type { DepositDestination } from '@/lib/sequenceBuilder/types';
import { checkVault } from '@/lib/server/vaultChecks';
import type { ChainId } from '@/types/shared';
import { type DefillamaPool, fetchPoolApys } from './defillama';

const MIN_TVL_USD = 1_000_000;
const PAIR_CATEGORIES = ['liquidity pool', 'lp'];
const DEPOSIT_CATEGORIES = ['lending', 'cdp', 'staking', 'yield', 'restaking'];

function isEligible({ tvlUsd, exposure, category }: DefillamaPool): boolean {
  if (tvlUsd < MIN_TVL_USD || exposure === 'multi') return false;
  if (!category) return true;
  const isOneOf = (names: string[]) => names.some((name) => category.toLowerCase().includes(name));
  return isOneOf(DEPOSIT_CATEGORIES) && !isOneOf(PAIR_CATEGORIES);
}

/** DefiLlama has no field for a lock-up, only free text that may mention one. */
function lockOf({ poolMeta }: DefillamaPool) {
  if (!poolMeta || !/lock|vest|unbonding|cooldown/i.test(poolMeta)) {
    return { lockPeriodDays: null, lockDescription: null };
  }
  const days = poolMeta.match(/(\d+)\s*-?\s*d/i);
  return { lockPeriodDays: days && Number(days[1]), lockDescription: poolMeta };
}

/** DefiLlama returns percentages; Verdant counts in decimals. */
function ratesOf(pool: DefillamaPool) {
  const decimal = (percent: number | null) => (percent === null ? null : percent / 100);
  return {
    apy: pool.apy / 100,
    apyMean30d: decimal(pool.apyMean30d),
    apyBase: decimal(pool.apyBase),
    apyReward: decimal(pool.apyReward),
  };
}

const feedFieldsOf = (pool: DefillamaPool) => ({
  id: pool.pool,
  ...ratesOf(pool),
  ...lockOf(pool),
  apyType: 'variable' as const,
  rewardTokens: pool.rewardTokens ?? [],
});

const isSame = (a: string, b: string | undefined) => a.toLowerCase() === b?.toLowerCase();

async function fetchProtocolDestinations(
  pools: DefillamaPool[],
  protocol: ProtocolPlugin,
  chain: ChainPlugin,
): Promise<[DefillamaPool, DepositDestination][]> {
  if (protocol.unavailableReason || !protocol.findDepositTargets) return [];
  const targets = await protocol.findDepositTargets(
    pools.filter(
      (p) => isSame(p.project, protocol.defillamaSlug) && isSame(p.chain, chain.defillamaChain),
    ),
    chain.id,
  );
  return targets
    .filter(({ pool }) => isEligible(pool))
    .map(({ pool, token, name, receiptToken, vaultAddress }: DepositTarget) => [
      pool,
      {
        ...feedFieldsOf(pool),
        protocol: protocol.id,
        chain: chain.id,
        token,
        displayName: `${protocol.displayName} — ${name}`,
        vaultAddress,
        outputTokenSymbol: receiptToken,
        tvlUsd: pool.tvlUsd,
      },
    ]);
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
          ...feedFieldsOf(pool),
          protocol: 'erc4626',
          chain: vault.chain,
          token: vault.asset,
          displayName: vault.name,
          outputTokenSymbol: `${vault.name} shares`,
          tvlUsd: check.depositsUsd,
          vaultAddress: vault.address,
          vaultHistory: {
            shareValueChange30d: check.shareValueChange30d,
            depositsChange90d: check.depositsChange90d,
          },
        },
      ];
    }),
  );
  return found.flat().sort((a, b) => a.displayName.localeCompare(b.displayName));
}

/**
 * Everywhere a deposit can go: protocol pools by rate, then the checked vaults by name,
 * because Verdant does not rank those.
 */
export async function fetchDepositDestinations(
  filterToken?: string,
  filterChain?: ChainId,
): Promise<DepositDestination[]> {
  const pools = await fetchPoolApys();
  const chains = Object.values(CHAIN_REGISTRY).filter((c) => !filterChain || c.id === filterChain);

  const found = await Promise.all(
    Object.values(PROTOCOL_REGISTRY).flatMap((protocol) =>
      chains.map((chain) => fetchProtocolDestinations(pools, protocol, chain)),
    ),
  );
  const byPool = new Map(found.flat());
  const inFeedOrder = pools.flatMap((pool) => byPool.get(pool) ?? []);

  return [
    ...inFeedOrder
      .filter((d) => !filterToken || isSame(d.token, filterToken))
      .sort((a, b) => b.apy - a.apy),
    ...(await fetchVaultDestinations(pools, filterToken, filterChain)),
  ];
}
