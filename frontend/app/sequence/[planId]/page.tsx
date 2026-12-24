'use client';

import Link from 'next/link';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Page } from '@/components/layout/Page';
import type { StepProblem } from '@/components/sequence/CurrentStep';
import { SequencePlanView } from '@/components/sequence/SequencePlanView';
import { Spinner } from '@/components/ui/Spinner';
import { useSequenceCost } from '@/hooks/useSequenceCost';
import { useSequencer } from '@/hooks/useSequencer';
import { useWallet } from '@/hooks/useWallet';
import { loadDemoPlan } from '@/lib/demo/sequencer';
import { isDemoMode } from '@/lib/demo/wallet';
import {
  currentTransaction,
  deserializeSequencePlan,
  getFocusedStep,
  isBridgeStep,
} from '@/lib/sequencer/engine';
import { fetchWithTimeout } from '@/lib/utils/fetch';
import type { SequencePlan } from '@/types/sequencer';

function PageNotice({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <Page wide edges={{ bottom: 150, 'bottom right': 420 }}>
      <h1 className="mt-14 font-display text-4xl font-black sm:text-5xl">{title}</h1>
      <div className="mt-4 max-w-[30em] text-lg leading-relaxed text-lichen-soft">{children}</div>
    </Page>
  );
}

function BackToPositions() {
  return (
    <Link href="/dashboard" className="btn btn-primary mt-7">
      Back to positions
    </Link>
  );
}

async function restoreDemoPlan(planId: string): Promise<SequencePlan> {
  const plan = loadDemoPlan(planId);
  if (!plan)
    throw new Error('This demo plan has expired. Start a new sequence from the dashboard.');
  return plan;
}

async function fetchPlan(planId: string, address: string): Promise<SequencePlan> {
  const res = await fetchWithTimeout(`/api/sequencer/plan/${planId}?wallet=${address}`);
  if (!res.ok) throw new Error('Plan not found or unauthorized');
  const { plan } = await res.json();
  return deserializeSequencePlan(plan);
}

const loadPlan = isDemoMode() ? restoreDemoPlan : fetchPlan;

export default function SequenceExecutionPage({ params }: { params: { planId: string } }) {
  const { address } = useWallet();
  const {
    plan,
    currentStep,
    simulateStep,
    executeStep,
    resumeStep,
    recoverStep,
    completeBridge,
    busyStepId,
    setPlan,
  } = useSequencer();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [problem, setProblem] = useState<StepProblem | null>(null);
  const resumedHash = useRef<string | null>(null);

  const {
    result: costResult,
    isLoading: costLoading,
    error: costError,
    staleStepIds,
    expiredStepIds,
    refetch: refetchCost,
  } = useSequenceCost({
    plan,
    walletAddress: address || undefined,
  });

  useEffect(() => {
    if (!address) return;

    setError('');
    loadPlan(params.planId, address)
      .then(setPlan)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [params.planId, address, setPlan]);

  const keepProblem = useCallback(async (stepId: string, action: () => Promise<unknown>) => {
    try {
      await action();
    } catch (err: unknown) {
      setProblem({ stepId, message: err instanceof Error ? err.message : 'Action failed' });
    }
  }, []);

  const attempt = useCallback(
    (stepId: string, action: () => Promise<unknown>) => {
      setProblem(null);
      return keepProblem(stepId, action);
    },
    [keepProblem],
  );

  const stepToSimulate = currentStep && !isBridgeStep(currentStep) ? currentStep.id : null;
  useEffect(() => {
    if (stepToSimulate) keepProblem(stepToSimulate, () => simulateStep(stepToSimulate));
  }, [stepToSimulate, simulateStep, keepProblem]);

  const focusedStep = useMemo(() => (plan ? getFocusedStep(plan) : null), [plan]);

  const sentStepId = focusedStep?.status === 'signing' ? focusedStep.id : null;
  const sentHash = focusedStep ? currentTransaction(focusedStep)?.txHash : undefined;
  useEffect(() => {
    if (!sentStepId || !sentHash || busyStepId || resumedHash.current === sentHash) return;
    resumedHash.current = sentHash;
    attempt(sentStepId, () => resumeStep(sentStepId));
  }, [sentStepId, sentHash, busyStepId, attempt, resumeStep]);

  if (!address)
    return (
      <PageNotice title="Connect your wallet">
        Connect the wallet that owns this sequence to review and execute its steps.
      </PageNotice>
    );

  if (loading)
    return (
      <PageNotice title="Loading plan">
        <Spinner />
      </PageNotice>
    );

  if (error)
    return (
      <PageNotice title="Sequence unavailable">
        <p>{error}</p>
        <BackToPositions />
      </PageNotice>
    );

  if (!plan)
    return (
      <PageNotice title="Plan not found">
        <p>This sequence no longer exists, or it belongs to another wallet.</p>
        <BackToPositions />
      </PageNotice>
    );

  return (
    <SequencePlanView
      plan={plan}
      currentStepId={focusedStep?.id ?? null}
      problem={problem}
      busyStepId={busyStepId}
      onSign={(stepId) => attempt(stepId, () => executeStep(stepId))}
      onSimulate={(stepId, bridgeId) => attempt(stepId, () => simulateStep(stepId, bridgeId))}
      onResume={(stepId) => attempt(stepId, () => resumeStep(stepId))}
      onRecover={(stepId, txHash) => attempt(stepId, () => recoverStep(stepId, txHash))}
      onBridgeArrived={completeBridge}
      costResult={costResult}
      costLoading={costLoading}
      costError={costError}
      staleStepIds={staleStepIds}
      expiredStepIds={expiredStepIds}
      onRefetchCost={refetchCost}
    />
  );
}
