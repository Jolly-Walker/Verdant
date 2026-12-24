import { getDepositDestinations } from '@/lib/sequenceBuilder/destinations.mock';
import {
  DEMO_BRIDGE_QUOTES,
  depositTargetName,
  SAMPLE_GAS_PER_STEP_USD,
} from '@/lib/sequenceBuilder/fixtures';
import { breakEvenDays, dailyGain } from '@/lib/utils/payback';
import { detectWarnings } from '@/lib/utils/warnings';
import type { CostPreviewResult, StepCost } from '@/types/quote';
import type { SequencePlan, SequenceStep } from '@/types/sequencer';
import type { BridgeId } from '@/types/shared';
import { DEMO_POSITIONS } from './positions';

/** Bridge steps carry no separate gas: the sample bridge fee is all-in. */
export function demoStepGasUsd(step: SequenceStep): number {
  return 'fromChain' in step.buildParams ? 0 : SAMPLE_GAS_PER_STEP_USD;
}

/** The fee recorded on the step itself, where bridge and swap steps keep it. */
export function stepOwnFeeUsd(step: SequenceStep): number | undefined {
  const fee =
    'fromChain' in step.buildParams
      ? step.buildParams.feeUsd
      : step.buildParams.extraParams?.feeUsd;
  return typeof fee === 'number' ? fee : undefined;
}

export interface DemoRoute {
  bridgeId: BridgeId;
  feeUsd: number;
  timeSeconds: number;
}

/**
 * Sample routes for a bridge step, the planned bridge first. A step that already
 * carries a fee has had its route chosen, so only that route comes back.
 */
export function demoBridgeRoutes(
  toChain: string,
  plannedBridgeId: string,
  plannedFeeUsd?: number,
): DemoRoute[] {
  const routes = DEMO_BRIDGE_QUOTES[toChain] ?? [];
  const planned = routes.find((r) => r.bridgeId === plannedBridgeId) ?? routes[0];
  if (!planned) return [];
  if (plannedFeeUsd !== undefined) return [{ ...planned, feeUsd: plannedFeeUsd }];
  return [planned, ...routes.filter((r) => r !== planned)];
}

function demoStepCost(step: SequenceStep): StepCost {
  const cost: StepCost = {
    stepId: step.id,
    stepLabel: step.label,
    chain: step.chain,
    gasCostUsd: demoStepGasUsd(step),
  };
  const ownFeeUsd = stepOwnFeeUsd(step);
  if ('fromChain' in step.buildParams) {
    const [route] = demoBridgeRoutes(step.buildParams.toChain, step.pluginId, ownFeeUsd);
    return { ...cost, bridgeFeeUsd: route?.feeUsd ?? 0 };
  }
  return ownFeeUsd === undefined ? cost : { ...cost, swapFeeUsd: ownFeeUsd };
}

/** The APY the demo shows elsewhere for the market a withdraw or deposit step touches. */
function demoStepApy(step: SequenceStep): number | undefined {
  if ('fromChain' in step.buildParams) return undefined;
  const { protocol, chain, asset } = step.buildParams;
  const markets = getDepositDestinations(asset, chain).filter((d) => d.protocol === protocol);
  // The builder puts the chosen vault's name in the label; a protocol can list several.
  const chosen = markets.find((d) => step.label.includes(depositTargetName(d)));
  const held = DEMO_POSITIONS.find(
    (p) =>
      p.protocol === protocol &&
      p.chain === chain &&
      p.asset === asset &&
      p.positionType !== 'borrow',
  );
  return chosen?.apy ?? held?.currentApy ?? markets[0]?.apy;
}

/**
 * What the funds earned before a plan that has no withdraw step. A position held
 * as a token, such as a Pendle PT, earns until it is swapped or bridged away;
 * anything else starts as an idle wallet balance.
 */
function demoHeldTokenApy(plan: SequencePlan): number | null {
  const first = plan.steps[0];
  const asset =
    'fromChain' in first.buildParams ? first.buildParams.token : first.buildParams.asset;
  const held = DEMO_POSITIONS.find(
    (p) => p.positionType === 'pendle-pt' && p.chain === first.chain && p.asset === asset,
  );
  return held ? held.currentApy : 0;
}

/**
 * Yield before and after the plan, or `null` when the two cannot be compared: it
 * does not end in a priced deposit, or it repays debt, whose saved interest a
 * deposit APY does not show.
 */
function demoYield(plan: SequencePlan): { current: number; target: number } | null {
  const byAction = (action: string) =>
    plan.steps.find((s) => 'action' in s.buildParams && s.buildParams.action === action);
  if (byAction('repay')) return null;
  const deposit = byAction('supply');
  const withdraw = byAction('withdraw');
  const target = deposit && demoStepApy(deposit);
  const current = withdraw ? demoStepApy(withdraw) : demoHeldTokenApy(plan);
  return target === undefined || current === undefined || current === null
    ? null
    : { current, target };
}

/** Itemized demo cost, derived only from the plan's own steps. */
export function demoPlanCost(plan: SequencePlan): CostPreviewResult {
  const steps = plan.steps.map(demoStepCost);
  const sum = (pick: (s: StepCost) => number | undefined) =>
    steps.reduce((total, s) => total + (pick(s) ?? 0), 0);

  const totalGasUsd = sum((s) => s.gasCostUsd);
  const totalBridgeFeeUsd = sum((s) => s.bridgeFeeUsd);
  const totalSwapFeeUsd = sum((s) => s.swapFeeUsd);
  const totalCostUsd = totalGasUsd + totalBridgeFeeUsd + totalSwapFeeUsd;

  const amountUsd = plan.positionSizeUsd ?? 0;
  const yields = demoYield(plan);
  const netUpliftDecimal = yields && yields.target - yields.current;
  // After a swap the price of the new asset matters more than the two rates.
  const swaps = plan.steps.some(
    (s) => 'action' in s.buildParams && s.buildParams.action === 'swap',
  );
  const dailyYieldGainUsd =
    yields && !swaps ? dailyGain(amountUsd, yields.current, yields.target) : null;

  const result: CostPreviewResult = {
    steps,
    totalCostUsd,
    totalGasUsd,
    totalBridgeFeeUsd,
    totalSwapFeeUsd,
    totalSlippageUsd: 0,
    currentApyDecimal: yields?.current ?? null,
    targetApyDecimal: yields?.target ?? null,
    netUpliftDecimal,
    dailyYieldGainUsd,
    breakEvenDays:
      dailyYieldGainUsd === null ? null : breakEvenDays(dailyYieldGainUsd, totalCostUsd),
    targetUtilisationDecimal: null,
    quoteFetchedAt: new Date(),
    warnings: [],
  };
  return { ...result, warnings: detectWarnings(result, amountUsd) };
}
