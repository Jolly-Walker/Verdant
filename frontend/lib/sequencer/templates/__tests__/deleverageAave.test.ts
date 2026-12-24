import { describe, expect, it } from 'vitest';

import type { DeleverageAaveParams } from '@/types/sequencer';
import { buildDeleverageAavePlan, fewestFundedCycles } from '../deleverageAave';
import { expectStructurallyValidPlan, getStep, txParams } from './helpers';

const baseParams: DeleverageAaveParams = {
  borrowAsset: 'USDC',
  collateralAsset: 'ETH',
  totalDebt: '3000000000',
  totalCollateral: '2500000000000000000',
  totalDebtUsd: 3000,
  totalCollateralUsd: 7500,
  initialHealthFactor: 2.0,
  amountUsd: 3000,
  cycles: 2,
  protocol: 'aave',
  chain: 'ethereum',
  walletAddress: '0x4444444444444444444444444444444444444444',
};

function repaySteps(plan: ReturnType<typeof buildDeleverageAavePlan>) {
  return plan.steps.filter((s) => s.id.startsWith('repay-'));
}

function withdrawSteps(plan: ReturnType<typeof buildDeleverageAavePlan>) {
  return plan.steps.filter((s) => s.id.startsWith('withdraw-'));
}

function sumAmounts(steps: ReturnType<typeof repaySteps>): bigint {
  return steps.reduce((acc, s) => acc + BigInt(txParams(s).amount), 0n);
}

describe('buildDeleverageAavePlan', () => {
  it('builds a structurally valid plan with correctly parameterized repay/withdraw legs', () => {
    const plan = buildDeleverageAavePlan(baseParams);
    expectStructurallyValidPlan(plan);
    expect(plan.steps).toHaveLength(4);

    for (const step of repaySteps(plan)) {
      const p = txParams(step);
      expect(p.action).toBe('repay');
      expect(p.asset).toBe('USDC');
      expect(p.chain).toBe('ethereum');
      expect(p.protocol).toBe('aave');
      expect(p.userAddress).toBe(baseParams.walletAddress);
      expect(p.extraParams).toMatchObject({ isWei: true });
    }
    for (const step of withdrawSteps(plan)) {
      const p = txParams(step);
      expect(p.action).toBe('withdraw');
      expect(p.asset).toBe('ETH');
      expect(p.chain).toBe('ethereum');
      expect(p.protocol).toBe('aave');
      expect(p.userAddress).toBe(baseParams.walletAddress);
      expect(p.extraParams).toMatchObject({ isWei: true });
    }
  });

  it('labels steps in token units while the amounts stay atomic', () => {
    const plan = buildDeleverageAavePlan(baseParams);
    expect(getStep(plan, 'repay-0').label).toBe('Cycle 1: Repay 1,500 USDC');
    expect(txParams(getStep(plan, 'repay-0')).amount).toBe('1500000000');
  });

  it('unwinds the whole position in a single cycle: repay all debt, withdraw all collateral', () => {
    const plan = buildDeleverageAavePlan({ ...baseParams, cycles: 1 });
    expect(plan.steps).toHaveLength(2);
    expect(txParams(getStep(plan, 'repay-0')).amount).toBe(baseParams.totalDebt);
    expect(txParams(getStep(plan, 'withdraw-0')).amount).toBe(baseParams.totalCollateral);
    expect(getStep(plan, 'repay-0').projectedHealthFactor).toBe(Infinity);
    expect(getStep(plan, 'withdraw-0').projectedHealthFactor).toBe(Infinity);
  });

  it('conserves totals across cycles: repays never exceed debt, withdrawals track collateral', () => {
    const totalDebt = 1000001n;
    const totalCollateral = 2000000000000000000n;
    const cycles = 3;
    const plan = buildDeleverageAavePlan({
      ...baseParams,
      totalDebt: totalDebt.toString(),
      totalCollateral: totalCollateral.toString(),
      totalDebtUsd: 900,
      totalCollateralUsd: 4000,
      amountUsd: 900,
      cycles,
    });
    expectStructurallyValidPlan(plan);
    expect(plan.steps).toHaveLength(cycles * 2);

    expect(sumAmounts(repaySteps(plan))).toBe(totalDebt);
    expect(sumAmounts(withdrawSteps(plan))).toBe(totalCollateral);

    for (const step of withdrawSteps(plan)) {
      expect(BigInt(txParams(step).amount)).toBeGreaterThanOrEqual(0n);
    }
  });

  it('handles totalDebtUsd not divisible by cycles without a spurious abort', () => {
    const plan = buildDeleverageAavePlan({
      ...baseParams,
      totalDebt: '1000000000',
      totalCollateral: '2000000000000000000',
      totalDebtUsd: 1000,
      totalCollateralUsd: 4000,
      amountUsd: 1000,
      cycles: 3,
    });
    expectStructurallyValidPlan(plan);
    expect(plan.steps).toHaveLength(6);
    expect(sumAmounts(repaySteps(plan))).toBe(1000000000n);
    expect(sumAmounts(withdrawSteps(plan))).toBe(2000000000000000000n);
    for (const step of plan.steps) {
      expect(step.projectedHealthFactor as number).toBeGreaterThanOrEqual(1.049);
    }
  });

  it('keeps every projected health factor at or above the 1.05 safety target', () => {
    const plan = buildDeleverageAavePlan({
      ...baseParams,
      totalDebt: '1000000000',
      totalCollateral: '1000000000000000000',
      totalDebtUsd: 1000,
      totalCollateralUsd: 3000,
      initialHealthFactor: 1.5,
      amountUsd: 1000,
      cycles: 4,
    });
    expectStructurallyValidPlan(plan);
    expect(plan.steps).toHaveLength(8);
    for (const step of plan.steps) {
      expect(step.projectedHealthFactor).toBeDefined();
      expect(step.projectedHealthFactor as number).toBeGreaterThanOrEqual(1.049);
    }
  });

  it('accepts a position at the health-factor boundary when fully unwound in one cycle', () => {
    const plan = buildDeleverageAavePlan({
      ...baseParams,
      totalDebt: '1000000000',
      totalCollateral: '1000000000000000000',
      totalDebtUsd: 1000,
      totalCollateralUsd: 1000,
      initialHealthFactor: 1.0,
      amountUsd: 1000,
      cycles: 1,
    });
    expectStructurallyValidPlan(plan);
    expect(txParams(getStep(plan, 'withdraw-0')).amount).toBe('1000000000000000000');
  });

  it('clamps the cycle count when the atomic debt has fewer units than cycles', () => {
    const plan = buildDeleverageAavePlan({
      ...baseParams,
      totalDebt: '1',
      totalCollateral: '400000000',
      totalDebtUsd: 100,
      totalCollateralUsd: 400,
      amountUsd: 100,
      cycles: 2,
    });
    expectStructurallyValidPlan(plan);
    expect(plan.steps).toHaveLength(2);
    expect(txParams(getStep(plan, 'repay-0')).amount).toBe('1');
    expect(txParams(getStep(plan, 'withdraw-0')).amount).toBe('400000000');
  });

  it('throws when USD debt or collateral is zero', () => {
    expect(() => buildDeleverageAavePlan({ ...baseParams, totalDebtUsd: 0 })).toThrow(
      /debt must be greater than zero/i,
    );
    expect(() => buildDeleverageAavePlan({ ...baseParams, totalCollateralUsd: 0 })).toThrow(
      /collateral must be greater than zero/i,
    );
  });

  it('uses one cycle when cycles is omitted or zero', () => {
    const omitted = buildDeleverageAavePlan({ ...baseParams, cycles: undefined });
    expect(omitted.steps).toHaveLength(2);

    const zero = buildDeleverageAavePlan({ ...baseParams, cycles: 0 });
    expect(zero.steps).toHaveLength(2);
  });
});

