import 'server-only';
import { encodeFunctionData, type Hex, isAddress, parseAbi } from 'viem';
import { z } from 'zod';
import { SUPPORTED_TOKENS } from '@/constants/tokens';
import { BuildRefusal } from '@/lib/plugins/errors';
import { readableAmount, toBaseUnits } from '@/lib/utils/units';
import type { ChainId, RawPosition, TxBuildParams, UnsignedTx } from '@/types/shared';
import { evmChainId } from '../chains/metadata';
import { approveTx } from '../erc20';
import type { ProtocolPlugin } from '../types/protocol-plugin';

const PENDLE_API = 'https://api-v2.pendle.finance/core';
const DEFAULT_SLIPPAGE = 0.01;
const SUPPORTED_CHAINS: ChainId[] = ['ethereum', 'arbitrum'];

const YT_ABI = parseAbi([
  'function redeemDueInterestAndRewards(address user, bool redeemInterest, bool redeemRewards) returns (uint256 interestOut, uint256[] rewardsOut)',
]);

const pendleChainId = (chain: ChainId) =>
  SUPPORTED_CHAINS.includes(chain) ? evmChainId(chain) : undefined;

/** One market in Pendle's `user-balances` answer. Which fields it fills varies by market. */
interface PendleBalance {
  ytBalance?: string | number;
  market?: { address: string };
  marketAddress?: string;
  yt?: { address: string };
  ytAddress?: string;
  underlyingAsset?: string;
  pendingYield?: {
    token?: { symbol: string };
    amount?: string | number;
    amountUsd?: string | number;
  };
}

interface Holding {
  market: string;
  yt: string;
  ytBalance: number;
  underlyingAsset?: string;
  yieldToken?: string;
  yieldAmount: number;
  yieldUsd: number;
}

