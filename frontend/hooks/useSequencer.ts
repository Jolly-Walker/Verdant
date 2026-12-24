import { useWallet as useSolanaWallet } from '@solana/wallet-adapter-react';
import { useCallback, useMemo, useRef, useState } from 'react';
import type { Hex } from 'viem';
import { useConfig, useSendTransaction, useSwitchChain } from 'wagmi';
import {
  applyStepUpdate,
  computePlanStatus,
  currentTransaction,
  dependenciesConfirmed,
  deserializeSequencePlan,
  deserializeSequenceStep,
  getActiveStep,
  recordBroadcast,
  recordVoided,
} from '@/lib/sequencer/engine';
import { TEMPLATE_REGISTRY } from '@/lib/sequencer/templates';
import {
  EVM_CHAIN_IDS,
  type MinedOutcome,
  requireNetwork,
  sendOnSolana,
  waitUntilMined,
  waitUntilMinedOnSolana,
  whyNothingWasSent,
} from '@/lib/sequencer/wallet';
import { fetchWithTimeout } from '@/lib/utils/fetch';
import type {
  SequencePlan,
  SequenceStep,
  SerializedSequencePlan,
  SimulationResult,
  TemplateId,
  TemplateParams,
} from '@/types/sequencer';
import type { BridgeId } from '@/types/shared';
import { useDemoSequencer } from './useDemoSequencer';
import { useWallet } from './useWallet';

export { TEMPLATE_REGISTRY };

// process.env.NEXT_PUBLIC_DEMO_MODE is a build-time constant — it never
// changes between renders, so branching on it is safe and the eslint
// rules-of-hooks suppression below is intentional and documented.
const IS_DEMO = process.env.NEXT_PUBLIC_DEMO_MODE === 'true';

const PATCH_TRIES = 3;
const RETRY_DELAY_MS = 500;
/** The server may wait for the last transaction, quote a bridge and simulate, one after the other. */
const SIMULATE_TIMEOUT_MS = 45_000;

/** The server turned a request down, and said why. */
class RefusedError extends Error {}

function findStep(plan: SequencePlan | null, stepId: string): SequenceStep {
  if (!plan) throw new Error('No active plan');
  const step = plan.steps.find((s) => s.id === stepId);
  if (!step) throw new Error('Step not found');
  return step;
}

function assertDependencies(plan: SequencePlan | null, step: SequenceStep, action: string): void {
  if (plan && !dependenciesConfirmed(plan, step)) {
    throw new Error(
      `Cannot ${action} step ${step.id}: unmet dependencies ${step.dependsOn.join(', ')}`,
    );
  }
}

export function useSequencer() {
  if (IS_DEMO) {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    return useDemoSequencer();
  }
  // eslint-disable-next-line react-hooks/rules-of-hooks
  return useRealSequencer();
}

