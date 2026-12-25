import { expect, it } from 'vitest';
import { summarizeHistory } from '../history';

const at = (daysAgo: number, shareValue: number, deposits = 100) => ({
  at: 1_798_000_000 - daysAgo * 86_400,
  shareValue,
  deposits,
});

it('finds the worst fall from an earlier high, even after a recovery', () => {
  const history = summarizeHistory([at(0, 1.3), at(200, 0.9), at(360, 1), at(250, 1.2)]);
  expect(history?.worstFall).toBeCloseTo(0.25);
  expect(history?.shareValueChange).toBeCloseTo(0.3);
});

it('gives no 30-day or 90-day change when nothing was read near that day', () => {
  expect(summarizeHistory([at(0, 1.1), at(10, 1)])).toEqual({
    days: 10,
    shareValueChange: expect.closeTo(0.1),
    shareValueChange30d: null,
    worstFall: 0,
    depositsChange90d: null,
  });
});

it('starts when the vault first held money', () => {
  expect(summarizeHistory([at(300, 1, 0), at(60, 1), at(0, 1.01)])?.days).toBe(60);
  expect(summarizeHistory([at(0, 1)])).toBeNull();
});
