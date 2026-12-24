import type { SequencePlan, SequenceStep } from '@/types/sequencer';

export interface TrailStep {
  step: SequenceStep;
  position: number;
}

export interface Stop {
  id: string;
  reached: 'done' | 'here' | 'ahead';
  steps: TrailStep[];
}

export const MAX_STOPS = 5;

export function trailStops(plan: SequencePlan, currentStepId: string | null): Stop[] {
  const reachedBy = (step: SequenceStep): Stop['reached'] => {
    if (step.id === currentStepId) return 'here';
    return step.status === 'confirmed' ? 'done' : 'ahead';
  };
  const steps = plan.steps.map((step, i) => ({ step, position: i + 1 }));
  if (steps.length <= MAX_STOPS) {
    return steps.map((s) => ({ id: s.step.id, reached: reachedBy(s.step), steps: [s] }));
  }

  const those = (reached: Stop['reached']) => steps.filter((s) => reachedBy(s.step) === reached);
  const [next, ...later] = those('ahead');
  const stops: [Stop['reached'], TrailStep[]][] = [
    ['done', those('done')],
    ['here', those('here')],
    ['ahead', next ? [next] : []],
    ['ahead', later],
  ];
  return stops
    .filter(([, held]) => held.length > 0)
    .map(([reached, held]) => ({ id: held[0].step.id, reached, steps: held }));
}
