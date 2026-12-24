import { formatUnits, parseUnits } from 'viem';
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
  BridgeRoute,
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
import type { BridgeId } from '@/types/shared';
import { demoBridgeRoutes, demoPlanCost, demoStepGasUsd } from './cost';
import { DEMO_POSITIONS } from './positions';
import { readSession, writeSession } from './session';
import { DEMO_WALLET_ADDRESS } from './wallet';

const DEMO_SLIPPAGE_PERCENT = 0.5;

/** Prices for template-form assets the demo portfolio does not hold. */
const UNHELD_ASSET_PRICES: Record<string, number> = {
  USDT: 1,
  DAI: 1,
  wstETH: 4060,
  stETH: 3377,
  WBTC: 65_000,
};

/** `amount` is in base units, as in every plan. */
function demoUsdValue(amount: string, asset: string): number {
  const price =
    DEMO_POSITIONS.find((p) => p.asset === asset)?.priceUsd ?? UNHELD_ASSET_PRICES[asset];
  if (price === undefined) throw new Error(`The demo has no price for ${asset}.`);
  const usd = Number(formatUnits(BigInt(amount), demoDecimals(asset))) * price;
  if (!(usd >= DEFAULT_MIN_USD_THRESHOLD)) {
    throw new Error(`Minimum transaction size of $${DEFAULT_MIN_USD_THRESHOLD} USD required.`);
  }
  return usd;
}

function demoDecimals(asset: string): number {
  const decimals = getTokenDecimals(asset);
  if (decimals === undefined) throw new Error(`The demo does not know ${asset}.`);
  return decimals;
}

function buildTemplatePlan(templateId: TemplateId, params: TemplateParams): SequencePlan {
  const walletAddress = DEMO_WALLET_ADDRESS;

  // Each case casts to the params type its template is submitted with
  // (`useTemplateParams.buildParams`, `LoopModal`, `SequenceBuilderModal`).
  switch (templateId) {
    case 'bridgeAndDeposit': {
      const p = params as BridgeAndDepositParams;
      const amountUsd = demoUsdValue(p.amount, p.asset);
      return buildBridgeAndDepositPlan({
        ...p,
        slippagePercent: DEMO_SLIPPAGE_PERCENT,
        walletAddress,
        amountUsd,
      });
    }
    case 'crossChainRebalance': {
      const p = params as CrossChainRebalanceParams;
      const amountUsd = demoUsdValue(p.amount, p.asset);
      return buildCrossChainRebalancePlan({
        ...p,
        slippagePercent: DEMO_SLIPPAGE_PERCENT,
        walletAddress,
        amountUsd,
      });
    }
    case 'repayAndWithdraw': {
      const p = params as RepayAndWithdrawParams;
      demoUsdValue(p.collateralAmount, p.collateralAsset);
      const amountUsd = demoUsdValue(p.borrowAmount, p.borrowAsset);
      return buildRepayAndWithdrawPlan({ ...p, walletAddress, amountUsd });
    }
    case 'deleverageAave': {
      const p = params as DeleverageAaveParams;
      // LoopModal sends USD values too; the template form sends only the amounts.
      if (p.totalDebtUsd !== undefined) return buildDeleverageAavePlan({ ...p, walletAddress });
      const totalDebtUsd = demoUsdValue(p.totalDebt, p.borrowAsset);
      return buildDeleverageAavePlan({
        ...p,
        totalDebtUsd,
        totalCollateralUsd: demoUsdValue(p.totalCollateral, p.collateralAsset),
        amountUsd: totalDebtUsd,
        walletAddress,
      });
    }
    case 'exitPendle': {
      const p = params as ExitPendleParams;
      // Sample redemption at par, in place of Pendle's server-side quote.
      const redeemed = parseUnits(
        formatUnits(BigInt(p.amount), demoDecimals(p.ptAsset)),
        demoDecimals(p.underlyingAsset),
      ).toString();
      const amountUsd = demoUsdValue(redeemed, p.underlyingAsset);
      return buildExitPendlePlan(
        {
          ...p,
          slippagePercent: DEMO_SLIPPAGE_PERCENT,
          walletAddress,
          amountUsd,
        },
        redeemed,
      );
    }
    case 'custom':
      return (params as { customPlan: SequencePlan }).customPlan;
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
  const isInflow = !isBridge && p.action === 'withdraw';
  return {
    type: 'balance',
    asset,
    assetAddress: SUPPORTED_TOKENS[asset]?.addresses[step.chain] ?? '',
    change: isInflow ? p.amount : `-${p.amount}`,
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

/** The route a bridge step was simulated with, as the live server would record it. */
export function demoRoute(step: SequenceStep, bridgeId?: BridgeId): BridgeRoute | undefined {
  if (!('fromChain' in step.buildParams)) return undefined;
  const { toChain, feeUsd } = step.buildParams;
  const routes = demoBridgeRoutes(toChain, step.pluginId, feeUsd);
  const route = routes.find((r) => r.bridgeId === bridgeId) ?? routes[0];
  if (!route) return undefined;
  return {
    bridgeId: route.bridgeId,
    feeUsd: route.feeUsd,
    estimatedTimeSeconds: route.timeSeconds,
    expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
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
