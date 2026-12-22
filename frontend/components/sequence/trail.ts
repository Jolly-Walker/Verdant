import type { SequencePlan, SequenceStep } from '@/types/sequencer';

export interface TrailStep {
  step: SequenceStep;
  /** Its place in the plan, from 1. */
  position: number;
}

/** One opening in the moss along the trail, holding one step or several. */
export interface Stop {
  /** The id of its first step, so a stop keeps its place as steps are confirmed. */
  id: string;
  reached: 'done' | 'here' | 'ahead';
  steps: TrailStep[];
}

/** Openings the ground can keep clear beside the header and the current step. */
export const MAX_STOPS = 5;

/**
 * The plan as stops along the trail. A short plan has one per step. A long one,
 * such as an unwind over many cycles, gathers what is done into one stop and
 * what comes after the next step into another.
 */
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
