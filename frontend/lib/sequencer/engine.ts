import type {
  SequencePlan,
  SequenceStep,
  SerializedSequencePlan,
  SerializedSequenceStep,
  SerializedUnsignedTx,
  StepTransaction,
} from '@/types/sequencer';
import { ALL_CHAINS, type BridgeQuoteParams, type UnsignedTx } from '@/types/shared';

export function serializeUnsignedTx(tx: UnsignedTx): SerializedUnsignedTx {
  return { ...tx, value: tx.value.toString(), gasLimit: tx.gasLimit?.toString() };
}

export function serializeSequenceStep(step: SequenceStep): SerializedSequenceStep {
  return {
    ...step,
    transactions: step.transactions?.map((tx) => ({
      ...tx,
      unsignedTx: serializeUnsignedTx(tx.unsignedTx),
    })),
    simulation: step.simulation
      ? {
          ...step.simulation,
          gasEstimate: step.simulation.gasEstimate?.toString(),
          simulatedAt: step.simulation.simulatedAt.toISOString(),
          warnings: step.simulation.warnings,
        }
      : undefined,
  };
}

export function deserializeSequenceStep(step: SerializedSequenceStep): SequenceStep {
  return {
    ...step,
    transactions: step.transactions?.map((tx) => ({
      ...tx,
      unsignedTx: {
        ...tx.unsignedTx,
        value: BigInt(tx.unsignedTx.value),
        gasLimit: tx.unsignedTx.gasLimit ? BigInt(tx.unsignedTx.gasLimit) : undefined,
      },
    })),
    simulation: step.simulation
      ? {
          ...step.simulation,
          gasEstimate: step.simulation.gasEstimate
            ? BigInt(step.simulation.gasEstimate)
            : undefined,
          simulatedAt: new Date(step.simulation.simulatedAt),
          warnings: step.simulation.warnings,
        }
      : undefined,
  };
}

export function serializeSequencePlan(plan: SequencePlan): SerializedSequencePlan {
  return {
    ...plan,
    createdAt: plan.createdAt.toISOString(),
    steps: plan.steps.map(serializeSequenceStep),
  };
}

export function deserializeSequencePlan(plan: SerializedSequencePlan): SequencePlan {
  return {
    ...plan,
    createdAt: new Date(plan.createdAt),
    steps: plan.steps.map(deserializeSequenceStep),
  };
}

export function dependenciesConfirmed(plan: SequencePlan, step: SequenceStep): boolean {
  return step.dependsOn.every((depId) => {
    const depStep = plan.steps.find((s) => s.id === depId);
    return depStep?.status === 'confirmed';
  });
}

export function getActiveStep(plan: SequencePlan): SequenceStep | null {
  return (
    plan.steps.find((step) => step.status === 'pending' && dependenciesConfirmed(plan, step)) ??
    null
  );
}

export function getFocusedStep(plan: SequencePlan): SequenceStep | null {
  return (
    getActiveStep(plan) ??
    plan.steps.find((step) => step.status !== 'confirmed' && dependenciesConfirmed(plan, step)) ??
    null
  );
}

export function isBridgeParams(params: SequenceStep['buildParams']): params is BridgeQuoteParams {
  return 'fromChain' in params;
}

export function isBridgeStep(step: SequenceStep): boolean {
  return isBridgeParams(step.buildParams);
}

export function isRouteExpired(step: SequenceStep, nowMs = Date.now()): boolean {
  return !!step.route && new Date(step.route.expiresAt).getTime() <= nowMs;
}

export function confirmedTransactions(step: SequenceStep): StepTransaction[] {
  return step.transactions?.filter((tx) => tx.confirmed) ?? [];
}

export function currentTransaction(step: SequenceStep): StepTransaction | undefined {
  return step.transactions?.find((tx) => !tx.confirmed);
}

export function withRemainingTransactions(
  step: SequenceStep,
  remaining: UnsignedTx[],
): StepTransaction[] {
  return [...confirmedTransactions(step), ...remaining.map((unsignedTx) => ({ unsignedTx }))];
}

function updateCurrentTransaction(
  step: SequenceStep,
  update: Partial<StepTransaction>,
): StepTransaction[] | undefined {
  const current = currentTransaction(step);
  return step.transactions?.map((tx) => (tx === current ? { ...tx, ...update } : tx));
}

