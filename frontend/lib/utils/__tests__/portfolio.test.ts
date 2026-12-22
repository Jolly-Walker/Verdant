import { describe, expect, it } from 'vitest';
import type { Position } from '@/types/position';
import { computePortfolioTotals } from '../portfolio';

function position(overrides: Partial<Position>): Position {
  return {
    id: 'p',
    protocol: 'aave',
    chain: 'ethereum',
    asset: 'USDC',
    assetAddress: '0x0',
    amount: 0,
    amountUsd: 0,
    currentApy: 0,
    positionType: 'supply',
    priceUsd: 1,
    claimableRewards: [],
    metadata: {},
    ...overrides,
  };
}

describe('computePortfolioTotals', () => {
  it('subtracts debt instead of counting it as an asset', () => {
    const totals = computePortfolioTotals([
      position({ amountUsd: 100 }),
      position({ amountUsd: 50, positionType: 'wallet' }),
      position({ amountUsd: 30, positionType: 'borrow' }),
    ]);
    expect(totals).toEqual({ assetsUsd: 150, debtUsd: 30, netUsd: 120, rewardsUsd: 0 });
  });

  it('goes negative when debt exceeds assets', () => {
    expect(
      computePortfolioTotals([position({ amountUsd: 30, positionType: 'borrow' })]).netUsd,
    ).toBe(-30);
  });

  it('sums rewards across positions without adding them to assets', () => {
    const totals = computePortfolioTotals([
      position({
        claimableRewards: [
          { token: 'A', amount: '1', amountUsd: 5 },
          { token: 'B', amount: '1', amountUsd: 7 },
        ],
      }),
      position({ claimableRewards: [{ token: 'A', amount: '1', amountUsd: 1 }] }),
    ]);
    expect(totals.rewardsUsd).toBe(13);
    expect(totals.assetsUsd).toBe(0);
  });
});
