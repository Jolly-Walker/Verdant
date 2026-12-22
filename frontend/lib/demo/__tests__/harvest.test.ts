import { describe, expect, it } from 'vitest';
import { computePortfolioTotals } from '@/lib/utils/portfolio';
import {
  claimDemoRewards,
  demoAutoCompoundSettings,
  demoHistory,
  demoPositions,
  demoRewards,
  INITIAL_DEMO_HARVEST,
  setDemoAutoCompound,
} from '../harvest';

const sumUsd = (rows: { amountUsd: number }[]) => rows.reduce((s, r) => s + r.amountUsd, 0);

describe('demo harvest', () => {
  it('shows the same claimable total on the dashboard and on /harvest', () => {
    const before = INITIAL_DEMO_HARVEST;
    expect(sumUsd(demoRewards(before))).toBe(87);
    expect(computePortfolioTotals(demoPositions(before)).rewardsUsd).toBe(87);

    const after = claimDemoRewards(before, 'euler', 'base', '0xdemo1');
    expect(demoRewards(after)).toEqual([]);
    expect(computePortfolioTotals(demoPositions(after)).rewardsUsd).toBe(0);
  });

  it('puts the claim at the top of the history', () => {
    const after = claimDemoRewards(INITIAL_DEMO_HARVEST, 'euler', 'base', '0xdemo1');
    expect(demoHistory(after)[0]).toMatchObject({
      protocol: 'euler',
      chain: 'base',
      reward_token: 'EULER',
      reward_amount_usd: 87,
      tx_hash: '0xdemo1',
    });
    expect(demoHistory(after)).toHaveLength(demoHistory(INITIAL_DEMO_HARVEST).length + 1);
  });

  it('pays a reward once', () => {
    const once = claimDemoRewards(INITIAL_DEMO_HARVEST, 'euler', 'base', '0xdemo1');
    expect(claimDemoRewards(once, 'euler', 'base', '0xdemo2')).toEqual(once);
  });

  it('leaves other rewards alone', () => {
    const other = claimDemoRewards(INITIAL_DEMO_HARVEST, 'aave', 'arbitrum', '0xdemo1');
    expect(sumUsd(demoRewards(other))).toBe(87);
  });

  it('remembers one auto-compound switch without moving the others', () => {
    const next = setDemoAutoCompound(
      INITIAL_DEMO_HARVEST,
      { protocol: 'morpho', chain: 'base', asset: 'USDC' },
      true,
    );
    const enabled = demoAutoCompoundSettings(next).filter((s) => s.enabled);
    expect(enabled.map((s) => s.protocol)).toEqual(['morpho']);
  });
});
