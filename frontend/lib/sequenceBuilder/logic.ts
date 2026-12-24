import { getProtocolDisplayName, getVenueName } from '@/lib/plugins/protocols/metadata';
import { getChainDisplayName } from '@/lib/utils/chains';
import { dailyGain } from '@/lib/utils/payback';
import { toTokenBaseUnits } from '@/lib/utils/units';
import type { Position } from '@/types/position';
import type { SequencePlan, SequenceStep } from '@/types/sequencer';
import type { BridgeQuoteParams, ChainId, TxBuildParams } from '@/types/shared';
import { depositTargetName, SAMPLE_GAS_PER_STEP_USD } from './fixtures';
import type { ActionType, BuilderStep, TokenState } from './types';

// Returns which actions are valid given the current token state
export function getEligibleActions(
  tokenState: TokenState,
  userPositions: Position[],
): ActionType[] {
  const actions: ActionType[] = [];

  const isSupplyPosition = tokenState.positionType === 'supply';

  if (isSupplyPosition) {
    actions.push('withdraw');
    // No other actions — user must withdraw first
    return actions;
  }

  // From wallet/transit token:
  actions.push('bridge');
  actions.push('swap');
  actions.push('deposit');
  actions.push('repay');
  actions.push('repayAndWithdraw');

  // Filter repay/repayAndWithdraw if no matching borrow positions
  const hasBorrowMatch = userPositions.some(
    (p) =>
      p.positionType === 'borrow' && p.chain === tokenState.chain && p.asset === tokenState.token,
  );
  if (!hasBorrowMatch) {
    return actions.filter((a) => a !== 'repay' && a !== 'repayAndWithdraw');
  }

  return actions;
}

// Computes the net token delta for the summary bar
export function computeTokenDelta(steps: BuilderStep[]): {
  input: { token: string; amount: number; chain: ChainId } | null;
  output: { token: string; amount: number; chain: ChainId; label: string } | null;
  totalFeeUsd: number;
  feeBreakdown: { label: string; feeUsd: number }[];
} {
  const source = steps[0];
  if (source?.kind !== 'source')
    return { input: null, output: null, totalFeeUsd: 0, feeBreakdown: [] };

  const input = {
    token: source.tokenOut.token,
    amount: source.tokenOut.amount,
    chain: source.tokenOut.chain,
  };

  let totalFeeUsd = 0;
  const feeBreakdown: { label: string; feeUsd: number }[] = [];

  let outputLabel = '';
  let outputToken = '';
  let outputAmount = source.tokenOut.amount;
  let outputChain = source.tokenOut.chain;

  for (const step of steps) {
    if (step.kind === 'bridge') {
      totalFeeUsd += step.feeUsd;
      feeBreakdown.push({ label: 'Sample bridge fee', feeUsd: step.feeUsd });
      outputChain = step.toChain;
      outputAmount = step.tokenOut.amount;
    } else if (step.kind === 'swap') {
      totalFeeUsd += step.feeUsd;
      feeBreakdown.push({ label: 'Swap fee', feeUsd: step.feeUsd });
      outputToken = step.tokenOut.token;
      outputAmount = step.tokenOut.amount;
    } else if (step.kind === 'deposit') {
      outputToken = step.destination.outputTokenSymbol;
      outputLabel = step.destination.displayName;
    } else if (step.kind === 'repay') {
      outputToken = 'debt repaid';
      outputLabel = 'Debt repaid';
    } else if (step.kind === 'repayAndWithdraw') {
      outputToken = step.tokenOut.token;
      outputAmount = step.tokenOut.amount;
      outputChain = step.tokenOut.chain;
    } else if (step.kind === 'withdraw') {
      outputToken = step.tokenOut.token;
      outputAmount = step.tokenOut.amount;
    }
  }

  const output = outputToken
    ? {
        token: outputToken,
        amount: outputAmount,
        chain: outputChain,
        label: outputLabel,
      }
    : null;

  return { input, output, totalFeeUsd, feeBreakdown };
}

/** The transactions each builder step turns into, in order (see `builderStepsToSequencePlan`). */
const STEP_TRANSACTIONS: Record<ActionType, string[]> = {
  withdraw: ['withdraw'],
  bridge: ['bridge'],
  swap: ['swap'],
  repay: ['repay'],
  repayAndWithdraw: ['repay', 'withdraw'],
  deposit: ['deposit'],
};

function plannedTransactions(steps: BuilderStep[]): string[] {
  return steps.flatMap((s) =>
    s.kind === 'source' || s.kind === 'action-select' ? [] : STEP_TRANSACTIONS[s.kind],
  );
}

