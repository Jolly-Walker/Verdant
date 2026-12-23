import { describe, expect, it } from 'vitest';
import { formatGain, formatPayback, gainAfter, payback } from '../payback';

const MOVE = { amountUsd: 180_000, currentApy: 0.042, targetApy: 0.068, costUsd: 3.5 };

describe('payback', () => {
  it('divides the cost by what the move adds each day', () => {
    const { dailyGainUsd, days } = payback(MOVE);
    expect(dailyGainUsd).toBeCloseTo(12.82, 2);
    expect(days).toBeCloseTo(0.273, 3);
  });

  it('never pays back at the same rate or a lower one', () => {
    expect(payback({ ...MOVE, targetApy: 0.042 })).toMatchObject({
      dailyGainUsd: 0,
      days: null,
    });
    const worse = payback({ ...MOVE, targetApy: 0.03 });
    expect(worse.dailyGainUsd).toBeLessThan(0);
    expect(worse.days).toBeNull();
  });
});

describe('formatPayback', () => {
  it.each([
    [0.01, 'under an hour'],
    [0.273, 'about 7 hours'],
    [2, 'about 48 hours'],
    [2.01, 'about 3 days'],
    [60, 'about 60 days'],
    [61, 'about 3 months'],
    [365, 'about 12 months'],
    [731, 'about 3 years'],
  ])('puts %d days in words, rounded up', (days, words) => {
    expect(formatPayback(days)).toBe(words);
  });
});

describe('gainAfter', () => {
  it('takes the cost off once, however long the funds stay', () => {
    const { dailyGainUsd } = payback(MOVE);
    expect(gainAfter(1, dailyGainUsd, 3.5)).toBeCloseTo(386.5);
    expect(gainAfter(3, dailyGainUsd, 3.5)).toBeCloseTo(1166.5);
    expect(gainAfter(12, dailyGainUsd, 3.5)).toBeCloseTo(4676.5);
  });

  it('is a loss while the cost is not yet earned back', () => {
    expect(gainAfter(1, 0.1, 10)).toBeLessThan(0);
  });
});

describe('formatGain', () => {
  it.each([
    [386.5, '+$387'],
    [12.345, '+$12.35'],
    [-3.5, '-$3.50'],
    [0, '$0.00'],
  ])('writes %d with its sign', (usd, words) => {
    expect(formatGain(usd)).toBe(words);
  });
});
