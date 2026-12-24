import 'server-only';
import { encodeFunctionData, erc20Abi, type Hex, isAddress, parseAbi } from 'viem';
import { SUPPORTED_TOKENS } from '@/constants/tokens';
import { BuildRefusal } from '@/lib/plugins/errors';
import { readableAmount, toBaseUnits } from '@/lib/utils/units';
import type { ChainId, RawPosition, Reward, TxBuildParams, UnsignedTx } from '@/types/shared';
import type { ClaimParams, ProtocolPlugin, RewardFetcher } from '../types/protocol-plugin';

/**
 * Pendle YieldToken ABI — subset for redeeming accrued interest and rewards.
 * Source: https://docs.pendle.finance/Developers/Contracts/YieldToken
 */
const PENDLE_YT_ABI = parseAbi([
  'function redeemDueInterestAndRewards(address user, bool redeemInterest, bool redeemRewards) returns (uint256 interestOut, uint256[] rewardsOut)',
  'function getRewardTokens() view returns (address[])',
  'function userInterest(address user) view returns (uint128 lastPYIndex, uint256 accruedInterest)',
]);

/**
 * Pendle API base URLs.
 * Source: https://api-v2.pendle.finance/core/docs
 */
const PENDLE_API_BASE = 'https://api-v2.pendle.finance/core/v1';
const PENDLE_API_CORE = 'https://api-v2.pendle.finance/core';

/** Chain ID numeric mapping for Pendle API */
const PENDLE_CHAIN_IDS: Record<string, number> = {
  ethereum: 1,
  arbitrum: 42161,
};

/** EVM numeric chain IDs for transaction building */
const EVM_CHAIN_IDS: Record<string, number> = {
  ethereum: 1,
  arbitrum: 42161,
  base: 8453,
};

interface PendleUserPosition {
  marketAddress: string;
  ytAddress: string;
  pendingYield?: { token: string; amount: number; amountUsd: number };
}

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

/**
 * Fetches pending yields and rewards for a user across all Pendle markets on a chain.
 */
