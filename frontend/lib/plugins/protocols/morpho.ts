import 'server-only';
import type { Hex } from 'viem';
import { SUPPORTED_TOKENS } from '@/constants/tokens';
import type { DefillamaPool } from '@/lib/data/defillama';
import {
  fetchListedMorphoV2Vaults,
  fetchListedMorphoVaults,
  fetchMorphoVaultPositions,
  type ListedMorphoVault,
} from '@/lib/data/morphoApi';
import { BuildRefusal } from '@/lib/plugins/errors';
import type { ChainId, RawPosition, TxBuildParams, UnsignedTx } from '@/types/shared';
import { evmChainId } from '../chains/metadata';
import { approveTx } from '../erc20';
import type { DepositTarget, ProtocolPlugin } from '../types/protocol-plugin';
import { readAmount, resolveToken } from './stepParams';
import { depositCall, redeemCall, withdrawCall } from './vaultCalls';

/** Simulation would not catch a wrong vault: a call to an address without code succeeds. */
async function assertListedVault(chainId: number, vaultAddress: string, assetAddress: string) {
  const vaults = await fetchListedMorphoVaults(chainId).catch((err) => {
    console.error('[morpho] could not read the vault list:', err);
    throw new BuildRefusal(
      'Verdant could not check this vault with Morpho. Nothing was sent. Please try again.',
    );
  });
  const isListed = vaults.some(
    (v) =>
      v.address.toLowerCase() === vaultAddress.toLowerCase() &&
      v.asset.toLowerCase() === assetAddress.toLowerCase(),
  );
  if (!isListed) {
    throw new BuildRefusal('Morpho does not list this vault for this token. Choose another vault.');
  }
}

async function fetchPositions(address: string, chain: ChainId): Promise<RawPosition[]> {
  const chainId = evmChainId(chain);
  if (!chainId) return [];

  const held = await fetchMorphoVaultPositions(address, chainId);
  return held.flatMap((position) => {
    const { vaultAddress, vaultName, assetAddress, assetSymbol, assetPriceUsd, shares } = position;
    const amount = Number(position.assets) / 10 ** position.assetDecimals;
    if (amount <= 0) return [];

    if (assetPriceUsd === null) {
      console.warn(
        `[morpho] no USD price for ${assetSymbol} in vault ${vaultAddress}; reporting $0`,
      );
    }
    return {
      id: `morpho-supply-${chain}-${vaultAddress}`,
      protocol: 'morpho',
      chain,
      asset: assetSymbol,
      assetAddress,
      amount,
      amountUsd: amount * (assetPriceUsd ?? 0),
      currentApy: position.apy,
      positionType: 'supply',
      claimableRewards: [],
      metadata: { vaultAddress, vaultName, shares },
    };
  });
}

async function buildTx(params: TxBuildParams): Promise<UnsignedTx[]> {
  const { action, chain, asset, userAddress, extraParams } = params;
  const chainId = evmChainId(chain);
  if (!chainId) throw new Error(`Morpho is not supported on ${chain}`);

  const vault = extraParams?.vaultAddress as string | undefined;
  if (!vault) {
    throw new Error('Morpho buildTx requires extraParams.vaultAddress (the MetaMorpho vault)');
  }

  const token = resolveToken(asset, chain);
  const { isMax, units, shown } = readAmount(params, token.decimals);
  const user = userAddress as Hex;
  const callVault = (data: Hex, description: string): UnsignedTx => ({
    chainId,
    to: vault,
    data,
    value: 0n,
    description,
  });

  switch (action) {
    case 'supply':
      await assertListedVault(chainId, vault, token.address);
      return [
        approveTx({
          chainId,
          token: token.address,
          spender: vault,
          amount: units,
          description: `Approve Morpho vault to spend ${shown}`,
        }),
        callVault(depositCall(units, user), `Supply ${shown} to Morpho`),
      ];
    case 'withdraw':
      return [
        isMax
          ? callVault(redeemCall(units, user), `Withdraw all ${asset} from Morpho`)
          : callVault(withdrawCall(units, user), `Withdraw ${shown} from Morpho`),
      ];
    default:
      throw new Error(`Unsupported action ${action} on Morpho plugin`);
  }
}

/** By key, leaving out every item whose key another item has too. */
function indexUnique<T>(items: T[], keyOf: (item: T) => string): Map<string, T> {
  const index = new Map<string, T>();
  const repeated = new Set<string>();
  for (const item of items) {
    const key = keyOf(item);
    if (index.has(key)) repeated.add(key);
    index.set(key, item);
  }
  for (const key of repeated) index.delete(key);
  return index;
}

/** A symbol as DefiLlama rewrites it (`formatSymbol` in its yield-server). */
const llamaSymbol = (symbol: string) =>
  symbol
    .replace(/[_+:/]/g, '-')
    .replace(/\s/g, '')
    .toUpperCase();

const matchKey = (symbol: string, asset?: string) =>
  `${llamaSymbol(symbol)}:${asset?.toLowerCase()}`;

function tokenAt(address: string, chain: ChainId): string | undefined {
  return Object.values(SUPPORTED_TOKENS).find(
    (t) => t.addresses[chain]?.toLowerCase() === address.toLowerCase(),
  )?.symbol;
}

/**
 * DefiLlama gives a pool its vault's symbol and token, but not the vault's address. A pool
 * is offered only when exactly one listed vault fits it, V2 vaults included, and no other pool
 * fits that vault. Otherwise one vault would be shown with the rate of another.
 */
async function findDepositTargets(
  pools: DefillamaPool[],
  chain: ChainId,
): Promise<DepositTarget[]> {
  const chainId = evmChainId(chain);
  if (pools.length === 0 || !chainId) return [];

  const [vaults, v2Vaults] = await Promise.all([
    fetchListedMorphoVaults(chainId),
    fetchListedMorphoV2Vaults(chainId),
  ]).catch((err): ListedMorphoVault[][] => {
    console.error('Morpho vaults are left out, because their list did not load:', err);
    return [[], []];
  });
  const vaultByKey = indexUnique(
    [...vaults, ...v2Vaults].map((vault) => ({ vault, isV2: v2Vaults.includes(vault) })),
    ({ vault }) => matchKey(vault.symbol, vault.asset),
  );
  const poolByKey = indexUnique(pools, (p) => matchKey(p.symbol, p.underlyingTokens?.[0]));

  return [...poolByKey].flatMap(([key, pool]) => {
    const match = vaultByKey.get(key);
    if (!match || match.isV2) return [];
    const { vault } = match;
    const token = tokenAt(vault.asset, chain);
    if (!token) return [];
    return {
      pool,
      token,
      name: vault.name || vault.symbol,
      receiptToken: vault.symbol,
      vaultAddress: vault.address,
    };
  });
}

export const morphoPlugin: ProtocolPlugin = {
  id: 'morpho',
  displayName: 'Morpho',
  supportedChains: ['ethereum', 'arbitrum', 'base'],
  defillamaSlug: 'morpho-blue',
  findDepositTargets,
  fetcher: { fetchPositions },
  builder: { buildTx },
};
