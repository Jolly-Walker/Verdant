import type { Position } from '@/types/position';
import type { ChainId, ProtocolId } from '@/types/shared';
import { SAFE_TARGET_HF } from './templates/deleverageAave';

const ROUNDING_DUST_USD = 0.01;

export interface HeldLoan {
  debt?: Position;
  collateral?: Position;
  healthFactor?: number;
  healthFactorAfter(repayTokens: number, withdrawTokens: number): number | undefined;
  maxSafeWithdraw(repayTokens: number): number;
  sliceHealthFactor(repayTokens: number, withdrawTokens: number): number | undefined;
}

export function readHeldLoan(
  positions: Position[],
  market: { protocol: ProtocolId; chain: ChainId; borrowAsset: string; collateralAsset: string },
): HeldLoan {
  const inMarket = positions.filter(
    (p) => p.protocol === market.protocol && p.chain === market.chain,
  );
  const borrows = inMarket.filter((p) => p.positionType === 'borrow');
  const debt = borrows.find((p) => p.asset === market.borrowAsset);
  const collateral = inMarket.find(
    (p) => p.positionType === 'supply' && p.asset === market.collateralAsset,
  );

  const debtUsd = borrows.reduce((sum, p) => sum + p.amountUsd, 0);
  const collateralAfterThresholdsUsd = borrows.reduce(
    (sum, p) => sum + (readHealthFactor(p) ?? NaN) * p.amountUsd,
    0,
  );
  const hasRiskData =
    debtUsd > 0 &&
    Number.isFinite(collateralAfterThresholdsUsd) &&
    collateralAfterThresholdsUsd > 0;
  const highestPossibleThreshold = collateral
    ? Math.min(1, collateralAfterThresholdsUsd / collateral.amountUsd)
    : 0;
  const usd = (p: Position | undefined, amount: number) =>
    p && p.amount > 0 ? (p.amountUsd / p.amount) * amount : 0;

  return {
    debt,
    collateral,
    healthFactor: hasRiskData ? collateralAfterThresholdsUsd / debtUsd : undefined,
    healthFactorAfter(repay, withdraw) {
      const debtLeft = debtUsd - usd(debt, repay);
      if (debtLeft <= ROUNDING_DUST_USD) return Infinity;
      if (!hasRiskData) return undefined;
      return (
        (collateralAfterThresholdsUsd - usd(collateral, withdraw) * highestPossibleThreshold) /
        debtLeft
      );
    },
    maxSafeWithdraw(repay) {
      if (!collateral) return 0;
      const debtLeft = debtUsd - usd(debt, repay);
      if (debtLeft <= ROUNDING_DUST_USD) return collateral.amount;
      if (!hasRiskData) return 0;
      const spareUsd =
        (collateralAfterThresholdsUsd - SAFE_TARGET_HF * debtLeft) / highestPossibleThreshold;
      const spare = Math.min(1, Math.max(0, spareUsd / collateral.amountUsd)) * collateral.amount;
      return roundDown(spare);
    },
    sliceHealthFactor(repay, withdraw) {
      if (!hasRiskData || !(repay > 0)) return undefined;
      return (usd(collateral, withdraw) * highestPossibleThreshold) / usd(debt, repay);
    },
  };
}

const roundDown = (amount: number) => Math.floor(amount * 1e6) / 1e6;

function readHealthFactor(position: Position): number | undefined {
  const value = position.healthFactor ?? position.metadata?.healthFactor;
  return typeof value === 'number' && value > 0 ? value : undefined;
}

export function canSplitUnwind(sliceHealthFactor: number, cycles: number): boolean {
  if (cycles <= 1) return true;
  return (sliceHealthFactor * cycles) / (cycles - 1) >= SAFE_TARGET_HF;
}
