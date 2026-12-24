import { useWallet as useSolanaWallet } from '@solana/wallet-adapter-react';
import { useCallback, useMemo, useRef, useState } from 'react';
import type { Hex } from 'viem';
import { useConfig, useSendTransaction, useSwitchChain } from 'wagmi';
import { isDemoMode } from '@/lib/demo/wallet';
import { EVM_CHAIN_IDS } from '@/lib/plugins/chains/metadata';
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
import {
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
  SimulationResult,
  TemplateId,
  TemplateParams,
} from '@/types/sequencer';
import type { BridgeId } from '@/types/shared';
import { useDemoSequencer } from './useDemoSequencer';
import { useWallet } from './useWallet';

const PATCH_TRIES = 3;
const RETRY_DELAY_MS = 500;
const SIMULATE_TIMEOUT_MS = 45_000;

class RefusedByServerError extends Error {}

const jsonRequest = (method: string, body: unknown) => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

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

export const useSequencer = isDemoMode() ? useDemoSequencer : useRealSequencer;

function useRealSequencer() {
  const { address } = useWallet();
  const { sendTransactionAsync } = useSendTransaction();
  const { signTransaction: signSolanaTransaction } = useSolanaWallet();
  const { switchChainAsync } = useSwitchChain();
  const config = useConfig();
  const [plan, showPlan] = useState<SequencePlan | null>(null);
  const [busyStepId, setBusyStepId] = useState<string | null>(null);
  const latestPlan = useRef<SequencePlan | null>(null);
  const isWalletBusy = useRef(false);

  const setPlan = useCallback((next: SequencePlan | null) => {
    latestPlan.current = next;
    showPlan(next);
  }, []);

  const updateStep = useCallback(
    (stepId: string, update: (step: SequenceStep) => Partial<SequenceStep>) => {
      const current = latestPlan.current;
      if (!current) return;
      const next = applyStepUpdate(current, stepId, update(findStep(current, stepId)));
      setPlan({ ...next, status: computePlanStatus(next) });
    },
    [setPlan],
  );

  const currentStep = useMemo(() => (plan ? getActiveStep(plan) : null), [plan]);

  const createPlan = useCallback(
    async (templateId: TemplateId, params: TemplateParams) => {
      if (!address) throw new Error('Wallet not connected');

      try {
        const design = 'customPlan' in params ? { customPlan: params.customPlan } : { params };
        const res = await fetchWithTimeout(
          '/api/sequencer/plan',
          jsonRequest('POST', { templateId, walletAddress: address, ...design }),
        );

        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || 'Failed to create plan');
        }

        const { plan: serializedPlan } = await res.json();
        const newPlan = deserializeSequencePlan(serializedPlan);
        setPlan(newPlan);
        return newPlan;
      } catch (err) {
        console.error('Plan creation error:', err);
        throw err instanceof Error
          ? err
          : new Error('Network error — please check your connection and retry');
      }
    },
    [address, setPlan],
  );

  const reloadPlan = useCallback(async (): Promise<void> => {
    const planId = latestPlan.current?.id;
    const res = await fetchWithTimeout(`/api/sequencer/plan/${planId}?wallet=${address}`);
    if (!res.ok) throw new Error('Could not load the plan');
    const { plan: serializedPlan } = await res.json();
    if (latestPlan.current?.id === planId) setPlan(deserializeSequencePlan(serializedPlan));
  }, [address, setPlan]);

  const simulateStep = useCallback(
    async (stepId: string, bridgeId?: BridgeId): Promise<SimulationResult> => {
      const currentPlan = latestPlan.current;
      const step = findStep(currentPlan, stepId);
      assertDependencies(currentPlan, step, 'simulate');

      try {
        updateStep(stepId, () => ({ status: 'simulating' }));

        const res = await fetchWithTimeout('/api/sequencer/simulate', {
          ...jsonRequest('POST', {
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
          throw res.status === 409 ? new RefusedByServerError(message) : new Error(message);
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
        if (err instanceof RefusedByServerError) await reloadPlan().catch(() => {});
        updateStep(stepId, ({ status }) => {
          const hasMovedOnOnServer = status !== 'simulating' && status !== 'pending';
          return hasMovedOnOnServer ? {} : { status: 'failed', simulation: undefined };
        });
        throw err;
      }
    },
    [address, reloadPlan, updateStep],
  );

  const patchStepOnce = useCallback(
    async (
      planId: string | undefined,
      stepId: string,
      body: Record<string, unknown>,
    ): Promise<void> => {
      const res = await fetchWithTimeout(
        `/api/sequencer/plan/${planId}/step/${stepId}`,
        jsonRequest('PATCH', { ...body, walletAddress: address }),
      );
      if (res.ok) {
        const { plan: saved } = await res.json();
        if (latestPlan.current?.id === planId) setPlan(deserializeSequencePlan(saved));
        return;
      }
      const { error } = await res.json().catch(() => ({}));
      if (res.status === 409) await reloadPlan().catch(() => {});
      const isRefusal = res.status >= 400 && res.status < 500;
      throw isRefusal ? new RefusedByServerError(error) : new Error(error);
    },
    [address, reloadPlan, setPlan],
  );

  const patchStep = useCallback(
    async (stepId: string, body: Record<string, unknown>, tries = 1): Promise<void> => {
      const planId = latestPlan.current?.id;
      for (let attempt = 1; ; attempt++) {
        try {
          return await patchStepOnce(planId, stepId, body);
        } catch (err) {
          if (err instanceof RefusedByServerError || attempt >= tries) throw err;
        }
        await pause(RETRY_DELAY_MS * attempt);
      }
    },
    [patchStepOnce],
  );

  const settle = useCallback(
    async (stepId: string, sentHash: string): Promise<string> => {
      const step = findStep(latestPlan.current, stepId);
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

  const unlessWalletBusy = useCallback(
    async (stepId: string, action: () => Promise<string>): Promise<string> => {
      if (isWalletBusy.current) {
        console.warn(`Step ${stepId} is already executing, ignoring second call.`);
        return '';
      }
      isWalletBusy.current = true;
      setBusyStepId(stepId);
      try {
        return await action();
      } finally {
        isWalletBusy.current = false;
        setBusyStepId(null);
      }
    },
    [],
  );

  const executeStep = useCallback(
    (stepId: string): Promise<string> =>
      unlessWalletBusy(stepId, async () => {
        const step = findStep(latestPlan.current, stepId);
        assertDependencies(latestPlan.current, step, 'execute');
        if (step.status !== 'ready') throw new Error('Step is not ready to execute');
        const tx = currentTransaction(step)?.unsignedTx;
        if (!tx) throw new Error('No transaction to execute');

        if (step.chain !== 'solana') {
          await requireNetwork(config, step.chain, switchChainAsync);
        }

        try {
          await patchStep(stepId, { status: 'signing', acknowledged: true });
        } catch (err) {
          throw err instanceof RefusedByServerError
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
      unlessWalletBusy,
      patchStep,
      sendTransactionAsync,
      settle,
      signSolanaTransaction,
      switchChainAsync,
      updateStep,
    ],
  );

  const resumeStep = useCallback(
    (stepId: string): Promise<string> =>
      unlessWalletBusy(stepId, async () => {
        const txHash = currentTransaction(findStep(latestPlan.current, stepId))?.txHash;
        if (!txHash) throw new Error('No sent transaction to wait for');
        return settle(stepId, txHash);
      }),
    [unlessWalletBusy, settle],
  );

  const recoverStep = useCallback(
    (stepId: string, txHash?: string): Promise<string> =>
      unlessWalletBusy(stepId, async () => {
        if (!txHash) {
          await patchStep(stepId, { status: 'pending' });
          return '';
        }
        await patchStep(stepId, { status: 'signing', txHash, verify: true });
        if (currentTransaction(findStep(latestPlan.current, stepId))?.txHash !== txHash) {
          throw new Error(
            'That transaction took the place of this one, so this step sent nothing. It must pass simulation again.',
          );
        }
        return settle(stepId, txHash);
      }),
    [unlessWalletBusy, patchStep, settle],
  );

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

  return {
    plan,
    currentStep,
    createPlan,
    simulateStep,
    executeStep,
    resumeStep,
    recoverStep,
    completeBridge,
    busyStepId,
    setPlan,
  };
}
