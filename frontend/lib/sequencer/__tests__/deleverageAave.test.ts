import { describe, expect, it } from 'vitest';
import { buildDeleverageAavePlan } from '../templates/deleverageAave';

describe('deleverageAave template', () => {
  describe('BigInt precision', () => {
    it('handles amounts greater than Number.MAX_SAFE_INTEGER correctly', () => {
      const largeAmount = '10000000000000000001';
      const plan = buildDeleverageAavePlan({
        borrowAsset: 'USDC',
        collateralAsset: 'ETH',
        totalDebt: largeAmount,
        totalCollateral: largeAmount,
        totalDebtUsd: 10000,
        totalCollateralUsd: 20000,
        initialHealthFactor: 2.0,
        amountUsd: 10000,
        cycles: 1,
        protocol: 'aave',
        chain: 'ethereum',
        walletAddress: '0x123',
      });

      expect(plan.steps[0].buildParams.amount).toBe(largeAmount);
      expect(plan.steps[1].buildParams.amount).toBe(largeAmount);
    });
  });
});
