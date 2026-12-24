import { parseUnits } from 'viem';
import { SUPPORTED_TOKENS } from '@/constants/tokens';
import { getProtocolDisplayName } from '@/lib/plugins/protocols/metadata';
import { computeOptimalCycles, SAFE_TARGET_HF } from '@/lib/sequencer/templates/deleverageAave';
import { getChainDisplayName } from '@/lib/utils/chains';
import type { Position } from '@/types/position';
import type { DeleverageAaveParams } from '@/types/sequencer';

type UnwindParams = Omit<DeleverageAaveParams, 'cycles' | 'walletAddress'>;

export type Unwind =
  | { blockedReason: string; params?: undefined; fewestCycles?: number }
  | { blockedReason?: undefined; params: UnwindParams; fewestCycles: number };

export const marketOf = ({ protocol, chain }: Position) =>
  `${getProtocolDisplayName(protocol)}, ${getChainDisplayName(chain)}`;

const isPositive = (n: number | undefined): n is number =>
  n !== undefined && Number.isFinite(n) && n > 0;

const toBaseUnits = (amount: number, decimals: number) =>
  parseUnits(amount.toFixed(decimals), decimals).toString();

export function planUnwind(debt: Position, collateral: Position | undefined): Unwind {
  if (!collateral) {
    return {
      blockedReason: `No supply was found on ${marketOf(debt)} to unwind this debt against.`,
    };
  }

  const { healthFactor } = debt;
  if (!isPositive(healthFactor) || !(debt.amountUsd > 0) || !(collateral.amountUsd > 0)) {
    return {
      blockedReason:
        'Verdant could not read the health factor and value it needs to size safe repay and withdraw cycles.',
    };
  }

  const liquidationThreshold = (healthFactor * debt.amountUsd) / collateral.amountUsd;
  const fewestCycles = computeOptimalCycles(
    debt.amountUsd,
    collateral.amountUsd,
    liquidationThreshold,
    SAFE_TARGET_HF,
  );

  const debtDecimals = SUPPORTED_TOKENS[debt.asset]?.decimals;
  const collateralDecimals = SUPPORTED_TOKENS[collateral.asset]?.decimals;
  if (debtDecimals === undefined || collateralDecimals === undefined) {
    const unknown = debtDecimals === undefined ? debt.asset : collateral.asset;
    return {
      blockedReason: `Verdant has no token metadata for ${unknown} yet, so it cannot size the amounts.`,
      fewestCycles,
    };
  }

  return {
    fewestCycles,
    params: {
      borrowAsset: debt.asset,
      collateralAsset: collateral.asset,
      totalDebt: toBaseUnits(debt.amount, debtDecimals),
      totalCollateral: toBaseUnits(collateral.amount, collateralDecimals),
      totalDebtUsd: debt.amountUsd,
      totalCollateralUsd: collateral.amountUsd,
      initialHealthFactor: healthFactor,
      protocol: debt.protocol,
      chain: debt.chain,
      amountUsd: debt.amountUsd,
    },
  };
}

/** What is left of the collateral once it has paid the debt off, at the collateral's own price. */
export function equityIn(collateral: Position, debt: Position): { amount: number; usd: number } {
  const price = collateral.amount > 0 ? collateral.amountUsd / collateral.amount : 0;
  const debtInCollateral = price > 0 ? debt.amountUsd / price : 0;
  return {
    amount: Math.max(collateral.amount - debtInCollateral, 0),
    usd: Math.max(collateral.amountUsd - debt.amountUsd, 0),
  };
}
