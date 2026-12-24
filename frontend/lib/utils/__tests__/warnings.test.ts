import { describe, expect, it } from 'vitest';
import type { StepCost } from '@/types/quote';
import { detectWarnings } from '../warnings';

const DAY_MS = 24 * 60 * 60 * 1000;
const step = (fees: Partial<StepCost>): StepCost => ({
  stepLabel: 's',
  chain: 'base',
  gasCostUsd: 0,
  ...fees,
});
const types = (...args: Parameters<typeof detectWarnings>) =>
  detectWarnings(...args).map((w) => w.type);

describe('detectWarnings', () => {
  it('has nothing to say about an empty result', () => {
    expect(detectWarnings({}, 0)).toEqual([]);
    expect(detectWarnings({ breakEvenDays: null, netUpliftDecimal: null }, 1000)).toEqual([]);
  });

  it('adds fees and slippage up over the steps, and allows exactly 0.5%', () => {
    expect(types({ steps: [step({ bridgeFeeUsd: 5, slippageUsd: 5 })] }, 1000)).toEqual([]);
    expect(types({ steps: [step({ bridgeFeeUsd: 3 }), step({ bridgeFeeUsd: 3 })] }, 1000)).toEqual([
      'high_bridge_fee',
    ]);
    expect(types({ steps: [step({ slippageUsd: 5.1 })] }, 1000)).toEqual(['high_slippage']);
    expect(types({ steps: [step({ bridgeFeeUsd: 3, slippageUsd: 3 })] }, 0)).toEqual([]);
  });

  it('warns about a payback over 30 days, but not one that never comes', () => {
    expect(types({ breakEvenDays: 30 }, 1000)).toEqual([]);
    expect(types({ breakEvenDays: 30.1 }, 1000)).toEqual(['long_breakeven']);
    expect(types({ breakEvenDays: Infinity }, 1000)).toEqual([]);
    expect(types({ breakEvenDays: -1 }, 1000)).toEqual([]);
  });

  it('names the days left before a Pendle position matures', () => {
    const now = Date.now();
    expect(detectWarnings({}, 1000, now + 10 * DAY_MS)).toEqual([
      { type: 'pendle_maturity', message: 'This Pendle position matures in 10 days' },
    ]);
    expect(types({}, 1000, now + 31 * DAY_MS)).toEqual([]);
    expect(types({}, 1000, now - DAY_MS)).toEqual([]);
  });

  it('warns about a small amount, a lower rate and a crowded pool', () => {
    expect(detectWarnings({}, 0.5)).toEqual([
      { type: 'below_minimum', message: 'Minimum transaction is $1 to cover fees' },
    ]);
    expect(types({ netUpliftDecimal: -0.01 }, 1000)).toEqual(['negative_uplift']);
    expect(types({ targetUtilisationDecimal: 0.9 }, 1000)).toEqual([]);
    expect(types({ targetUtilisationDecimal: 0.91 }, 1000)).toEqual(['high_utilisation']);
  });
});