function useRealSequencer() {
  const { address } = useWallet();
  const { sendTransactionAsync } = useSendTransaction();
  const { signTransaction: signSolanaTransaction } = useSolanaWallet();
  const { switchChainAsync } = useSwitchChain();
  const config = useConfig();
  const [plan, setPlan] = useState<SequencePlan | null>(null);
  const [isSimulating, setIsSimulating] = useState(false);
  /** The step whose wallet prompt or transaction is being waited for in this tab. */
  const [busyStepId, setBusyStepId] = useState<string | null>(null);

  // Written only by `commit`, so an action always reads the latest plan.
  const planRef = useRef<SequencePlan | null>(null);

  // Synchronous lock to prevent double execution race conditions
  const isBusy = useRef(false);

  const commit = useCallback((next: SequencePlan | null) => {
    planRef.current = next;
    setPlan(next);
  }, []);

  const updateStep = useCallback(
    (stepId: string, update: (step: SequenceStep) => Partial<SequenceStep>) => {
      const current = planRef.current;
      if (!current) return;
      const next = applyStepUpdate(current, stepId, update(findStep(current, stepId)));
      commit({ ...next, status: computePlanStatus(next) });
    },
    [commit],
  );

  const currentStep = useMemo(() => (plan ? getActiveStep(plan) : null), [plan]);

  const createPlan = useCallback(
    async (templateId: TemplateId, params: TemplateParams) => {
      if (!address) throw new Error('Wallet not connected');

      try {
        const body: {
          templateId: TemplateId;
          walletAddress: string;
          customPlan?: unknown;
          params?: TemplateParams;
        } = { templateId, walletAddress: address };
        if (templateId === 'custom') {
          body.customPlan = (params as { customPlan?: unknown }).customPlan;
        } else {
          body.params = params;
        }

        const res = await fetchWithTimeout('/api/sequencer/plan', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });

        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || 'Failed to create plan');
        }

        const { plan: serializedPlan } = await res.json();
        const newPlan = deserializeSequencePlan(serializedPlan);
        commit(newPlan);
        return newPlan;
      } catch (err) {
        console.error('Plan creation error:', err);
        throw err instanceof Error
          ? err
          : new Error('Network error — please check your connection and retry');
      }
    },
    [address],
  );

  /** Another tab may have moved the plan on, so take what the server has. */
  const syncPlan = useCallback(async (): Promise<void> => {
    const planId = planRef.current?.id;
    const res = await fetchWithTimeout(`/api/sequencer/plan/${planId}?wallet=${address}`);
    if (!res.ok) throw new Error('Could not load the plan');
    const { plan: serializedPlan } = await res.json();
    if (planRef.current?.id === planId) commit(deserializeSequencePlan(serializedPlan));
  }, [address, commit]);

  /** `bridgeId` picks the route of a bridge step. */
  const simulateStep = useCallback(
    async (stepId: string, bridgeId?: BridgeId): Promise<SimulationResult> => {
      const currentPlan = planRef.current;
      const step = findStep(currentPlan, stepId);
      assertDependencies(currentPlan, step, 'simulate');

      setIsSimulating(true);

      try {
        // Transition step to 'simulating' in UI immediately
        updateStep(stepId, () => ({ status: 'simulating' }));

        const res = await fetchWithTimeout('/api/sequencer/simulate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            planId: currentPlan?.id,
            stepId,
            walletAddress: address,
            bridgeId,
          }),
          timeout: SIMULATE_TIMEOUT_MS,
        });

        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          const message = err.error || 'Simulation failed';
          throw res.status === 409 ? new RefusedError(message) : new Error(message);
        }

        const { updatedStep: serializedUpdatedStep } = await res.json();
        const updatedStep = deserializeSequenceStep(serializedUpdatedStep);
        updateStep(stepId, () => updatedStep);

        if (!updatedStep.simulation) {
          throw new Error('Simulation response did not include a result');
        }
        return updatedStep.simulation;
      } catch (err) {
        console.error('Simulation error:', err);
        if (err instanceof RefusedError) await syncPlan().catch(() => {});
        // What was simulated before says nothing about this attempt. A step the
        // server has moved on is left as the server has it.
        updateStep(stepId, (s) =>
          s.status === 'simulating' || s.status === 'pending'
            ? { status: 'failed', simulation: undefined }
            : {},
        );
        throw err;
      } finally {
        setIsSimulating(false);
      }
    },
    [address, syncPlan, updateStep],
  );

  /**
   * Records an event on the server, trying again if it could not be reached. The
   * server decides what the event does, so the plan it answers with replaces ours.
   */
  const patchStep = useCallback(
    async (stepId: string, body: Record<string, unknown>, tries = 1): Promise<void> => {
      const planId = planRef.current?.id;
      for (let attempt = 1; ; attempt++) {
        let refusal: string | undefined;
        try {
          const res = await fetchWithTimeout(`/api/sequencer/plan/${planId}/step/${stepId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...body, walletAddress: address }),
          });
          if (res.ok) {
            const { plan: saved } = await res.json();
            if (planRef.current?.id === planId) commit(deserializeSequencePlan(saved));
            return;
          }
          const { error } = await res.json().catch(() => ({}));
          refusal = error;
          // The server understood and said no; asking again changes nothing.
          if (res.status >= 400 && res.status < 500) {
            if (res.status === 409) await syncPlan().catch(() => {});
            throw new RefusedError(refusal);
          }
        } catch (err) {
          if (err instanceof RefusedError || attempt >= tries) throw err;
        }
        if (attempt >= tries) throw new Error(refusal);
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS * attempt));
      }
    },
    [address, commit, syncPlan],
  );

  /** Waits until a sent transaction is mined, then moves the step on. */
  const settle = useCallback(
    async (stepId: string, sentHash: string): Promise<string> => {
      const step = findStep(planRef.current, stepId);
      let outcome: MinedOutcome;
      try {
        outcome =
          step.chain === 'solana'
            ? await waitUntilMinedOnSolana(sentHash)
            : await waitUntilMined(config, EVM_CHAIN_IDS[step.chain], sentHash);
      } catch (err) {
        console.error('Waiting for the transaction failed:', err);
        throw new Error(
          'Your transaction was sent, but it is not confirmed yet. Check again in a moment.',
        );
      }

      if (outcome.voided !== undefined) {
        updateStep(stepId, recordVoided);
        await patchStep(stepId, { status: 'failed', txHash: sentHash }, PATCH_TRIES).catch((err) =>
          console.error('Could not record the failed transaction:', err),
        );
        throw new Error(outcome.voided);
      }

      // Saved before it shows here: the next simulation starts as soon as it does,
      // and the server refuses that one until it knows this transaction is mined.
      try {
        await patchStep(
          stepId,
          { status: 'confirmed', txHash: outcome.txHash, replaces: sentHash },
          PATCH_TRIES,
        );
      } catch (err) {
        console.error('CRITICAL: Transaction mined but database update failed:', err);
        throw new Error(
          'Transaction successful on-chain, but Verdant could not save that. Check again before you go on.',
        );
      }
      return outcome.txHash;
    },
    [config, patchStep, updateStep],
  );

  /** Runs one wallet action at a time. A second call while one is under way does nothing. */
  const exclusively = useCallback(
    async (stepId: string, action: () => Promise<string>): Promise<string> => {
      if (isBusy.current) {
        console.warn(`Step ${stepId} is already executing, ignoring second call.`);
        return '';
      }
      isBusy.current = true;
      setBusyStepId(stepId);
      try {
        return await action();
      } finally {
        isBusy.current = false;
        setBusyStepId(null);
      }
    },
    [],
  );

  /**
   * Signs the step's next transaction and waits until it is mined. A step with
   * more to sign then goes back to `pending`, to be simulated on the new state.
   */
  const executeStep = useCallback(
    (stepId: string): Promise<string> =>
      exclusively(stepId, async () => {
        const step = findStep(planRef.current, stepId);
        assertDependencies(planRef.current, step, 'execute');
        if (step.status !== 'ready') throw new Error('Step is not ready to execute');
        const tx = currentTransaction(step)?.unsignedTx;
        if (!tx) throw new Error('No transaction to execute');

        // Before the step counts as signing, so declining leaves it as it was.
        if (step.chain !== 'solana') {
          await requireNetwork(config, step.chain, switchChainAsync);
        }

        // The server must know before the wallet does, or a lost answer could not be recovered.
        try {
          await patchStep(stepId, { status: 'signing', acknowledged: true });
        } catch (err) {
          throw err instanceof RefusedError
            ? err
            : new Error(
                'Verdant could not save this step, so your wallet was not asked. Try again.',
              );
        }

        let txHash: string;
        try {
          txHash =
            step.chain === 'solana'
              ? await sendOnSolana(tx, signSolanaTransaction)
              : await sendTransactionAsync({
                  account: address as Hex,
                  to: tx.to as Hex,
                  data: tx.data as Hex,
                  value: tx.value,
                  chainId: EVM_CHAIN_IDS[step.chain],
                });
        } catch (err) {
          console.error('Execution error:', err);
          const unsent = whyNothingWasSent(err, step.chain);
          if (!unsent) {
            // Stays `signing`: the wallet may have sent it, so it must not be offered again.
            throw new Error(
              'Your wallet did not say whether it sent this transaction. Check its activity before you go on.',
            );
          }
          updateStep(stepId, () => ({ status: 'ready' }));
          await patchStep(stepId, { status: 'ready' }, PATCH_TRIES).catch(() => {});
          throw new Error(unsent);
        }

        updateStep(stepId, (s) => recordBroadcast(s, txHash));
        await patchStep(stepId, { status: 'signing', txHash }, PATCH_TRIES).catch((err) =>
          console.error('CRITICAL: Transaction sent but its hash was not saved:', err),
        );
        return settle(stepId, txHash);
      }),
    [
      address,
      config,
      exclusively,
      patchStep,
      sendTransactionAsync,
      settle,
      signSolanaTransaction,
      switchChainAsync,
      updateStep,
    ],
  );

  /** Goes back to waiting for a transaction that was already sent, such as after a reload. */
  const resumeStep = useCallback(
    (stepId: string): Promise<string> =>
      exclusively(stepId, async () => {
        const txHash = currentTransaction(findStep(planRef.current, stepId))?.txHash;
        if (!txHash) throw new Error('No sent transaction to wait for');
        return settle(stepId, txHash);
      }),
    [exclusively, settle],
  );

  /**
   * Settles a step whose wallet answer was lost. With a hash, the server checks it
   * is this step's transaction and the wait goes on. Without one, the server
   * checks nothing was sent, and the step starts again from its simulation.
   */
  const recoverStep = useCallback(
    (stepId: string, txHash?: string): Promise<string> =>
      exclusively(stepId, async () => {
        if (!txHash) {
          await patchStep(stepId, { status: 'pending' });
          return '';
        }
        await patchStep(stepId, { status: 'signing', txHash, verify: true });
        if (currentTransaction(findStep(planRef.current, stepId))?.txHash !== txHash) {
          throw new Error(
            'That transaction took the place of this one, so this step sent nothing. It must pass simulation again.',
          );
        }
        return settle(stepId, txHash);
      }),
    [exclusively, patchStep, settle],
  );

  /** The bridged funds arrived. The step stays as it is until that is saved. */
  const completeBridge = useCallback(
    async (stepId: string): Promise<void> => {
      try {
        await patchStep(stepId, { status: 'confirmed' }, PATCH_TRIES);
      } catch (err) {
        console.error('Could not record the delivery:', err);
        throw new Error('Your funds arrived, but Verdant could not save that. Check again.');
      }
    },
    [patchStep],
  );

  const reset = useCallback(() => commit(null), [commit]);

  const stableSetPlan = useCallback(
    (newPlan: SequencePlan | SerializedSequencePlan | null) => {
      if (!newPlan) {
        commit(null);
      } else if ('createdAt' in newPlan && typeof newPlan.createdAt === 'string') {
        commit(deserializeSequencePlan(newPlan as SerializedSequencePlan));
      } else {
        commit(newPlan as SequencePlan);
      }
    },
    [commit],
  );

  return {
    plan,
    currentStep,
    isSimulating,
    createPlan,
    simulateStep,
    executeStep,
    resumeStep,
    recoverStep,
    completeBridge,
    busyStepId,
    reset,
    setPlan: stableSetPlan,
  };
}
