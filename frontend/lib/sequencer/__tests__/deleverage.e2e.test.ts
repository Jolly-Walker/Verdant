import { describe, expect, it } from 'vitest';
import { buildDeleverageAavePlan } from '../templates/deleverageAave';

describe('De-leverage E2E & Template Integration Tests', () => {
  it('verifies generated plan steps have string-formatted integer amounts (Wei strings)', () => {
    const plan = buildDeleverageAavePlan({
      borrowAsset: 'USDC',
      collateralAsset: 'ETH',
      totalDebt: '3000000000',
      totalCollateral: '2500000000000000000',
      totalDebtUsd: 3000,
      totalCollateralUsd: 7500,
      initialHealthFactor: 2.0,
      amountUsd: 3000,
      cycles: 3,
      protocol: 'aave',
      chain: 'ethereum',
      walletAddress: '0x123',
    });

    expect(plan.steps.length).toBe(6);

    plan.steps.forEach((step) => {
      const amountStr = step.buildParams.amount;
      expect(amountStr).toMatch(/^\d+$/);
      expect(Number.isInteger(Number(amountStr))).toBe(true);
    });
  });

  it('rejects plan creation if projected health factor drops below 1.05', () => {
    expect(() => {
      buildDeleverageAavePlan({
        borrowAsset: 'USDC',
        collateralAsset: 'ETH',
        totalDebt: '3000000000',
        totalCollateral: '2500000000000000000',
        totalDebtUsd: 3000,
        totalCollateralUsd: 3100,
        initialHealthFactor: 1.01,
        amountUsd: 3000,
        cycles: 30,
        protocol: 'aave',
        chain: 'ethereum',
        walletAddress: '0x123',
      });
    }).toThrow(/limit of 1.05/);
  });

  it('defaults to one cycle when input cycles is omitted', () => {
    const plan = buildDeleverageAavePlan({
      borrowAsset: 'USDC',
      collateralAsset: 'ETH',
      totalDebt: '3000000000',
      totalCollateral: '2500000000000000000',
      totalDebtUsd: 3000,
      totalCollateralUsd: 7500,
      initialHealthFactor: 2.0,
      amountUsd: 3000,
      protocol: 'aave',
      chain: 'ethereum',
      walletAddress: '0x123',
    });

    expect(plan.steps.length).toBe(2);
  });
});
