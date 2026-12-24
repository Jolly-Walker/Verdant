import { expect, it } from 'vitest';
import { readableAmount, toBaseUnits, toTokenBaseUnits } from '../units';

it.each<[string | number, number, bigint]>([
  ['1.5', 6, 1_500_000n],
  ['.5', 6, 500_000n],
  ['5.', 6, 5_000_000n],
  [' 100 ', 6, 100_000_000n],
  ['123456789.123456789012345678', 18, 123456789123456789012345678n],
  ['0.9999999', 6, 999_999n],
  [1e-7, 18, 100_000_000_000n],
  [2.5e21, 0, 2_500_000_000_000_000_000_000n],
])('turns %s with %i decimals into %s', (amount, decimals, expected) => {
  expect(toBaseUnits(amount, decimals)).toBe(expected);
});

it.each([
  [42003.4 - 3.4, 6, 42_000_000_000n],
  [0.1 + 0.2, 18, 300_000_000_000_000_000n],
])('drops the float noise in %s', (amount, decimals, expected) => {
  expect(toBaseUnits(amount, decimals)).toBe(expected);
});

it.each([
  [Number('1.234567890123456789'), 1_234_567_890_123_450_000n],
  [Number('12.34567890123456789'), 12_345_678_901_234_500_000n],
])('cuts %s where a float stops being exact, so it cannot exceed what is held', (amount, expected) => {
  expect(toBaseUnits(amount, 18)).toBe(expected);
});

it.each([
  '',
  '.',
  '-1',
  '1,000',
  'max',
  '0x10',
  Number.NaN,
  Number.POSITIVE_INFINITY,
])('refuses %s', (amount) => {
  expect(() => toBaseUnits(amount, 6)).toThrow('is not a token amount');
});

it('refuses to guess the decimals of a token it does not know', () => {
  expect(toTokenBaseUnits('2', 'USDC')).toBe('2000000');
  expect(() => toTokenBaseUnits('2', 'WAT')).toThrow('how many decimals WAT has');
});

it('reads an amount back in token units, whichever unit it came in', () => {
  expect(readableAmount('100000000', 'USDC', true)).toBe('100');
  expect(readableAmount('100', 'USDC', false)).toBe('100');
  expect(readableAmount('max', 'USDC', true)).toBe('max');
});