export function beginSigning(step: SequenceStep, nonce?: number): Partial<SequenceStep> {
  return { status: 'signing', transactions: updateCurrentTransaction(step, { nonce }) };
}

export function recordBroadcast(step: SequenceStep, txHash: string): Partial<SequenceStep> {
  return { status: 'signing', transactions: updateCurrentTransaction(step, { txHash }) };
}

export function recordMined(step: SequenceStep, txHash: string): Partial<SequenceStep> {
  const transactions = updateCurrentTransaction(step, { txHash, confirmed: true });
  if (transactions?.some((tx) => !tx.confirmed)) {
    return { status: 'pending', transactions, simulation: undefined };
  }
  if (!isBridgeParams(step.buildParams)) return { status: 'confirmed', transactions, txHash };
  const { route: usedRoute } = step;
  return {
    status: 'bridging',
    transactions,
    txHash,
    ...(usedRoute && {
      pluginId: usedRoute.bridgeId,
      buildParams: { ...step.buildParams, feeUsd: usedRoute.feeUsd },
    }),
  };
}

export function recordVoided(step: SequenceStep): Partial<SequenceStep> {
  return {
    status: 'failed',
    transactions: updateCurrentTransaction(step, { txHash: undefined, nonce: undefined }),
  };
}

/** The step's params, spending no more than the bridge before it delivered. `null` when that is unknown. */
export function withDeliveredAmount(
  plan: SequencePlan,
  step: SequenceStep,
): SequenceStep['buildParams'] | null {
  const params = step.buildParams;
  const [token, chain, spends] = isBridgeParams(params)
    ? [params.token, params.fromChain, true]
    : [params.asset, params.chain, params.action === 'supply' || params.action === 'repay'];
  if (!spends || params.amount === 'max') return params;

  const bridge = plan.steps.find(
    ({ id, buildParams: b }) =>
      step.dependsOn.includes(id) && isBridgeParams(b) && b.token === token && b.toChain === chain,
  );
  if (!bridge) return params;
  const delivered = bridge.route?.outputAmount;
  if (!delivered) return null;
  return BigInt(delivered) < BigInt(params.amount) ? { ...params, amount: delivered } : params;
}

export function applyStepUpdate(
  plan: SequencePlan,
  stepId: string,
  update: Partial<SequenceStep>,
): SequencePlan {
  return {
    ...plan,
    steps: plan.steps.map((step) => (step.id === stepId ? { ...step, ...update } : step)),
  };
}

export function computePlanStatus(plan: SequencePlan): SequencePlan['status'] {
  if (plan.steps.length === 0) return 'draft';
  if (plan.steps.every((s) => s.status === 'confirmed')) return 'complete';
  if (plan.steps.some((s) => s.status === 'failed')) return 'failed';
  if (plan.steps.some((s) => s.status !== 'pending')) return 'in-progress';
  return plan.status === 'draft' ? 'draft' : 'in-progress';
}

export function validatePlan(plan: SequencePlan): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!plan.steps || plan.steps.length === 0) {
    errors.push('Plan must have at least 1 step');
    return { valid: false, errors };
  }

  const validChains: readonly string[] = ALL_CHAINS;
  const stepIds = new Set(plan.steps.map((s) => s.id));

  for (const step of plan.steps) {
    if (!validChains.includes(step.chain)) {
      errors.push(`Step ${step.id} has invalid chainId: ${step.chain}`);
    }
    for (const depId of step.dependsOn) {
      if (!stepIds.has(depId)) {
        errors.push(`Step ${step.id} depends on non-existent step: ${depId}`);
      }
    }
  }

  const visited = new Set<string>();
  const recStack = new Set<string>();

  function dfs(nodeId: string) {
    if (!visited.has(nodeId)) {
      visited.add(nodeId);
      recStack.add(nodeId);

      const step = plan.steps.find((s) => s.id === nodeId);
      if (step) {
        for (const depId of step.dependsOn) {
          if (!visited.has(depId) && dfs(depId)) {
            return true;
          } else if (recStack.has(depId)) {
            return true;
          }
        }
      }
    }
    recStack.delete(nodeId);
    return false;
  }

  for (const step of plan.steps) {
    if (!visited.has(step.id)) {
      if (dfs(step.id)) {
        errors.push('Circular dependency detected in steps');
        break;
      }
    }
  }

  return { valid: errors.length === 0, errors };
}
