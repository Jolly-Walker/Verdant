import type {
  SequencePlan,
  SequenceStep,
  SerializedSequencePlan,
  SerializedSequenceStep,
  StepTransaction,
} from '@/types/sequencer';
import { ALL_CHAINS, type UnsignedTx } from '@/types/shared';

export function serializeSequenceStep(step: SequenceStep): SerializedSequenceStep {
  return {
    ...step,
    transactions: step.transactions?.map((tx) => ({
      ...tx,
      unsignedTx: {
        ...tx.unsignedTx,
        value: tx.unsignedTx.value.toString(),
        gasLimit: tx.unsignedTx.gasLimit?.toString(),
      },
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

/**
 * The step the UI should focus. The active step only exists while a step is
 * still *pending* — it goes null the moment one starts simulating — so this
 * falls back to the first unconfirmed step whose dependencies are all met
 * (simulating, ready, or failed), which is the one the user is working on.
 */
export function getFocusedStep(plan: SequencePlan): SequenceStep | null {
  return (
    getActiveStep(plan) ??
    plan.steps.find((step) => step.status !== 'confirmed' && dependenciesConfirmed(plan, step)) ??
    null
  );
}

export function canSimulateStep(plan: SequencePlan, stepId: string): boolean {
  const step = plan.steps.find((s) => s.id === stepId);
  if (!step) return false;
  if (step.status !== 'pending') return false;

  return dependenciesConfirmed(plan, step);
}

export function canExecuteStep(plan: SequencePlan, stepId: string): boolean {
  const step = plan.steps.find((s) => s.id === stepId);
  if (!step) return false;
  return step.status === 'ready' && step.simulation?.success === true && !!currentTransaction(step);
}

/** Only a bridge step's params carry both chains. Its id and plugin can be anything. */
export function isBridgeStep(step: SequenceStep): boolean {
  return 'fromChain' in step.buildParams;
}

/** Whether the step's bridge quote is too old to sign. Other steps never expire. */
export function isRouteExpired(step: SequenceStep, nowMs = Date.now()): boolean {
  return !!step.route && new Date(step.route.expiresAt).getTime() <= nowMs;
}

export function confirmedTransactions(step: SequenceStep): StepTransaction[] {
  return step.transactions?.filter((tx) => tx.confirmed) ?? [];
}

/** The transaction to sign or wait for: the first that is not mined. */
export function currentTransaction(step: SequenceStep): StepTransaction | undefined {
  return step.transactions?.find((tx) => !tx.confirmed);
}

/** Replaces what is left to sign. What is already mined stays. */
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

/** The wallet is about to be asked. */
export function beginSigning(step: SequenceStep, nonce?: number): Partial<SequenceStep> {
  return { status: 'signing', transactions: updateCurrentTransaction(step, { nonce }) };
}

/** The wallet sent the current transaction. */
export function recordBroadcast(step: SequenceStep, txHash: string): Partial<SequenceStep> {
  return { status: 'signing', transactions: updateCurrentTransaction(step, { txHash }) };
}

/** The current transaction is mined. The step is only done when that was its last one. */
export function recordMined(step: SequenceStep, txHash: string): Partial<SequenceStep> {
  const transactions = updateCurrentTransaction(step, { txHash, confirmed: true });
  if (transactions?.some((tx) => !tx.confirmed)) {
    return { status: 'pending', transactions, simulation: undefined };
  }
  if (!('fromChain' in step.buildParams)) return { status: 'confirmed', transactions, txHash };
  const { route } = step;
  return {
    status: 'bridging',
    transactions,
    txHash,
    // The route is settled now, so the plan and its cost follow it.
    ...(route && {
      pluginId: route.bridgeId,
      buildParams: { ...step.buildParams, feeUsd: route.feeUsd },
    }),
  };
}

/** The current transaction moved nothing: it reverted, or the wallet replaced it. */
export function recordVoided(step: SequenceStep): Partial<SequenceStep> {
  return {
    status: 'failed',
    transactions: updateCurrentTransaction(step, { txHash: undefined, nonce: undefined }),
  };
}

/**
 * The step's params with its amount held to what the bridge before it delivered:
 * a bridge takes its fee out of the transfer. `null` when that amount is unknown.
 */
export function withDeliveredAmount(
  plan: SequencePlan,
  step: SequenceStep,
): SequenceStep['buildParams'] | null {
  const params = step.buildParams;
  const [token, chain, spends] =
    'fromChain' in params
      ? [params.token, params.fromChain, true]
      : [params.asset, params.chain, params.action === 'supply' || params.action === 'repay'];
  if (!spends || params.amount === 'max') return params;

  const bridge = plan.steps.find(
    ({ id, buildParams: b }) =>
      step.dependsOn.includes(id) && 'fromChain' in b && b.token === token && b.toChain === chain,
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

  // Circular dependency check using topological sort approach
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
        break; // Only report once
      }
    }
  }

  return { valid: errors.length === 0, errors };
}
