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
import { getActiveStep, recordMined } from '@/lib/sequencer/engine';
import type {
  SequencePlan,
  SequenceStep,
  SimulationResult,
  TemplateId,
  TemplateParams,
} from '@/types/sequencer';
import type { BridgeId } from '@/types/shared';

const PLAN_CREATION_MS = 600;
const SIMULATION_MS = 1400;
const WALLET_CONFIRMATION_MS = 800;

export function useDemoSequencer() {
  const [plan, showPlan] = useState<SequencePlan | null>(null);
  const [busyStepId, setBusyStepId] = useState<string | null>(null);
  const latestPlan = useRef<SequencePlan | null>(null);

  const currentStep = useMemo(() => (plan ? getActiveStep(plan) : null), [plan]);

  const setPlan = useCallback((next: SequencePlan | null) => {
    latestPlan.current = next;
    showPlan(next);
    if (next) saveDemoPlan(next);
  }, []);

  const updateStep = useCallback(
    (stepId: string, update: Partial<SequenceStep>) => {
      if (latestPlan.current) setPlan(updateDemoStep(latestPlan.current, stepId, update));
    },
    [setPlan],
  );

  const createPlan = useCallback(
    async (templateId: TemplateId, params: TemplateParams) => {
      await delay(PLAN_CREATION_MS);
      const newPlan = buildDemoPlan(templateId, params);
      setPlan(newPlan);
      return newPlan;
    },
    [setPlan],
  );

  const simulateStep = useCallback(
    async (stepId: string, bridgeId?: BridgeId): Promise<SimulationResult> => {
      const step = findStep(latestPlan.current, stepId);

      updateStep(stepId, { status: 'simulating' });
      await delay(SIMULATION_MS);

      const simulation = demoSimulation(step);
      updateStep(stepId, { status: 'ready', simulation, route: demoRoute(step, bridgeId) });
      return simulation;
    },
    [updateStep],
  );

  const executeStep = useCallback(
    async (stepId: string): Promise<string> => {
      if (findStep(latestPlan.current, stepId).status !== 'ready')
        throw new Error('Step not ready');

      updateStep(stepId, { status: 'signing' });
      setBusyStepId(stepId);
      await delay(WALLET_CONFIRMATION_MS);

      const txHash = demoTxHash(stepId);
      updateStep(stepId, recordMined(findStep(latestPlan.current, stepId), txHash));
      setBusyStepId(null);
      return txHash;
    },
    [updateStep],
  );

  const completeBridge = useCallback(
    async (stepId: string): Promise<void> => updateStep(stepId, { status: 'confirmed' }),
    [updateStep],
  );

  return {
    plan,
    currentStep,
    createPlan,
    simulateStep,
    executeStep,
    resumeStep: nothingToWaitFor,
    recoverStep: nothingToWaitFor,
    completeBridge,
    busyStepId,
    setPlan,
  };
}

async function nothingToWaitFor(_stepId: string, _txHash?: string): Promise<string> {
  return '';
}

function findStep(plan: SequencePlan | null, stepId: string): SequenceStep {
  const step = plan?.steps.find((s) => s.id === stepId);
  if (!step) throw new Error('No active plan');
  return step;
}