async function fetchHoldings(address: string, chainId: number): Promise<Holding[]> {
  try {
    const res = await fetch(`${PENDLE_API}/v1/${chainId}/user-balances/${address}`, {
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return [];
    const json: { balances?: PendleBalance[]; results?: PendleBalance[] } = await res.json();
    return (json.balances ?? json.results ?? []).map((b) => ({
      market: b.market?.address ?? b.marketAddress ?? '',
      yt: b.yt?.address ?? b.ytAddress ?? '',
      ytBalance: Number(b.ytBalance ?? 0),
      underlyingAsset: b.underlyingAsset,
      yieldToken: b.pendingYield?.token?.symbol,
      yieldAmount: Number(b.pendingYield?.amount ?? 0),
      yieldUsd: Number(b.pendingYield?.amountUsd ?? 0),
    }));
  } catch {
    return [];
  }
}

async function fetchPositions(address: string, chain: ChainId): Promise<RawPosition[]> {
  const chainId = pendleChainId(chain);
  if (!chainId) return [];

  const holdings = await fetchHoldings(address, chainId);
  return holdings
    .filter((h) => h.ytBalance > 0)
    .map((h) => ({
      id: `pendle-yt-${chain}-${h.market || h.yt}`,
      protocol: 'pendle',
      chain,
      asset: h.underlyingAsset ?? h.yieldToken ?? 'YT',
      assetAddress: h.yt,
      amount: h.ytBalance,
      amountUsd: h.yieldUsd,
      currentApy: null,
      positionType: 'pendle-yt',
      claimableRewards: [],
      metadata: { marketAddress: h.market, ytAddress: h.yt },
    }));
}

/** The part of the Convert API's answer Verdant reads. The best route comes first. */
interface PendleConvertResponse {
  routes?: {
    tx?: { to?: string; data?: string; value?: string };
    outputs?: { token: string; amount: string }[];
  }[];
}

/** Asks Pendle's Convert API for a transaction that turns one token into another. */
async function fetchPendleConvert(opts: {
  chainId: number;
  receiver: string;
  slippage: number;
  tokenIn: string;
  baseUnitsIn: string;
  tokenOut: string;
}) {
  const qs = new URLSearchParams({
    receiver: opts.receiver,
    slippage: String(opts.slippage),
    tokensIn: opts.tokenIn,
    amountsIn: opts.baseUnitsIn,
    tokensOut: opts.tokenOut,
    enableAggregator: 'true',
  });
  const res = await fetch(`${PENDLE_API}/v2/sdk/${opts.chainId}/convert?${qs}`, {
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Pendle convert API error: ${res.status}`);

  const json: PendleConvertResponse = await res.json();
  const route = json.routes?.[0];
  const { to, data, value } = route?.tx ?? {};
  if (!to || !isAddress(to, { strict: false }) || !data) {
    throw new BuildRefusal('Pendle has no way to redeem this right now. Please try again later.');
  }
  if (!data.toLowerCase().includes(opts.receiver.slice(2).toLowerCase())) {
    throw new BuildRefusal('Pendle returned a transaction that does not pay your wallet.');
  }
  if (BigInt(value ?? 0) !== 0n) {
    throw new BuildRefusal('Pendle returned a transaction that would also send ETH.');
  }
  return {
    to,
    data,
    amountOut: route?.outputs?.find((o) => o.token.toLowerCase() === opts.tokenOut.toLowerCase())
      ?.amount,
  };
}

/**
 * What redeeming a PT would pay now, in the underlying's base units, or null if unknown.
 * It is an estimate: the price moves before the redemption is signed.
 */
export async function previewPendleRedemption(opts: {
  chain: ChainId;
  receiver: string;
  ptAddress: string;
  /** In the PT's base units. */
  amountIn: string;
  underlyingAddress: string;
  slippagePercent: number;
}): Promise<string | null> {
  const chainId = pendleChainId(opts.chain);
  if (!chainId || !opts.ptAddress || !opts.underlyingAddress) return null;

  try {
    const { amountOut } = await fetchPendleConvert({
      chainId,
      receiver: opts.receiver,
      slippage: opts.slippagePercent / 100,
      tokenIn: opts.ptAddress,
      baseUnitsIn: opts.amountIn,
      tokenOut: opts.underlyingAddress,
    });
    return amountOut ?? null;
  } catch {
    return null;
  }
}

const RedeemParamsSchema = z.object({
  isWei: z.boolean().optional(),
  ptAddress: z.string().optional(),
  underlyingAsset: z.string().optional(),
  slippagePercent: z.number().optional(),
});

function toAddress(addressOrSymbol: string | undefined, chain: ChainId): string | undefined {
  if (!addressOrSymbol) return undefined;
  if (isAddress(addressOrSymbol, { strict: false })) return addressOrSymbol;
  return SUPPORTED_TOKENS[addressOrSymbol.toUpperCase()]?.addresses[chain];
}

function ptBaseUnits(amount: string, ptSymbol: string): string {
  const decimals = SUPPORTED_TOKENS[ptSymbol.toUpperCase()]?.decimals;
  if (decimals === undefined) {
    throw new Error(
      `Pendle buildTx cannot determine input-token decimals for ${ptSymbol}; pass a pre-scaled amount with extraParams.isWei.`,
    );
  }
  return toBaseUnits(amount, decimals).toString();
}

async function buildTx({
  chain,
  asset,
  amount,
  userAddress,
  extraParams,
}: TxBuildParams): Promise<UnsignedTx[]> {
  const chainId = pendleChainId(chain);
  if (!chainId) throw new Error(`Pendle is not supported on ${chain}`);

  const { isWei, ptAddress, underlyingAsset, slippagePercent } = RedeemParamsSchema.parse(
    extraParams ?? {},
  );
  const tokenOut = toAddress(underlyingAsset, chain) ?? toAddress(asset, chain);
  if (!ptAddress || !tokenOut) {
    throw new BuildRefusal(
      'Verdant needs the address of the Pendle token (tokenIn) and a token it knows to redeem it for.',
    );
  }
  const baseUnitsIn = isWei ? amount : ptBaseUnits(amount, asset);

  const convert = await fetchPendleConvert({
    chainId,
    receiver: userAddress,
    slippage: slippagePercent ? slippagePercent / 100 : DEFAULT_SLIPPAGE,
    tokenIn: ptAddress,
    baseUnitsIn,
    tokenOut,
  });

  const shown = `${readableAmount(amount, asset, isWei === true)} ${asset}`;
  return [
    approveTx({
      chainId,
      token: ptAddress,
      // Pendle can move its router, so it says to approve the one each answer names.
      spender: convert.to,
      amount: BigInt(baseUnitsIn),
      description: `Approve Pendle to spend ${shown}`,
    }),
    {
      chainId,
      to: convert.to,
      data: convert.data,
      value: 0n,
      description: `Redeem ${shown} on Pendle`,
    },
  ];
}

export const pendlePlugin: ProtocolPlugin = {
  id: 'pendle',
  displayName: 'Pendle',
  supportedChains: SUPPORTED_CHAINS,
  defillamaSlug: 'pendle-v2',
  fetcher: { fetchPositions },
  builder: { buildTx },
  rewards: {
    async fetchRewards(address, chain) {
      const chainId = pendleChainId(chain);
      if (!chainId) return [];

      const holdings = await fetchHoldings(address, chainId);
      return holdings
        .filter((h) => h.yieldAmount > 0)
        .map((h) => ({
          token: h.yieldToken ?? h.underlyingAsset ?? 'SY',
          amount: h.yieldAmount.toFixed(8),
          amountUsd: h.yieldUsd,
        }));
    },

    async buildClaimTx({ address, chain }) {
      const chainId = pendleChainId(chain);
      if (!chainId) throw new Error(`Pendle rewards not supported on ${chain}`);

      const holdings = await fetchHoldings(address, chainId);
      return holdings
        .filter((h) => h.yieldAmount > 0 && h.yt)
        .map((h) => ({
          chainId,
          to: h.yt,
          data: encodeFunctionData({
            abi: YT_ABI,
            functionName: 'redeemDueInterestAndRewards',
            args: [address as Hex, true, true],
          }),
          value: 0n,
          description: `Claim Pendle YT interest & rewards (market ${h.market.slice(0, 10)}...)`,
        }));
    },
  },
};
