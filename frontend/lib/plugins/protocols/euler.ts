import 'server-only';
import { encodeFunctionData, erc4626Abi, type Hex, parseAbi } from 'viem';
import { SUPPORTED_TOKENS } from '@/constants/tokens';
import { findPoolApy } from '@/lib/data/defillama';
import { fetchTokenPrices } from '@/lib/data/prices';
import { getPublicClient } from '@/lib/server/rpc';
import type { ChainId, RawPosition, TxBuildParams, UnsignedTx } from '@/types/shared';
import { CHAIN_DISPLAY_MAP } from '../chains/metadata';
import { approveTx } from '../erc20';
import type { ProtocolPlugin } from '../types/protocol-plugin';
import { merklRewards } from './merklRewards';
import { PROTOCOL_DISPLAY_MAP } from './metadata';
import { readAmount, resolveToken } from './stepParams';
import { depositCall, redeemCall, withdrawCall } from './vaultCalls';

const DEFILLAMA_SLUG = 'euler-v2';

const DEBT_ABI = parseAbi([
  'function borrow(uint256 amount, address receiver)',
  'function repay(uint256 amount, address receiver)',
  'function debtOf(address account) view returns (uint256)',
]);

/**
 * Vault per token symbol on Ethereum. Empty on purpose: nothing Euler publishes says
 * which of a token's vaults is meant, and a deposit to a wrong address is lost.
 */
export const EULER_CURATED_VAULTS: Record<string, string> = {};

async function fetchPositions(address: string, chain: ChainId): Promise<RawPosition[]> {
  if (chain !== 'ethereum') return [];
  const tokens = Object.values(SUPPORTED_TOKENS).filter((t) => EULER_CURATED_VAULTS[t.symbol]);
  if (tokens.length === 0) return [];

  const user = address as Hex;
  const client = getPublicClient(chain);
  const prices = await fetchTokenPrices(tokens.map((t) => `coingecko:${t.coingeckoId}`)).catch(
    (): Record<string, number> => ({}),
  );

  const byToken = await Promise.all(
    tokens.map(async (token) => {
      const positions: RawPosition[] = [];
      const vault = { address: EULER_CURATED_VAULTS[token.symbol] as Hex, abi: erc4626Abi };
      const rates = await findPoolApy(DEFILLAMA_SLUG, 'Ethereum', token.symbol).catch(() => null);

      const add = (
        positionType: 'supply' | 'borrow',
        units: bigint,
        currentApy: number | null,
        metadata: Record<string, unknown>,
      ) => {
        const amount = Number(units) / 10 ** token.decimals;
        positions.push({
          id: `euler-${positionType}-${chain}-${token.symbol}`,
          protocol: 'euler',
          chain,
          asset: token.symbol,
          assetAddress: token.addresses[chain] ?? '',
          amount,
          amountUsd: amount * (prices[`coingecko:${token.coingeckoId}`] ?? 0),
          currentApy,
          positionType,
          claimableRewards: [],
          metadata: { vaultAddress: vault.address, ...metadata },
        });
      };

      try {
        const shares = await client.readContract({
          ...vault,
          functionName: 'balanceOf',
          args: [user],
        });
        if (shares > 0n) {
          const assets = await client.readContract({
            ...vault,
            functionName: 'convertToAssets',
            args: [shares],
          });
          add('supply', assets, rates?.apy ?? null, { shares: shares.toString() });
        }
        const debt = await client.readContract({
          address: vault.address,
          abi: DEBT_ABI,
          functionName: 'debtOf',
          args: [user],
        });
        if (debt > 0n) add('borrow', debt, rates?.borrowApyDecimal ?? null, {});
      } catch (e) {
        console.error(`Failed to fetch Euler details for ${token.symbol}:`, e);
      }
      return positions;
    }),
  );
  return byToken.flat();
}

async function buildTx(params: TxBuildParams): Promise<UnsignedTx[]> {
  const { action, chain, asset, userAddress, extraParams } = params;
  if (chain !== 'ethereum') {
    throw new Error(`Euler V2 is only supported on Ethereum in this plugin`);
  }

  const token = resolveToken(asset, chain);
  const vault = (extraParams?.vaultAddress as string) || EULER_CURATED_VAULTS[asset];
  if (!vault) throw new Error(`Euler EVault address not resolved for asset ${asset}`);

  const { isMax, units, shown } = readAmount(params, token.decimals);
  const user = userAddress as Hex;
  const chainId = CHAIN_DISPLAY_MAP[chain].chainIdOrNetwork;

  const approve = (allowance: string) =>
    approveTx({
      chainId,
      token: token.address,
      spender: vault,
      amount: units,
      description: `Approve Euler EVault to spend ${allowance}`,
    });
  const callVault = (data: Hex, description: string): UnsignedTx => ({
    chainId,
    to: vault,
    data,
    value: 0n,
    description,
  });
  const debtCall = (functionName: 'borrow' | 'repay') =>
    encodeFunctionData({ abi: DEBT_ABI, functionName, args: [units, user] });

  switch (action) {
    case 'supply':
      return [
        approve(shown),
        callVault(depositCall(units, user), `Supply ${shown} to Euler EVault`),
      ];
    case 'withdraw':
      return [
        isMax
          ? callVault(redeemCall(units, user), `Redeem all shares from Euler EVault for ${asset}`)
          : callVault(withdrawCall(units, user), `Withdraw ${shown} from Euler EVault`),
      ];
    case 'borrow':
      return [callVault(debtCall('borrow'), `Borrow ${shown} from Euler EVault`)];
    case 'repay':
      return [
        approve(isMax ? 'unlimited' : shown),
        callVault(
          debtCall('repay'),
          `Repay ${isMax ? 'all' : shown} borrow position on Euler EVault`,
        ),
      ];
    default:
      throw new Error(`Unsupported action ${action} on Euler plugin`);
  }
}

export const eulerPlugin: ProtocolPlugin = {
  id: 'euler',
  displayName: 'Euler',
  supportedChains: ['ethereum'],
  defillamaSlug: DEFILLAMA_SLUG,
  unavailableReason: PROTOCOL_DISPLAY_MAP.euler.unavailableReason,
  fetcher: { fetchPositions },
  builder: { buildTx },
  rewards: merklRewards('Euler'),
};
