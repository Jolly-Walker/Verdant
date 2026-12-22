import { parseUnits } from 'viem';
import { DEFAULT_MIN_USD_THRESHOLD } from '@/constants/settings';
import { getTokenDecimals, SUPPORTED_TOKENS } from '@/constants/tokens';
import {
  applyStepUpdate,
  computePlanStatus,
  deserializeSequencePlan,
  serializeSequencePlan,
} from '@/lib/sequencer/engine';
import {
  buildBridgeAndDepositPlan,
  buildCrossChainRebalancePlan,
  buildDeleverageAavePlan,
  buildExitPendlePlan,
  buildRepayAndWithdrawPlan,
} from '@/lib/sequencer/templates';
import type {
  BridgeAndDepositParams,
  CrossChainRebalanceParams,
  DeleverageAaveParams,
  ExitPendleParams,
  RepayAndWithdrawParams,
  SequencePlan,
  SequenceStep,
  SerializedSequencePlan,
  SimulationResult,
  StateChange,
  TemplateId,
  TemplateParams,
} from '@/types/sequencer';
import { demoPlanCost, demoStepGasUsd } from './cost';
import { DEMO_POSITIONS } from './positions';
import { readSession, writeSession } from './session';
import { DEMO_WALLET_ADDRESS } from './wallet';

const DEMO_SLIPPAGE_PERCENT = 0.5;

/** Prices for template-form assets the demo portfolio does not hold. */
const UNHELD_ASSET_PRICES: Record<string, number> = {
  USDT: 1,
  DAI: 1,
  wstETH: 4060,
  WBTC: 65_000,
};

/** Every token the demo offers without registry metadata (DAI, PT-stETH) has 18 decimals. */
function demoDecimals(asset: string): number {
  return getTokenDecimals(asset) ?? 18;
}

function toAtomic(amount: string, asset: string): string {
  // toFixed first: builder amounts are stringified floats and may use exponents.
  return parseUnits(Number(amount).toFixed(8), demoDecimals(asset)).toString();
}

function demoUsdValue(amount: string, asset: string): number {
  const price =
    DEMO_POSITIONS.find((p) => p.asset === asset)?.priceUsd ?? UNHELD_ASSET_PRICES[asset];
  if (price === undefined) throw new Error(`The demo has no price for ${asset}.`);
  const usd = Number(amount) * price;
  if (!(usd >= DEFAULT_MIN_USD_THRESHOLD)) {
    throw new Error(`Minimum transaction size of $${DEFAULT_MIN_USD_THRESHOLD} USD required.`);
  }
  return usd;
}

/** Bridges take atomic amounts, while the forms and protocol steps use token units. */
function withAtomicBridgeAmounts(plan: SequencePlan): SequencePlan {
  return {
    ...plan,
    steps: plan.steps.map((step) =>
      'fromChain' in step.buildParams
        ? {
            ...step,
            buildParams: {
              ...step.buildParams,
              amount: toAtomic(step.buildParams.amount, step.buildParams.token),
            },
          }
        : step,
    ),
  };
}