/** Flat gas estimate. Bridges carry none: their sample fee is all-in. */
export function estimateGasUsd(steps: BuilderStep[]): number {
  return plannedTransactions(steps).filter((t) => t !== 'bridge').length * SAMPLE_GAS_PER_STEP_USD;
}

/**
 * What a move adds in a day and what it costs, or `null` when the rates before and
 * after do not settle that: it does not end in a deposit, it repays debt, a rate is
 * unknown, or it swaps, after which the price of the new asset matters more.
 * Positions and markets report an unknown rate as 0, and reading that as "earns
 * nothing" would flatter the move.
 */
export function movePayback(
  steps: BuilderStep[],
  positions: Position[],
): { dailyGainUsd: number; costUsd: number } | null {
  const source = steps[0];
  const last = steps[steps.length - 1];
  if (source?.kind !== 'source' || last.kind !== 'deposit') return null;
  if (steps.some((s) => s.kind === 'repayAndWithdraw' || s.kind === 'swap')) return null;

  const { sourcePositionId, amountUsd } = source.tokenOut;
  // No position behind it means an idle wallet balance, which really earns nothing.
  const currentApy = sourcePositionId
    ? positions.find((p) => p.id === sourcePositionId)?.currentApy
    : 0;
  const targetApy = last.destination.apy;
  if (currentApy === undefined || (sourcePositionId && currentApy <= 0)) return null;
  if (!(targetApy > 0) || !(amountUsd > 0)) return null;

  const costUsd = computeTokenDelta(steps).totalFeeUsd + estimateGasUsd(steps);
  return { dailyGainUsd: dailyGain(amountUsd, currentApy, targetApy), costUsd };
}

/** Names a custom plan after what it does, e.g. "Withdraw, bridge, and deposit USDC". */
function describeSequence(steps: BuilderStep[]): string {
  const list = new Intl.ListFormat('en').format(new Set(plannedTransactions(steps)));
  const asset = steps[0]?.kind === 'source' ? steps[0].tokenOut.token : '';
  return `${list.charAt(0).toUpperCase()}${list.slice(1)} ${asset}`.trim();
}