async function fetchPendleUserRewards(
  address: string,
  chainId: number,
): Promise<PendleUserPosition[]> {
  try {
    const url = `${PENDLE_API_BASE}/${chainId}/user-balances/${address}`;
    const res = await fetch(url, {
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return [];
    const data = await res.json();

    // Pendle API response structure: { balances: [{ market, ytBalance, pendingYields }] }
    const balances: PendleBalance[] = data.balances ?? data.results ?? [];
    return balances
      .filter((b) => Number(b.ytBalance ?? 0) > 0 || Number(b.pendingYield?.amount ?? 0) > 0)
      .map((b) => ({
        marketAddress: b.market?.address ?? b.marketAddress ?? '',
        ytAddress: b.yt?.address ?? b.ytAddress ?? '',
        pendingYield: b.pendingYield
          ? {
              token: b.pendingYield.token?.symbol ?? b.underlyingAsset ?? 'SY',
              amount: Number(b.pendingYield.amount ?? 0),
              amountUsd: Number(b.pendingYield.amountUsd ?? 0),
            }
          : undefined,
      }));
  } catch {
    return [];
  }
}

interface PendleConvertResult {
  to: string;
  data: string;
  amountOut?: string;
}

/** The part of the Convert API's answer Verdant reads. The best route comes first. */
interface PendleConvertResponse {
  routes?: {
    tx?: { to?: string; data?: string; value?: string };
    outputs?: { token: string; amount: string }[];
  }[];
}

/**
 * Calls Pendle's Convert API to turn a token into another (PT to underlying, before
 * or after maturity) and checks that the transaction pays `receiver` and sends no ETH.
 * Source: https://docs.pendle.finance/pendle-v2-dev/Backend/HostedSdk
 */
async function fetchPendleConvert(opts: {
  chainId: number;
  receiver: string;
  slippage: number; // decimal, e.g. 0.01 = 1%
  tokenIn: string;
  amountIn: string; // smallest units
  tokenOut: string;
}): Promise<PendleConvertResult> {
  const qs = new URLSearchParams({
    receiver: opts.receiver,
    slippage: String(opts.slippage),
    tokensIn: opts.tokenIn,
    amountsIn: opts.amountIn,
    tokensOut: opts.tokenOut,
    enableAggregator: 'true',
  });
  const url = `${PENDLE_API_CORE}/v2/sdk/${opts.chainId}/convert?${qs.toString()}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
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
 * Previews the underlying output of a PT → underlying redemption using Pendle's
 * real Convert API (the same `/v2/sdk/{chainId}/convert` endpoint `buildTx` uses).
 * Returns the expected output in the token's smallest units, or `null` when the
 * chain/tokens are unsupported or the API does not report `amountOut`.
 *
 * Callers must treat this as an estimate: actual redemption output can drift with
 * market price near maturity, so apply a slippage buffer before relying on it and
 * let the mandatory simulation gate re-validate at execution.
 */
export async function previewPendleRedemption(opts: {
  chain: ChainId;
  receiver: string;
  ptAddress: string;
  amountIn: string; // PT amount in smallest units
  underlyingAddress: string;
  slippagePercent: number;
}): Promise<string | null> {
  const chainId = PENDLE_CHAIN_IDS[opts.chain];
  if (!chainId) return null;
  if (!opts.ptAddress || !opts.underlyingAddress) return null;

  try {
    const result = await fetchPendleConvert({
      chainId,
      receiver: opts.receiver,
      slippage: opts.slippagePercent / 100,
      tokenIn: opts.ptAddress,
      amountIn: opts.amountIn,
      tokenOut: opts.underlyingAddress,
    });
    return result.amountOut ?? null;
  } catch {
    return null;
  }
}

export const pendlePlugin: ProtocolPlugin = {
  id: 'pendle',
  displayName: 'Pendle',
  supportedChains: ['ethereum', 'arbitrum'],
  supportedPositionTypes: ['pendle-pt', 'pendle-yt'],
  defillamaSlug: 'pendle-v2',
  addresses: {
    ethereum: { poolAddress: '0x888888888889758F76e7103c6CbF23ABbF58F946' },
    arbitrum: { poolAddress: '0x888888888889758F76e7103c6CbF23ABbF58F946' },
  },
  fetcher: {
    // Best-effort: derives PT/YT positions from the same user-balances endpoint
    // the rewards path uses. Field availability varies by market; entries are
    // mapped defensively and unknown shapes are skipped rather than guessed.
    fetchPositions: async (address: string, chain: ChainId): Promise<RawPosition[]> => {
      const chainId = PENDLE_CHAIN_IDS[chain];
      if (!chainId) return [];

      try {
        const res = await fetch(`${PENDLE_API_BASE}/${chainId}/user-balances/${address}`, {
          next: { revalidate: 60 },
          signal: AbortSignal.timeout(15_000),
        });
        if (!res.ok) return [];
        const data = await res.json();
        const balances: PendleBalance[] = data.balances ?? data.results ?? [];

        const positions: RawPosition[] = [];
        for (const b of balances) {
          const ytBalance = Number(b.ytBalance ?? 0);
          if (ytBalance <= 0) continue;
          const marketAddress = b.market?.address ?? b.marketAddress ?? '';
          const ytAddress = b.yt?.address ?? b.ytAddress ?? '';
          positions.push({
            id: `pendle-yt-${chain}-${marketAddress || ytAddress}`,
            protocol: 'pendle',
            chain,
            asset: b.underlyingAsset ?? b.pendingYield?.token?.symbol ?? 'YT',
            assetAddress: ytAddress,
            amount: ytBalance,
            amountUsd: Number(b.pendingYield?.amountUsd ?? 0),
            currentApy: null,
            positionType: 'pendle-yt',
            claimableRewards: [],
            metadata: { marketAddress, ytAddress },
          });
        }
        return positions;
      } catch {
        return [];
      }
    },
  },
  builder: {
    // Builds a real redeem/swap transaction via Pendle's Convert API. The caller
    // supplies the PT/SY token (extraParams.tokenIn) and the desired output
    // token (extraParams.tokenOut, or resolved from `asset`). Amounts are wei.
    buildTx: async (params: TxBuildParams): Promise<UnsignedTx[]> => {
      const chainId = PENDLE_CHAIN_IDS[params.chain];
      const evmChainId = EVM_CHAIN_IDS[params.chain];
      if (!chainId || !evmChainId) {
        throw new Error(`Pendle is not supported on ${params.chain}`);
      }

      // Accept either tokenIn or the template's ptAddress for the input token.
      const tokenIn =
        (params.extraParams?.tokenIn as string | undefined) ??
        (params.extraParams?.ptAddress as string | undefined);

      // Output token: an explicit address, else resolve the underlyingAsset /
      // asset symbol against the token registry.
      const resolveAddress = (value?: string): string | undefined => {
        if (!value) return undefined;
        if (/^0x[a-fA-F0-9]{40}$/.test(value)) return value;
        return SUPPORTED_TOKENS[value.toUpperCase()]?.addresses[params.chain];
      };
      const underlyingSymbol = params.extraParams?.underlyingAsset as string | undefined;
      const tokenOut =
        (params.extraParams?.tokenOut as string | undefined) ??
        resolveAddress(underlyingSymbol) ??
        resolveAddress(params.asset);

      if (!tokenIn || !tokenOut) {
        throw new BuildRefusal(
          'Verdant needs the address of the Pendle token (tokenIn) and a token it knows to redeem it for.',
        );
      }

      // `amountIn` is the INPUT (PT/SY) token quantity, so a non-wei amount must
      // be scaled by the INPUT token's decimals — NOT the output/underlying's
      // (scaling by the output mis-sizes the redeem whenever they differ, e.g. a
      // 6-dec PT redeemed to an 18-dec underlying would be 1e12× too large). PT
      // symbols are often absent from the registry; when we cannot determine the
      // input decimals we REFUSE rather than guess 18 and silently mis-size a
      // non-18-decimal token. Callers pass a pre-scaled amount with `isWei: true`
      // or supply `extraParams.tokenInDecimals`.
      const isWei = params.extraParams?.isWei === true;
      let amountIn: string;
      if (isWei) {
        amountIn = params.amount;
      } else {
        const tokenInDecimals =
          (params.extraParams?.tokenInDecimals as number | undefined) ??
          SUPPORTED_TOKENS[params.asset.toUpperCase()]?.decimals;
        if (tokenInDecimals === undefined) {
          throw new Error(
            `Pendle buildTx cannot determine input-token decimals for ${params.asset}; ` +
              `pass extraParams.tokenInDecimals or a pre-scaled amount with extraParams.isWei.`,
          );
        }
        amountIn = toBaseUnits(params.amount, tokenInDecimals).toString();
      }
      const slippage = (params.extraParams?.slippagePercent as number | undefined)
        ? (params.extraParams!.slippagePercent as number) / 100
        : 0.01;

      const result = await fetchPendleConvert({
        chainId,
        receiver: params.userAddress,
        slippage,
        tokenIn,
        amountIn,
        tokenOut,
      });

      const shown = `${readableAmount(params.amount, params.asset, isWei)} ${params.asset}`;
      return [
        {
          chainId: evmChainId,
          to: tokenIn,
          data: encodeFunctionData({
            abi: erc20Abi,
            functionName: 'approve',
            // Pendle may move its router, so it says to use the one each answer names.
            args: [result.to as Hex, BigInt(amountIn)],
          }),
          value: 0n,
          description: `Approve Pendle to spend ${shown}`,
        },
        {
          chainId: evmChainId,
          to: result.to,
          data: result.data,
          value: 0n,
          description: `Redeem ${shown} on Pendle`,
        },
      ];
    },
    describeAction: (params) => {
      if (params.action === 'withdraw') {
        return `Redeem ${params.asset} on Pendle`;
      }
      return `Pendle ${params.action}`;
    },
  },
  rewards: {
    fetchRewards: async (address: string, chain: ChainId): Promise<Reward[]> => {
      const chainId = PENDLE_CHAIN_IDS[chain];
      if (!chainId) return [];

      const positions = await fetchPendleUserRewards(address, chainId);
      const rewards: Reward[] = [];

      for (const pos of positions) {
        if (!pos.pendingYield) continue;
        const { token, amount, amountUsd } = pos.pendingYield;
        if (amount <= 0) continue;

        rewards.push({
          token,
          amount: amount.toFixed(8),
          amountUsd,
        });
      }

      return rewards;
    },

    buildClaimTx: async (params: ClaimParams): Promise<UnsignedTx[]> => {
      const { address, chain } = params;
      const chainId = PENDLE_CHAIN_IDS[chain];
      const evmChainId = EVM_CHAIN_IDS[chain];
      if (!chainId || !evmChainId) {
        throw new Error(`Pendle rewards not supported on ${chain}`);
      }

      const positions = await fetchPendleUserRewards(address, chainId);
      const txs: UnsignedTx[] = [];

      for (const pos of positions) {
        if (!pos.pendingYield || !pos.ytAddress) continue;
        if (pos.pendingYield.amount <= 0) continue;

        // Call redeemDueInterestAndRewards on the YT contract
        const claimData = encodeFunctionData({
          abi: PENDLE_YT_ABI,
          functionName: 'redeemDueInterestAndRewards',
          args: [address as `0x${string}`, true, true],
        });

        txs.push({
          chainId: evmChainId,
          to: pos.ytAddress,
          data: claimData,
          value: 0n,
          description: `Claim Pendle YT interest & rewards (market ${pos.marketAddress.slice(0, 10)}...)`,
        });
      }

      return txs;
    },
  } satisfies RewardFetcher,
};
