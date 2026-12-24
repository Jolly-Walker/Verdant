'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import {
  buildDemoPlan,
  demoRoute,
  demoSimulation,
  saveDemoPlan,
  updateDemoStep,
} from '@/lib/demo/sequencer';
import { delay, demoTxHash } from '@/lib/demo/simulate';
import { deserializeSequencePlan, getActiveStep, recordMined } from '@/lib/sequencer/engine';
import type {
  SequencePlan,
  SequenceStep,
  SerializedSequencePlan,
  SimulationResult,
  TemplateId,
  TemplateParams,
} from '@/types/sequencer';
import type { BridgeId } from '@/types/shared';

/**
 * Demo version of useSequencer.
 * Identical return signature but backed by sessionStorage and artificial
 * delays — no API calls, no wallet, no blockchain.
 */
export function useDemoSequencer() {
  const [plan, setPlanState] = useState<SequencePlan | null>(null);
  const [isSimulating, setIsSimulating] = useState(false);
  const [busyStepId, setBusyStepId] = useState<string | null>(null);

  // Written only by `commit`, so a step action always reads the latest plan.
  const planRef = useRef<SequencePlan | null>(null);

  const currentStep = useMemo(() => (plan ? getActiveStep(plan) : null), [plan]);

  /** Every plan change goes through here so storage can never lag the screen. */
  const commit = useCallback((next: SequencePlan | null) => {
    planRef.current = next;
    setPlanState(next);
    if (next) saveDemoPlan(next);
  }, []);

  const updateStep = useCallback(
    (stepId: string, update: Partial<SequenceStep>) => {
      if (planRef.current) commit(updateDemoStep(planRef.current, stepId, update));
    },
    [commit],
  );

  const createPlan = useCallback(
    async (templateId: TemplateId, params: TemplateParams) => {
      await delay(600);
      const newPlan = buildDemoPlan(templateId, params);
      commit(newPlan);
      return newPlan;
    },
    [commit],
  );

  const simulateStep = useCallback(
    async (stepId: string, bridgeId?: BridgeId): Promise<SimulationResult> => {
      const step = findStep(planRef.current, stepId);

      setIsSimulating(true);
      updateStep(stepId, { status: 'simulating' });
      await delay(1400); // feel like a real simulation

      const simulation = demoSimulation(step);
      updateStep(stepId, { status: 'ready', simulation, route: demoRoute(step, bridgeId) });
      setIsSimulating(false);
      return simulation;
    },
    [updateStep],
  );

  const executeStep = useCallback(
    async (stepId: string): Promise<string> => {
      if (findStep(planRef.current, stepId).status !== 'ready') throw new Error('Step not ready');

      updateStep(stepId, { status: 'signing' });
      setBusyStepId(stepId);
      await delay(800); // fake wallet confirmation delay

      const txHash = demoTxHash(stepId);
      updateStep(stepId, recordMined(findStep(planRef.current, stepId), txHash));
      setBusyStepId(null);
      return txHash;
    },
    [updateStep],
  );

  const completeBridge = useCallback(
    async (stepId: string): Promise<void> => updateStep(stepId, { status: 'confirmed' }),
    [updateStep],
  );

  const reset = useCallback(() => commit(null), [commit]);

  const setPlan = useCallback(
    (newPlan: SequencePlan | SerializedSequencePlan | null) => {
      if (newPlan && typeof newPlan.createdAt === 'string') {
        commit(deserializeSequencePlan(newPlan as SerializedSequencePlan));
      } else {
        commit(newPlan as SequencePlan | null);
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
    // No demo transaction is ever half sent, so there is nothing to resume or recover.
    resumeStep: nothingSent,
    recoverStep: nothingSent,
    completeBridge,
    busyStepId,
    reset,
    setPlan,
  };
}

async function nothingSent(_stepId: string, _txHash?: string): Promise<string> {
  return '';
}

function findStep(plan: SequencePlan | null, stepId: string): SequenceStep {
  const step = plan?.steps.find((s) => s.id === stepId);
  if (!step) throw new Error('No active plan');
  return step;
}
