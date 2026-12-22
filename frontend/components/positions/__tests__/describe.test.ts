import { expect, it, describe as suite } from 'vitest';
import type { Position } from '@/types/position';
import {
  actionName,
  canHarvest,
  collateralFor,
  debtAgainst,
  describe,
  kindOf,
  money,
  worth,
} from '../describe';

const position = (over: Partial<Position>): Position => ({
  id: 'p',
  protocol: 'aave',
  chain: 'ethereum',
  asset: 'USDC',
  assetAddress: '0x1',
  amount: 1,
  amountUsd: 1,
  currentApy: 0,
  positionType: 'supply',
  priceUsd: 1,
  claimableRewards: [],
  metadata: {},
  ...over,
});

suite('describing a position', () => {
  it.each([
    [{ positionType: 'supply' }, 'Supplied to Aave V3', 'Sequence', 'supply'],
    [{ positionType: 'stake' }, 'Staked with Aave V3', 'Sequence', 'supply'],
    [{ positionType: 'wallet', protocol: 'wallet' }, 'In your wallet', 'Deposit', 'wallet'],
    [{ positionType: 'borrow' }, 'Borrowed from Aave V3', 'Repay', 'borrow'],
    [
      { positionType: 'borrow', healthFactor: 1.8 },
      'Borrowed from Aave V3',
      'De-leverage',
      'borrow',
    ],
    [{ positionType: 'pendle-pt', protocol: 'pendle' }, 'Fixed rate on Pendle', 'Exit', 'pendle'],
    [{ positionType: 'pendle-yt', protocol: 'pendle' }, 'Yield token on Pendle', 'Exit', 'pendle'],
  ] as const)('%o', (over, words, action, kind) => {
    const p = position(over);
    expect([describe(p), actionName(p), kindOf(p)]).toEqual([words, action, kind]);
  });

  it('prints cents only when there are some, and a debt as a negative', () => {
    expect(money(42000)).toBe('$42,000');
    expect(money(1855.59)).toBe('$1,855.59');
    expect(worth(position({ positionType: 'borrow', amountUsd: 42000 }))).toBe('\u2212$42,000');
  });

  it('harvests from a dollar up, across all the rewards of a position', () => {
    const reward = { token: 'EULER', amount: '1', amountUsd: 0.5 };
    expect(canHarvest(position({ claimableRewards: [reward] }))).toBe(false);
    expect(canHarvest(position({ claimableRewards: [reward, reward] }))).toBe(true);
  });
});

suite('matching a debt to what backs it', () => {
  const debt = position({ id: 'debt', positionType: 'borrow' });
  const small = position({ id: 'small', amountUsd: 10 });
  const large = position({ id: 'large', amountUsd: 90 });
  const elsewhere = position({ id: 'elsewhere', chain: 'base', amountUsd: 900 });
  const all = [debt, small, large, elsewhere];

  it('takes the largest supply in the same market', () => {
    expect(collateralFor(debt, all)).toBe(large);
    expect(collateralFor(debt, [debt, elsewhere])).toBeUndefined();
  });

  it('finds the debt a supply backs, and none for a position elsewhere', () => {
    expect(debtAgainst(small, all)).toBe(debt);
    expect(debtAgainst(elsewhere, all)).toBeUndefined();
    expect(debtAgainst(debt, all)).toBeUndefined();
  });
});
