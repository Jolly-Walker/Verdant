import { describe, expect, it } from 'vitest';
import type { SequencePlan, SequenceStep, StepStatus } from '@/types/sequencer';
import { MAX_STOPS, trailStops } from '../trail';

function planOf(...statuses: StepStatus[]): SequencePlan {
  const steps = statuses.map(
    (status, i): SequenceStep => ({
      id: `s${i + 1}`,
      label: `Step ${i + 1}`,
      chain: 'ethereum',
      status,
      dependsOn: i > 0 ? [`s${i}`] : [],
      pluginId: 'aave',
      buildParams: {
        protocol: 'aave',
        chain: 'ethereum',
        asset: 'USDC',
        amount: '1',
        action: 'supply',
        userAddress: '0x0',
      },
    }),
  );
  return {
    id: 'plan',
    walletAddress: '0x0',
    createdAt: new Date(0),
    steps,
    status: 'in-progress',
    totalCostUsd: 0,
    description: 'A plan',
  };
}

const outline = (plan: SequencePlan, current: string | null) =>
  trailStops(plan, current).map((s) => [s.id, s.reached, s.steps.map((t) => t.position)]);

describe('trailStops', () => {
  it('gives every step of a short plan its own stop, in order', () => {
    expect(outline(planOf('confirmed', 'ready', 'pending'), 's2')).toEqual([
      ['s1', 'done', [1]],
      ['s2', 'here', [2]],
      ['s3', 'ahead', [3]],
    ]);
  });

  it('is still here when the current step has failed', () => {
    expect(outline(planOf('failed', 'pending'), 's1')).toEqual([
      ['s1', 'here', [1]],
      ['s2', 'ahead', [2]],
    ]);
  });

  it('is done all the way once every step is confirmed', () => {
    expect(outline(planOf('confirmed', 'confirmed'), null)).toEqual([
      ['s1', 'done', [1]],
      ['s2', 'done', [2]],
    ]);
  });

  it('gathers the steps of a long plan so none is left out and the ground has room', () => {
    const long = planOf(
      'confirmed',
      'confirmed',
      'confirmed',
      'signing',
      'pending',
      'pending',
      'pending',
      'pending',
    );
    const stops = outline(long, 's4');
    expect(stops).toEqual([
      ['s1', 'done', [1, 2, 3]],
      ['s4', 'here', [4]],
      ['s5', 'ahead', [5]],
      ['s6', 'ahead', [6, 7, 8]],
    ]);
    expect(stops.length).toBeLessThanOrEqual(MAX_STOPS);
  });

  it('has no empty stops at the start or the end of a long plan', () => {
    const fresh = Array<StepStatus>(6).fill('pending');
    expect(outline(planOf(...fresh), 's1').map(([, reached]) => reached)).toEqual([
      'here',
      'ahead',
      'ahead',
    ]);
    const finished = Array<StepStatus>(6).fill('confirmed');
    expect(outline(planOf(...finished), null)).toEqual([['s1', 'done', [1, 2, 3, 4, 5, 6]]]);
  });
});
