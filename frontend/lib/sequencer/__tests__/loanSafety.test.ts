import { describe, expect, it } from 'vitest';
import { DEMO_POSITIONS } from '@/lib/demo/positions';
import { readHeldLoan } from '../loanSafety';
import { SAFE_TARGET_HF } from '../templates/deleverageAave';

const market = {
  protocol: 'aave',
  chain: 'ethereum',
  borrowAsset: 'USDC',
  collateralAsset: 'WETH',
} as const;

describe('maxSafeWithdraw', () => {
  const loan = readHeldLoan(DEMO_POSITIONS, market);

  it('frees all the collateral once the loan is cleared', () => {
    expect(loan.maxSafeWithdraw(42_000)).toBe(28.13);
  });

  it.each([5_000, 20_000, 41_996.6])('keeps the loan safe after repaying %d', (repay) => {
    const withdraw = loan.maxSafeWithdraw(repay);
    expect(withdraw).toBeGreaterThan(0);
    expect(withdraw).toBeLessThan(28.13);
    expect(loan.healthFactorAfter(repay, withdraw)).toBeGreaterThanOrEqual(SAFE_TARGET_HF);
  });

  it('frees nothing it cannot judge', () => {
    const unrated = DEMO_POSITIONS.map((p) => ({ ...p, healthFactor: undefined, metadata: {} }));
    const unratedLoan = readHeldLoan(unrated, market);
    expect(unratedLoan.maxSafeWithdraw(5_000)).toBe(0);
    expect(unratedLoan.maxSafeWithdraw(42_000)).toBe(28.13);
  });
});