/** Turns the canvas into a plan. The canvas counts in token units; every plan step carries base units. */
export function builderStepsToSequencePlan(
  steps: BuilderStep[],
  walletAddress: string,
  positions: Position[],
): SequencePlan {
  const sequenceSteps: SequenceStep[] = [];
  let previousStepId: string | null = null;

  const source = steps[0];
  const positionSizeUsd = source && source.kind === 'source' ? source.tokenOut.amountUsd : 0;

  steps.forEach((step, idx) => {
    if (step.kind === 'source' || step.kind === 'action-select') return;

    const stepId = `${step.kind}-${idx}`;
    const dependsOn = previousStepId ? [previousStepId] : [];

    if (step.kind === 'repayAndWithdraw') {
      const borrowPos = positions.find((p) => p.id === step.targetPositionId);
      const protocol = borrowPos?.protocol || 'aave';

      // The withdraw is sized by the builder-computed `tokenOut` (the collateral
      // that flows to the next step) — NOT the full largest collateral position.
      // Withdrawing the entire collateral against still-outstanding debt would
      // breach the Aave HF guard at execution. Resolve the collateral's protocol
      // from the matching supply position (falling back to the repay protocol),
      // and never substitute a hardcoded WETH/max guess.
      const collateralPos =
        positions.find((p) => p.id === step.tokenOut.sourcePositionId) ??
        positions.find(
          (p) =>
            p.protocol === protocol &&
            p.chain === step.tokenOut.chain &&
            p.asset === step.tokenOut.token &&
            p.positionType === 'supply',
        );
      const withdrawProtocol = collateralPos?.protocol || protocol;

      const repayStepId = `repay-${idx}`;
      const withdrawStepId = `withdraw-${idx}`;

      // Step 1: Repay
      sequenceSteps.push({
        id: repayStepId,
        label: `Repay ${step.tokenIn.token} debt to ${getProtocolDisplayName(protocol)} on ${getChainDisplayName(step.tokenIn.chain)}`,
        chain: step.tokenIn.chain,
        pluginId: protocol,
        dependsOn,
        status: 'pending',
        buildParams: {
          action: 'repay',
          protocol,
          chain: step.tokenIn.chain,
          asset: step.tokenIn.token,
          amount: toTokenBaseUnits(step.tokenIn.amount, step.tokenIn.token),
          userAddress: walletAddress,
          extraParams: { isWei: true },
        },
      });

      // Step 2: Withdraw the planned collateral amount (depends on repay)
      sequenceSteps.push({
        id: withdrawStepId,
        label: `Withdraw ${step.tokenOut.token} from ${getProtocolDisplayName(withdrawProtocol)} on ${getChainDisplayName(step.tokenOut.chain)}`,
        chain: step.tokenOut.chain,
        pluginId: withdrawProtocol,
        dependsOn: [repayStepId],
        status: 'pending',
        buildParams: {
          action: 'withdraw',
          protocol: withdrawProtocol,
          chain: step.tokenOut.chain,
          asset: step.tokenOut.token,
          amount: toTokenBaseUnits(step.tokenOut.amount, step.tokenOut.token),
          userAddress: walletAddress,
          extraParams: { isWei: true, vaultAddress: collateralPos?.metadata.vaultAddress },
        },
      });

      previousStepId = withdrawStepId;
      return;
    }

    let label = '';
    let pluginId: string = '';
    let buildParams: Record<string, unknown> = {};

    switch (step.kind) {
      case 'withdraw': {
        const pos = positions.find((p) => p.id === step.sourcePositionId);
        const protocol = pos?.protocol || 'aave';
        label = `Withdraw ${step.tokenIn.token} from ${pos ? getVenueName(pos) : getProtocolDisplayName(protocol)} on ${getChainDisplayName(step.tokenIn.chain)}`;
        pluginId = protocol;
        buildParams = {
          action: 'withdraw',
          protocol,
          chain: step.tokenIn.chain,
          asset: step.tokenIn.token,
          amount: toTokenBaseUnits(step.tokenIn.amount, step.tokenIn.token),
          userAddress: walletAddress,
          extraParams: { isWei: true, vaultAddress: pos?.metadata.vaultAddress },
        };
        break;
      }
      case 'bridge': {
        label = `Bridge ${step.tokenIn.token} from ${getChainDisplayName(step.tokenIn.chain)} to ${getChainDisplayName(step.toChain)}`;
        pluginId = step.bridgeId;
        buildParams = {
          fromChain: step.tokenIn.chain,
          toChain: step.toChain,
          token: step.tokenIn.token,
          amount: toTokenBaseUnits(step.tokenIn.amount, step.tokenIn.token),
          recipientAddress: walletAddress,
          slippagePercent: 0.5,
        };
        break;
      }
      case 'swap': {
        label = `Swap ${step.tokenIn.token} for ${step.toToken} on ${getChainDisplayName(step.tokenIn.chain)} via 1inch`;
        pluginId = '1inch';
        buildParams = {
          action: 'swap',
          protocol: '1inch',
          chain: step.tokenIn.chain,
          asset: step.tokenIn.token,
          amount: toTokenBaseUnits(step.tokenIn.amount, step.tokenIn.token),
          userAddress: walletAddress,
          extraParams: {
            toToken: step.toToken,
            feeUsd: step.feeUsd,
            isWei: true,
          },
        };
        break;
      }
      case 'deposit': {
        label = `Deposit ${step.tokenIn.token} into ${depositTargetName(step.destination)}`;
        pluginId = step.destination.protocol;
        buildParams = {
          action: 'supply',
          protocol: step.destination.protocol,
          chain: step.tokenIn.chain,
          asset: step.tokenIn.token,
          amount: toTokenBaseUnits(step.tokenIn.amount, step.tokenIn.token),
          userAddress: walletAddress,
          extraParams: { isWei: true, vaultAddress: step.destination.vaultAddress },
        };
        break;
      }
      case 'repay': {
        const borrowPos = positions.find((p) => p.id === step.targetPositionId);
        const protocol = borrowPos?.protocol || 'aave';
        label = `Repay ${step.tokenIn.token} debt to ${getProtocolDisplayName(protocol)} on ${getChainDisplayName(step.tokenIn.chain)}`;
        pluginId = protocol;
        buildParams = {
          action: 'repay',
          protocol,
          chain: step.tokenIn.chain,
          asset: step.tokenIn.token,
          amount: toTokenBaseUnits(step.tokenIn.amount, step.tokenIn.token),
          userAddress: walletAddress,
          extraParams: { isWei: true },
        };
        break;
      }
    }

    sequenceSteps.push({
      id: stepId,
      label,
      chain: step.tokenIn.chain,
      pluginId,
      dependsOn,
      status: 'pending',
      // buildParams is assembled per-action as a generic record above; it is
      // narrowed to the named build-param union here and validated at execution
      // time by validateBuildParams (/api/sequencer/simulate).
      buildParams: buildParams as unknown as TxBuildParams | BridgeQuoteParams,
    });

    previousStepId = stepId;
  });

  return {
    id: crypto.randomUUID(),
    walletAddress,
    createdAt: new Date(),
    status: 'draft',
    totalCostUsd: 0,
    positionSizeUsd,
    description: describeSequence(steps),
    steps: sequenceSteps,
    templateId: 'custom',
  };
}
