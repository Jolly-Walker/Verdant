import 'server-only';
import { z } from 'zod';
import { DEFAULT_MIN_USD_THRESHOLD } from '@/constants/settings';
import { SUPPORTED_TOKENS, type TokenConfig } from '@/constants/tokens';
import { fetchTokenPrices } from '@/lib/data/prices';
import { previewPendleRedemption } from '@/lib/plugins/protocols/pendle';
import { buildBridgeAndDepositPlan } from '@/lib/sequencer/templates/bridgeAndDeposit';
import { buildCrossChainRebalancePlan } from '@/lib/sequencer/templates/crossChainRebalance';
import { buildDeleverageAavePlan } from '@/lib/sequencer/templates/deleverageAave';
import { buildExitPendlePlan } from '@/lib/sequencer/templates/exitPendle';
import { buildRepayAndWithdrawPlan } from '@/lib/sequencer/templates/repayAndWithdraw';
import { chainSchema, evmAddressSchema, slippagePercentSchema } from '@/lib/validation/primitives';
import type { SequencePlan, TemplateId } from '@/types/sequencer';
import { ALL_BRIDGES, ALL_PROTOCOLS } from '@/types/shared';

const slippagePercent = slippagePercentSchema.default(0.5);
const preferredBridgeId = z.enum(ALL_BRIDGES).optional();

const bridgeAndDepositSchema = z.object({
  asset: z.string(),
  amount: z.string(),
  fromChain: chainSchema,
  toChain: chainSchema,
  fromProtocol: z.string(),
  toProtocol: z.string(),
  toVaultAddress: evmAddressSchema.optional(),
  preferredBridgeId,
  slippagePercent,
});

const crossChainRebalanceSchema = bridgeAndDepositSchema.extend({
  fromVaultAddress: evmAddressSchema.optional(),
});

const repayAndWithdrawSchema = z.object({
  borrowAsset: z.string(),
  borrowAmount: z.string(),
  collateralAsset: z.string(),
  collateralAmount: z.string(),
  protocol: z.enum(ALL_PROTOCOLS),
  chain: chainSchema,
});

const deleverageAaveSchema = z.object({
  borrowAsset: z.string(),
  collateralAsset: z.string(),
  totalDebt: z.string(),
  totalCollateral: z.string(),
  totalDebtUsd: z.number().optional(),
  totalCollateralUsd: z.number().optional(),
  initialHealthFactor: z.number(),
  cycles: z.number(),
  protocol: z.enum(ALL_PROTOCOLS),
  chain: chainSchema,
});

const exitPendleSchema = z.object({
  ptAsset: z.string(),
  ptAddress: z.string(),
  amount: z.string(),
  underlyingAsset: z.string(),
  fromChain: chainSchema,
  toChain: chainSchema,
  toProtocol: z.enum(ALL_PROTOCOLS),
  preferredBridgeId,
  slippagePercent,
});

export class PlanRefusal extends Error {
  constructor(
    message: string,
    readonly status = 400,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

function parseParams<S extends z.ZodType>(
  templateId: TemplateId,
  schema: S,
  params: unknown,
): z.infer<S> {
  const result = schema.safeParse(params);
  if (!result.success) throw new PlanRefusal(`Invalid parameters for ${templateId}`);
  return result.data;
}

const priceId = (token: TokenConfig) => `coingecko:${token.coingeckoId}`;

const usdValue = (baseUnits: string, token: TokenConfig, price: number) =>
  (Number(baseUnits) / 10 ** token.decimals) * price;

function requireMinimum(usd: number): number {
  if (usd >= DEFAULT_MIN_USD_THRESHOLD) return usd;
  throw new PlanRefusal(
    `Minimum transaction size of $${DEFAULT_MIN_USD_THRESHOLD} USD required. Current: $${(usd || 0).toFixed(2)}`,
  );
}

async function sizeInUsd(asset: string, amount: string): Promise<number> {
  const token = SUPPORTED_TOKENS[asset];
  if (!token) throw new PlanRefusal(`Asset '${asset}' is not currently supported.`);
  const prices = await fetchTokenPrices([priceId(token)]);
  const price = prices[priceId(token)];
  if (!price) {
    throw new PlanRefusal(`Could not fetch price for asset '${asset}'. Please try again.`, 500);
  }
  return requireMinimum(usdValue(amount, token, price));
}

type BuildPlan = (params: unknown, walletAddress: string) => Promise<SequencePlan>;

export const TEMPLATE_PLANS: Record<Exclude<TemplateId, 'custom'>, BuildPlan> = {
  async bridgeAndDeposit(params, walletAddress) {
    const p = parseParams('bridgeAndDeposit', bridgeAndDepositSchema, params);
    const amountUsd = await sizeInUsd(p.asset, p.amount);
    return buildBridgeAndDepositPlan({ ...p, walletAddress, amountUsd });
  },

  async crossChainRebalance(params, walletAddress) {
    const p = parseParams('crossChainRebalance', crossChainRebalanceSchema, params);
    const amountUsd = await sizeInUsd(p.asset, p.amount);
    return buildCrossChainRebalancePlan({ ...p, walletAddress, amountUsd });
  },

  async repayAndWithdraw(params, walletAddress) {
    const p = parseParams('repayAndWithdraw', repayAndWithdrawSchema, params);
    const amountUsd = await sizeInUsd(p.borrowAsset, p.borrowAmount);
    return buildRepayAndWithdrawPlan({ ...p, walletAddress, amountUsd });
  },

  async deleverageAave(params, walletAddress) {
    const result = deleverageAaveSchema.safeParse(params);
    if (!result.success) {
      const details = result.error.format();
      throw new PlanRefusal('Invalid parameters for deleverageAave', 400, details);
    }
    const p = result.data;
    const debtToken = SUPPORTED_TOKENS[p.borrowAsset];
    const collateralToken = SUPPORTED_TOKENS[p.collateralAsset];
    if (!debtToken || !collateralToken) {
      throw new PlanRefusal('Unsupported asset for de-leveraging');
    }

    const prices = await fetchTokenPrices([priceId(debtToken), priceId(collateralToken)]);
    const debtPrice = prices[priceId(debtToken)];
    const collateralPrice = prices[priceId(collateralToken)];
    if (debtPrice === undefined || collateralPrice === undefined) {
      throw new PlanRefusal('Could not fetch asset prices for de-leveraging', 500);
    }

    const totalDebtUsd = requireMinimum(usdValue(p.totalDebt, debtToken, debtPrice));
    return buildDeleverageAavePlan({
      ...p,
      totalDebtUsd,
      totalCollateralUsd: usdValue(p.totalCollateral, collateralToken, collateralPrice),
      amountUsd: totalDebtUsd,
      walletAddress,
    });
  },

  async exitPendle(params, walletAddress) {
    const p = parseParams('exitPendle', exitPendleSchema, params);
    const amountUsd = await sizeInUsd(p.underlyingAsset, p.amount);
    const underlyingAddress = SUPPORTED_TOKENS[p.underlyingAsset].addresses[p.fromChain];
    const redemptionOutput = underlyingAddress
      ? await previewPendleRedemption({
          chain: p.fromChain,
          receiver: walletAddress,
          ptAddress: p.ptAddress,
          amountIn: p.amount,
          underlyingAddress,
          slippagePercent: p.slippagePercent,
        })
      : null;
    if (redemptionOutput === null) {
      throw new PlanRefusal(
        'Could not preview the Pendle redemption output; the exit cannot be sized safely. Please retry.',
      );
    }
    return buildExitPendlePlan({ ...p, walletAddress, amountUsd }, redemptionOutput);
  },
};
