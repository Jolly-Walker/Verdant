import 'server-only';
import { findPoolApyByIds } from '@/lib/data/poolApyLookup';
import { getEthPrice } from '@/lib/data/prices';
import { BRIDGE_REGISTRY } from '@/lib/plugins/bridges';
import { CHAIN_REGISTRY } from '@/lib/plugins/chains';
import { currentTransaction, isBridgeParams } from '@/lib/sequencer/engine';
import { fetchGasPrice } from '@/lib/server/rpc';
import { dailyGain } from '@/lib/utils/payback';
import { detectWarnings } from '@/lib/utils/warnings';
import type {
  CostPreviewInput,
  CostPreviewResult,
  DeleverageBreakEvenInfo,
  StepCost,
} from '@/types/quote';
import type { SequencePlan, SequenceStep } from '@/types/sequencer';
import type { ChainId } from '@/types/shared';

const ASSUMED_POSITION_USD = 10_000;
const ASSUMED_COLLATERAL_PER_DEBT = 1.3;
const SAME_CHAIN_SLIPPAGE = 0.0005;

interface BridgeCost {
  bridgeFeeUsd: number;
  slippageUsd: number;
  quoteExpiresAt?: string;
}
const NO_BRIDGE: BridgeCost = { bridgeFeeUsd: 0, slippageUsd: 0 };

interface PricedStep extends BridgeCost {
  stepId?: string;
  stepLabel: string;
  chain: ChainId;
  gasCostUsd: number;
}

interface PlanCostInput {
  plan: SequencePlan;
  currentApy?: number;
  targetApy?: number;
  borrowApy?: number;
  supplyApy?: number;
  totalCollateralUsd?: number;
}

export async function calculatePlanCost(input: PlanCostInput): Promise<CostPreviewResult> {
  const { plan, borrowApy, supplyApy } = input;
  const amountUsd =
    plan.positionSizeUsd ?? (plan.totalCostUsd > 0 ? plan.totalCostUsd : ASSUMED_POSITION_USD);

  const steps: PricedStep[] = [];
  for (const step of plan.steps) {
    const unsignedTx = currentTransaction(step)?.unsignedTx ?? {};
    steps.push({
      stepId: step.id,
      stepLabel: step.label,
      chain: step.chain,
      gasCostUsd: await CHAIN_REGISTRY[step.chain].estimateGasCostUsd(unsignedTx),
      ...(await quoteBridgeCost(step, amountUsd)),
    });
  }

  const preview = summarise(steps, {
    amountUsd,
    currentApy: input.currentApy ?? null,
    targetApy: input.targetApy ?? null,
    targetUtilisation: null,
  });
  if (plan.templateId !== 'deleverageAave') return preview;
  if (borrowApy === undefined || supplyApy === undefined) return preview;
  return {
    ...preview,
    deleverageBreakEven: deleverageBreakEven(preview.totalCostUsd, {
      debtUsd: amountUsd,
      collateralUsd: input.totalCollateralUsd ?? amountUsd * ASSUMED_COLLATERAL_PER_DEBT,
      borrowApy,
      supplyApy,
    }),
  };
}

export async function calculateMoveCost(input: CostPreviewInput): Promise<CostPreviewResult> {
  const { asset, amountUsd, sourceChain, destChain, sourceProtocol, destProtocol } = input;
  const ethPriceUsd = await getEthPrice();
  const [sourceGasUsd, destGasUsd, currentPool, targetPool] = await Promise.all([
    moveGasUsd(sourceChain, ethPriceUsd),
    moveGasUsd(destChain, ethPriceUsd),
    findPoolApyByIds(sourceProtocol, sourceChain, asset).catch(() => null),
    findPoolApyByIds(destProtocol, destChain, asset).catch(() => null),
  ]);
  const bridgeCost =
    sourceChain === destChain
      ? { bridgeFeeUsd: 0, slippageUsd: amountUsd * SAME_CHAIN_SLIPPAGE }
      : typicalBridgeCost(asset, amountUsd);

  return summarise(
    [
      {
        stepLabel: `Bridge ${asset}`,
        chain: sourceChain,
        gasCostUsd: sourceGasUsd,
        ...bridgeCost,
      },
      {
        stepLabel: `Deposit into ${destProtocol}`,
        chain: destChain,
        gasCostUsd: destGasUsd,
        ...NO_BRIDGE,
      },
    ],
    {
      amountUsd,
      currentApy: currentPool?.apy ?? null,
      targetApy: targetPool?.apy ?? null,
      targetUtilisation: targetPool?.utilisationDecimal ?? null,
      pendleMaturityMs: input.pendleMaturityMs,
    },
  );
}

