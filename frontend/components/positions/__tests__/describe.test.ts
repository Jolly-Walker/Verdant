import { expect, it, describe as suite } from 'vitest';
import type { Position } from '@/types/position';
import {
  actionName,
  backingOf,
  canHarvest,
  collateralFor,
  debtsBackedBy,
  describe,
  kindOf,
  money,
  riskiestDebt,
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
    [
      { protocol: 'erc4626', metadata: { vaultName: 'Fluid USDC' } },
      'Supplied to Fluid USDC',
      'Sequence',
      'supply',
    ],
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

  it('says a supply backs every debt in its market, once it is known to be collateral', () => {
    const weth = position({ id: 'weth', metadata: { isCollateral: true } });
    const link = position({ id: 'link', metadata: { isCollateral: false } });
    const second = position({ id: 'second', positionType: 'borrow' });
    const held = [debt, second, weth, link, small, elsewhere];
    expect(debtsBackedBy(weth, held)).toEqual([debt, second]);
    expect(debtsBackedBy(link, held)).toEqual([]);
    expect(debtsBackedBy(small, held)).toEqual([]);
    expect(backingOf(debt, held)).toEqual([weth]);
    expect(backingOf(weth, held)).toEqual([]);
  });

  it('puts the debt nearest liquidation first', () => {
    const safe = position({ positionType: 'borrow', healthFactor: 2.6, amountUsd: 900 });
    const close = position({ positionType: 'borrow', healthFactor: 1.05 });
    expect(riskiestDebt([large, debt, safe, close])).toBe(close);
    expect(riskiestDebt([large])).toBeUndefined();
  });
});
