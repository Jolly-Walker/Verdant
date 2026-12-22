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
import { getFocusedStep } from '@/lib/sequencer/engine';
import { fetchWithTimeout } from '@/lib/utils/fetch';
import type { BridgeQuote } from '@/types/shared';

const IS_DEMO = process.env.NEXT_PUBLIC_DEMO_MODE === 'true';

/** A page with no plan to show, and what to do about it. */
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

export default function SequenceExecutionPage({ params }: { params: { planId: string } }) {
  const { address } = useWallet();
  const { plan, currentStep, simulateStep, executeStep, signStep, setPlan } = useSequencer();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  /**
   * Why the last attempt to simulate or sign failed. Only the next attempt you
   * make clears it: a transaction can land and still fail to be recorded, and
   * the plan has moved on to the next step by the time that is known.
   */
  const [problem, setProblem] = useState<StepProblem | null>(null);

  const simulatingStepId = useRef<string | null>(null);

  const {
    result: costResult,
    isLoading: costLoading,
    staleStepIds,
    expiredStepIds,
    refetch: refetchCost,
  } = useSequenceCost({
    plan,
    walletAddress: address || undefined,
  });

  // A reverted simulation comes back as HTTP 200 and the step carries the
  // reason; this only rejects when the request itself fails.
  const runSimulation = useCallback(
    async (stepId: string) => {
      try {
        return await simulateStep(stepId);
      } catch (err: unknown) {
        setProblem({
          stepId,
          message:
            err instanceof Error ? err.message : 'Could not reach the simulator. Please retry.',
        });
        throw err;
      }
    },
    [simulateStep],
  );

  useEffect(() => {
    // Demo plans live in sessionStorage; the real API has no record of them.
    if (IS_DEMO) {
      const demoPlan = loadDemoPlan(params.planId);
      if (demoPlan) {
        setPlan(demoPlan);
      } else {
        setError('This demo plan has expired. Start a new sequence from the dashboard.');
      }
      setLoading(false);
      return;
    }

    if (!address) return;

    fetchWithTimeout(`/api/sequencer/plan/${params.planId}?wallet=${address}`)
      .then((res) => {
        if (!res.ok) throw new Error('Plan not found or unauthorized');
        return res.json();
      })
      .then((data) => {
        setPlan(data.plan);
        setLoading(false);
      })
      .catch((err) => {
        setError(err.message);
        setLoading(false);
      });
  }, [params.planId, address, setPlan]);

  useEffect(() => {
    if (
      plan &&
      currentStep &&
      currentStep.status === 'pending' &&
      simulatingStepId.current !== currentStep.id
    ) {
      simulatingStepId.current = currentStep.id;
      // runSimulation already kept the message; clearing the guard allows a retry.
      runSimulation(currentStep.id).catch(() => {
        simulatingStepId.current = null;
      });
    }

    // Intentionally depends on primitive values only — re-running on every
    // plan/currentStep object identity change would re-trigger simulation on
    // each refetch; the simulatingStepId ref additionally guards against
    // double-simulating the same step.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan?.id, currentStep?.id, currentStep?.status, simulateStep]);

  const focusedStepId = useMemo(() => (plan ? (getFocusedStep(plan)?.id ?? null) : null), [plan]);

  const retrySimulation = (stepId: string) => {
    setProblem(null);
    simulatingStepId.current = stepId;
    runSimulation(stepId).catch(() => {
      simulatingStepId.current = null;
    });
  };

  const sign = async (stepId: string) => {
    setProblem(null);
    try {
      await executeStep(stepId);
    } catch (err: unknown) {
      setProblem({ stepId, message: err instanceof Error ? err.message : 'Action failed' });
    }
  };

  const recordBridge = async (stepId: string, txHash: string, quote: BridgeQuote) => {
    setProblem(null);
    try {
      await signStep(stepId, txHash, quote);
    } catch (err: unknown) {
      setProblem({
        stepId,
        message: err instanceof Error ? err.message : 'Could not record the bridge transaction',
      });
    }
  };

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
      currentStepId={focusedStepId}
      problem={problem}
      onSign={sign}
      onRetrySimulation={retrySimulation}
      onBridged={recordBridge}
      costResult={costResult}
      costLoading={costLoading}
      staleStepIds={staleStepIds}
      expiredStepIds={expiredStepIds}
      onRefetchCost={refetchCost}
    />
  );
}
