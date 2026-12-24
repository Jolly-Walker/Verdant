import { expect } from 'vitest';

import type { SequencePlan, SequenceStep } from '@/types/sequencer';
import type { BridgeQuoteParams, TxBuildParams } from '@/types/shared';
import { validatePlan } from '../../engine';

export function expectStructurallyValidPlan(plan: SequencePlan): void {
  const { valid, errors } = validatePlan(plan);
  expect(errors).toEqual([]);
  expect(valid).toBe(true);

  const ids = plan.steps.map((s) => s.id);
  expect(new Set(ids).size).toBe(ids.length);

  plan.steps.forEach((step, index) => {
    for (const depId of step.dependsOn) {
      const depIndex = plan.steps.findIndex((s) => s.id === depId);
      expect(depIndex).toBeGreaterThanOrEqual(0);
      expect(depIndex).toBeLessThan(index);
    }
  });

  for (const step of plan.steps) {
    expect(step.status).toBe('pending');
  }
}

export function txParams(step: SequenceStep): TxBuildParams {
  if (!('action' in step.buildParams)) {
    throw new Error(`Step ${step.id} does not carry protocol TxBuildParams`);
  }
  return step.buildParams;
}

export function bridgeParams(step: SequenceStep): BridgeQuoteParams {
  if ('action' in step.buildParams) {
    throw new Error(`Step ${step.id} does not carry BridgeQuoteParams`);
  }
  return step.buildParams;
}

export function getStep(plan: SequencePlan, id: string): SequenceStep {
  const found = plan.steps.find((s) => s.id === id);
  if (!found) {
    throw new Error(
      `Step ${id} not found in plan (have: ${plan.steps.map((s) => s.id).join(', ')})`,
    );
  }
  return found;
}
