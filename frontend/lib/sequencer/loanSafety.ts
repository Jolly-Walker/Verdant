import type { Position } from '@/types/position';
import type { ChainId, ProtocolId } from '@/types/shared';
import { SAFE_TARGET_HF } from './templates/deleverageAave';

/** Debt this small is rounding, not a loan. */
const DUST_USD = 0.01;

export interface HeldLoan {
  debt?: Position;
  collateral?: Position;
  /** Undefined when a loan in this market reports none, so a part-repay cannot be judged. */
  healthFactor?: number;
  /** Health factor once `repay` and `withdraw` (token units) are done; Infinity with no debt left. */
  healthFactorAfter(repay: number, withdraw: number): number | undefined;
  /** Most collateral (token units) that can leave after `repay` without breaching the safety floor. */
  maxSafeWithdraw(repay: number): number;
  /** Health factor of the `repay`/`withdraw` slice alone, which is what the unwind template sizes from. */
  sliceHealthFactor(repay: number, withdraw: number): number | undefined;
}

/**
 * The loan the user holds, and how far repaying and withdrawing moves it towards
 * liquidation.
 *
 * Positions carry the account's health factor but not each token's liquidation
 * threshold. `healthFactor * debt` is the collateral after thresholds, so all of
 * it belonging to one token is that token's highest possible threshold. That is
 * exact for one collateral and errs on the safe side for several.
 */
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
  const securedUsd = borrows.reduce(
    (sum, p) => sum + (readHealthFactor(p) ?? NaN) * p.amountUsd,
    0,
  );
  const hasRiskData = debtUsd > 0 && Number.isFinite(securedUsd) && securedUsd > 0;
  const threshold = collateral ? Math.min(1, securedUsd / collateral.amountUsd) : 0;
  const usd = (p: Position | undefined, amount: number) =>
    p && p.amount > 0 ? (p.amountUsd / p.amount) * amount : 0;

  return {
    debt,
    collateral,
    healthFactor: hasRiskData ? securedUsd / debtUsd : undefined,
    healthFactorAfter(repay, withdraw) {
      const debtLeft = debtUsd - usd(debt, repay);
      if (debtLeft <= DUST_USD) return Infinity;
      if (!hasRiskData) return undefined;
      return (securedUsd - usd(collateral, withdraw) * threshold) / debtLeft;
    },
    maxSafeWithdraw(repay) {
      if (!collateral) return 0;
      const debtLeft = debtUsd - usd(debt, repay);
      if (debtLeft <= DUST_USD) return collateral.amount;
      if (!hasRiskData) return 0;
      const spareUsd = (securedUsd - SAFE_TARGET_HF * debtLeft) / threshold;
      const spare = Math.min(1, Math.max(0, spareUsd / collateral.amountUsd)) * collateral.amount;
      // Rounded down, so the amount shown never lands a hair under the floor.
      return Math.floor(spare * 1e6) / 1e6;
    },
    sliceHealthFactor(repay, withdraw) {
      if (!hasRiskData || !(repay > 0)) return undefined;
      return (usd(collateral, withdraw) * threshold) / usd(debt, repay);
    },
  };
}

function readHealthFactor(position: Position): number | undefined {
  const value = position.healthFactor ?? position.metadata?.healthFactor;
  return typeof value === 'number' && value > 0 ? value : undefined;
}

/** Whether the unwind template can split a slice into `cycles` and stay above its safety floor. */
export function canSplitUnwind(sliceHealthFactor: number, cycles: number): boolean {
  if (cycles <= 1) return true;
  return (sliceHealthFactor * cycles) / (cycles - 1) >= SAFE_TARGET_HF;
}