async function moveGasUsd(chain: ChainId, ethPriceUsd: number): Promise<number> {
  const [gasUnits, gasPriceGwei] = await Promise.all([
    CHAIN_REGISTRY[chain].estimateGasCostUsd({}),
    fetchGasPrice(chain),
  ]);
  return gasUnits * (gasPriceGwei * 1e-9) * ethPriceUsd;
}

async function quoteBridgeCost(step: SequenceStep, amountUsd: number): Promise<BridgeCost> {
  const { buildParams, pluginId } = step;
  if (!isBridgeParams(buildParams)) return NO_BRIDGE;
  const bridge = Object.values(BRIDGE_REGISTRY).find((b) => b.id === pluginId);
  if (!bridge) return NO_BRIDGE;

  const quote = await bridge.getQuote(buildParams).catch((err) => {
    console.warn(`Bridge quote failed for step ${step.id}:`, err);
    return null;
  });
  if (!quote) return typicalBridgeCost(buildParams.token, amountUsd);
  return {
    bridgeFeeUsd: quote.feeUsd,
    slippageUsd: amountUsd * (quote.slippagePercent / 100),
    quoteExpiresAt: quote.expiresAt.toISOString(),
  };
}

function typicalBridgeCost(asset: string, amountUsd: number): BridgeCost {
  const isStable = ['USDC', 'USDT'].includes(asset.toUpperCase());
  return {
    bridgeFeeUsd: amountUsd * (isStable ? 0.0006 : 0.0012),
    slippageUsd: amountUsd * (isStable ? 0.001 : 0.003),
  };
}

function summarise(
  priced: PricedStep[],
  yields: {
    amountUsd: number;
    currentApy: number | null;
    targetApy: number | null;
    targetUtilisation: number | null;
    pendleMaturityMs?: number;
  },
): CostPreviewResult {
  const { amountUsd, currentApy, targetApy } = yields;
  const sum = (cost: (step: PricedStep) => number) =>
    priced.reduce((total, step) => total + cost(step), 0);
  const totalCostUsd = sum((s) => s.gasCostUsd + s.bridgeFeeUsd + s.slippageUsd);
  const comparison = compareRates(currentApy, targetApy, amountUsd, totalCostUsd);
  const steps = priced.map(
    (step): StepCost => ({
      ...step,
      bridgeFeeUsd: step.bridgeFeeUsd > 0 ? step.bridgeFeeUsd : undefined,
      slippageUsd: step.slippageUsd > 0 ? step.slippageUsd : undefined,
    }),
  );

  return {
    steps,
    totalCostUsd,
    totalGasUsd: sum((s) => s.gasCostUsd),
    totalBridgeFeeUsd: sum((s) => s.bridgeFeeUsd),
    totalSlippageUsd: sum((s) => s.slippageUsd),
    currentApyDecimal: currentApy,
    targetApyDecimal: targetApy,
    ...comparison,
    targetUtilisationDecimal: yields.targetUtilisation,
    quoteFetchedAt: new Date(),
    warnings: detectWarnings(
      { steps, breakEvenDays: comparison.breakEvenDays },
      amountUsd,
      yields.pendleMaturityMs,
    ),
  };
}

function compareRates(
  current: number | null,
  target: number | null,
  amountUsd: number,
  costUsd: number,
): Pick<CostPreviewResult, 'netUpliftDecimal' | 'dailyYieldGainUsd' | 'breakEvenDays'> {
  if (current === null || target === null) {
    return { netUpliftDecimal: null, dailyYieldGainUsd: null, breakEvenDays: null };
  }
  const dailyYieldGainUsd = dailyGain(amountUsd, current, target);
  return {
    netUpliftDecimal: target - current,
    dailyYieldGainUsd,
    breakEvenDays: daysToBreakEven(costUsd, dailyYieldGainUsd),
  };
}

function daysToBreakEven(costUsd: number, dailyGainUsd: number): number {
  if (dailyGainUsd > 0) return costUsd / dailyGainUsd;
  return dailyGainUsd === 0 ? Infinity : -1;
}

function deleverageBreakEven(
  costUsd: number,
  loop: { debtUsd: number; collateralUsd: number; borrowApy: number; supplyApy: number },
): DeleverageBreakEvenInfo {
  const annualInterestSavingsUsd = loop.debtUsd * loop.borrowApy;
  const annualCollateralCostUsd = loop.collateralUsd * loop.supplyApy;
  const netAnnualUpliftUsd = annualInterestSavingsUsd - annualCollateralCostUsd;
  return {
    annualInterestSavingsUsd,
    annualCollateralCostUsd,
    netAnnualUpliftUsd,
    breakEvenDays: netAnnualUpliftUsd > 0 ? (costUsd / netAnnualUpliftUsd) * 365 : Infinity,
  };
}