function buildTemplatePlan(templateId: TemplateId, params: TemplateParams): SequencePlan {
  const walletAddress = DEMO_WALLET_ADDRESS;

  // Each case casts to the params type its template is submitted with
  // (`useTemplateParams.buildParams`, `LoopModal`, `SequenceBuilderModal`).
  switch (templateId) {
    case 'bridgeAndDeposit': {
      const p = params as BridgeAndDepositParams;
      const amountUsd = demoUsdValue(p.amount, p.asset);
      return withAtomicBridgeAmounts(
        buildBridgeAndDepositPlan({
          ...p,
          slippagePercent: DEMO_SLIPPAGE_PERCENT,
          walletAddress,
          amountUsd,
        }),
      );
    }
    case 'crossChainRebalance': {
      const p = params as CrossChainRebalanceParams;
      const amountUsd = demoUsdValue(p.amount, p.asset);
      return withAtomicBridgeAmounts(
        buildCrossChainRebalancePlan({
          ...p,
          slippagePercent: DEMO_SLIPPAGE_PERCENT,
          walletAddress,
          amountUsd,
        }),
      );
    }
    case 'repayAndWithdraw': {
      const p = params as RepayAndWithdrawParams;
      demoUsdValue(p.collateralAmount, p.collateralAsset);
      const amountUsd = demoUsdValue(p.borrowAmount, p.borrowAsset);
      return buildRepayAndWithdrawPlan({ ...p, walletAddress, amountUsd });
    }
    case 'deleverageAave': {
      const p = params as DeleverageAaveParams;
      // LoopModal sends USD values with atomic amounts; the template form sends
      // neither, only the token amounts the user typed.
      if (p.totalDebtUsd !== undefined) return buildDeleverageAavePlan({ ...p, walletAddress });
      const totalDebtUsd = demoUsdValue(p.totalDebt, p.borrowAsset);
      return buildDeleverageAavePlan({
        ...p,
        totalDebt: toAtomic(p.totalDebt, p.borrowAsset),
        totalCollateral: toAtomic(p.totalCollateral, p.collateralAsset),
        totalDebtUsd,
        totalCollateralUsd: demoUsdValue(p.totalCollateral, p.collateralAsset),
        amountUsd: totalDebtUsd,
        walletAddress,
      });
    }
    case 'exitPendle': {
      const p = params as ExitPendleParams;
      const amountUsd = demoUsdValue(p.amount, p.underlyingAsset);
      return buildExitPendlePlan(
        {
          ...p,
          amount: toAtomic(p.amount, p.ptAsset),
          slippagePercent: DEMO_SLIPPAGE_PERCENT,
          walletAddress,
          amountUsd,
        },
        // Sample redemption at par, in place of Pendle's server-side quote.
        toAtomic(p.amount, p.underlyingAsset),
      );
    }
    case 'custom':
      return withAtomicBridgeAmounts((params as { customPlan: SequencePlan }).customPlan);
  }
}

/** Builds the plan the user configured, with the same template builders as the live route. */
export function buildDemoPlan(templateId: TemplateId, params: TemplateParams): SequencePlan {
  const plan: SequencePlan = {
    ...buildTemplatePlan(templateId, params),
    id: crypto.randomUUID(),
    walletAddress: DEMO_WALLET_ADDRESS,
    createdAt: new Date(),
    status: 'draft',
    templateId,
  };
  return { ...plan, totalCostUsd: demoPlanCost(plan).totalCostUsd };
}

/** Applies a step change and re-derives everything on the plan that depends on its steps. */
export function updateDemoStep(
  plan: SequencePlan,
  stepId: string,
  update: Partial<SequenceStep>,
): SequencePlan {
  const next = applyStepUpdate(plan, stepId, update);
  return {
    ...next,
    status: computePlanStatus(next),
    totalCostUsd: demoPlanCost(next).totalCostUsd,
  };
}

function demoStateChange(step: SequenceStep): StateChange {
  const p = step.buildParams;
  const isBridge = 'fromChain' in p;
  const asset = isBridge ? p.token : p.asset;
  const isAtomic = isBridge || p.extraParams?.isWei === true;
  const isInflow = !isBridge && p.action === 'withdraw';
  const atomic = isAtomic ? p.amount : toAtomic(p.amount, asset);
  return {
    type: 'balance',
    asset,
    assetAddress: SUPPORTED_TOKENS[asset]?.addresses[step.chain] ?? '',
    change: isInflow ? atomic : `-${atomic}`,
    decimals: demoDecimals(asset),
    chainId: step.chain,
  };
}

export function demoSimulation(step: SequenceStep): SimulationResult {
  return {
    success: true,
    gasEstimate: 185_000n,
    gasCostUsd: demoStepGasUsd(step),
    simulatedAt: new Date(),
    stateChanges: [demoStateChange(step)],
    warnings: [],
  };
}

const planKey = (planId: string) => `verdant:demo-plan:${planId}`;

export function saveDemoPlan(plan: SequencePlan): void {
  writeSession(planKey(plan.id), serializeSequencePlan(plan));
}

/**
 * Restores a plan after a refresh. A step caught mid-simulation or mid-signature
 * lost the timer that would have finished it, so it goes back to where the user
 * can start that action again.
 */
export function loadDemoPlan(planId: string): SequencePlan | null {
  const saved = readSession<SerializedSequencePlan>(planKey(planId));
  if (!saved) return null;
  const plan = deserializeSequencePlan(saved);
  return {
    ...plan,
    steps: plan.steps.map((step) => {
      if (step.status === 'simulating') return { ...step, status: 'pending' };
      if (step.status === 'signing') return { ...step, status: 'ready' };
      return step;
    }),
  };
}
