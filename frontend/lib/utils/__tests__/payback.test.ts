import { describe, expect, it } from 'vitest';
import { breakEvenDays, dailyGain, formatGain, formatPayback, gainAfter } from '../payback';

describe('breakEvenDays', () => {
  it('divides the cost by what the move adds each day', () => {
    const daily = dailyGain(180_000, 0.042, 0.068);
    expect(daily).toBeCloseTo(12.82, 2);
    expect(breakEvenDays(daily, 3.5)).toBeCloseTo(0.273, 3);
  });

  it('never comes at the same rate or a lower one', () => {
    expect(breakEvenDays(dailyGain(1000, 0.04, 0.04), 1)).toBeNull();
    expect(breakEvenDays(dailyGain(1000, 0.04, 0.03), 1)).toBeNull();
  });
});

describe('formatPayback', () => {
  it.each([
    [0.01, 'under an hour'],
    [0.273, 'about 7 hours'],
    [2, 'about 48 hours'],
    [2.01, 'about 3 days'],
    [61, 'about 61 days'],
    [91, 'about 3 months'],
    [365, 'about 12 months'],
    [760, 'about 25 months'],
    [1096, 'about 4 years'],
  ])('puts %d days in words, rounded up', (days, words) => {
    expect(formatPayback(days)).toBe(words);
  });
});

describe('gainAfter', () => {
  it('takes the cost off once, however long the funds stay', () => {
    const dailyGainUsd = dailyGain(180_000, 0.042, 0.068);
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