describe('fewestFundedCycles', () => {
  const sameToken: DeleverageAaveParams = {
    ...baseParams,
    collateralAsset: 'USDC',
    totalDebt: '42000000000',
    totalCollateral: '60000000000',
    totalDebtUsd: 42000,
    totalCollateralUsd: 60000,
    initialHealthFactor: 1.1,
  };
  const usdc = (amount: number) => BigInt(amount) * 1_000_000n;

  function lowestBalance(cycles: number, held: bigint): bigint {
    let balance = held;
    let lowest = held;
    for (const step of buildDeleverageAavePlan({ ...sameToken, cycles }).steps) {
      const amount = BigInt(txParams(step).amount);
      balance += txParams(step).action === 'repay' ? -amount : amount;
      if (balance < lowest) lowest = balance;
    }
    return lowest;
  }

  it.each([
    [42000, 1],
    [41999, 2],
    [21000, 2],
    [10000, 5],
  ])('with %i USDC held, needs %i cycles, and the plan never overdraws', (held, fewest) => {
    expect(fewestFundedCycles(sameToken, usdc(held))).toBe(fewest);
    expect(lowestBalance(fewest, usdc(held))).toBeGreaterThanOrEqual(0n);
    if (fewest > 1) expect(lowestBalance(fewest - 1, usdc(held))).toBeLessThan(0n);
  });

  it('finds none when the wallet cannot make even the smallest first repayment', () => {
    expect(fewestFundedCycles(sameToken, 0n)).toBeUndefined();
    expect(fewestFundedCycles(sameToken, usdc(2000))).toBeUndefined();
  });

  it('never suggests a split that the plan would refuse as unsafe', () => {
    const thin = { ...sameToken, initialHealthFactor: 0.9 };
    expect(() => buildDeleverageAavePlan({ ...thin, cycles: 10 })).toThrow(/limit of 1.05/);
    expect(fewestFundedCycles(thin, usdc(4500))).toBeUndefined();
  });

  it('needs the whole debt up front when the collateral is another token', () => {
    expect(fewestFundedCycles(baseParams, usdc(2999))).toBeUndefined();
    expect(fewestFundedCycles(baseParams, usdc(3000))).toBe(1);
  });
});
