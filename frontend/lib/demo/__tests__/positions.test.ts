import { describe, expect, it } from 'vitest';
import { formatPercent } from '@/lib/utils/formatting';
import { computePortfolioTotals } from '@/lib/utils/portfolio';
import { DEMO_POSITIONS } from '../positions';

const byId = (id: string) => {
  const found = DEMO_POSITIONS.find((p) => p.id === id);
  if (!found) throw new Error(`missing demo position ${id}`);
  return found;
};

describe('demo portfolio', () => {
  it('adds up to $433K of assets, $42K of debt and $391K net', () => {
    expect(computePortfolioTotals(DEMO_POSITIONS)).toEqual({
      assetsUsd: 433_000,
      debtUsd: 42_000,
      netUsd: 391_000,
      rewardsUsd: 87,
    });
  });

  it('renders realistic APYs', () => {
    expect(formatPercent(byId('demo-aave-usdc-arb').currentApy ?? 0)).toBe('4.20%');
    expect(formatPercent(byId('demo-aave-usdc-borrow-eth').borrowApy ?? 0)).toBe('5.10%');
    expect(formatPercent(byId('demo-pendle-pt-steth-eth').fixedApy ?? 0)).toBe('8.30%');
  });

  it('keeps metadata APYs in the same unit as the position APY', () => {
    for (const p of DEMO_POSITIONS) {
      const { supplyApy, borrowApy, fixedApy } = p.metadata;
      const metadataApy = supplyApy ?? borrowApy ?? fixedApy;
      if (metadataApy !== undefined) expect(metadataApy).toBe(p.currentApy);
    }
  });

  it('prices every balance at its unit price to within $1', () => {
    for (const p of DEMO_POSITIONS) {
      expect(Math.abs(p.amount * p.priceUsd - p.amountUsd)).toBeLessThan(1);
    }
  });
});
