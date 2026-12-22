import { describe, expect, it } from 'vitest';
import type { Position } from '@/types/position';
import { estimateDemoTokenPrice } from '../fixtures';
import { mockPositions } from './fixtures';

const held = (asset: string, priceUsd: number): Position => ({
  ...mockPositions[0],
  id: `held-${asset}`,
  asset,
  priceUsd,
});

describe('estimateDemoTokenPrice', () => {
  it("uses the price on the user's own position", () => {
    const positions = [held('ETH', 3379.42), held('WETH', 3376.15)];
    expect(estimateDemoTokenPrice('WETH', positions)).toBe(3376.15);
    expect(estimateDemoTokenPrice('ETH', positions)).toBe(3379.42);
  });

  it('prices ETH and WETH from each other when only one is held', () => {
    expect(estimateDemoTokenPrice('ETH', [held('WETH', 3376.15)])).toBe(3376.15);
    expect(estimateDemoTokenPrice('WETH', [held('ETH', 3379.42)])).toBe(3379.42);
  });

  it('falls back to a sample price when the token is not held or has no price', () => {
    expect(estimateDemoTokenPrice('LINK', [held('WETH', 3376.15)])).toBe(15);
    expect(estimateDemoTokenPrice('WBTC', [held('WBTC', 0)])).toBe(65000);
  });

  it('has no price for a token it knows nothing about', () => {
    expect(estimateDemoTokenPrice('wstETH', [held('WETH', 3376.15)])).toBeNull();
  });
});
