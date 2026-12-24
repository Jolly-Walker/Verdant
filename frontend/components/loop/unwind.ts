import { parseUnits } from 'viem';
import { SUPPORTED_TOKENS } from '@/constants/tokens';
import { getProtocolDisplayName } from '@/lib/plugins/protocols/metadata';
import { fewestFundedCycles } from '@/lib/sequencer/templates/deleverageAave';
import { getChainDisplayName } from '@/lib/utils/chains';
import type { Position } from '@/types/position';
import type { DeleverageAaveParams } from '@/types/sequencer';

type UnwindParams = Omit<DeleverageAaveParams, 'cycles' | 'walletAddress'>;

export type Unwind =
  | { blockedReason: string; params?: undefined; held?: undefined; fewestCycles?: undefined }
  | { blockedReason?: undefined; params: UnwindParams; held: number; fewestCycles?: number };

export const marketOf = ({ protocol, chain }: Position) =>
  `${getProtocolDisplayName(protocol)}, ${getChainDisplayName(chain)}`;

const isPositive = (n: number | undefined): n is number =>
  n !== undefined && Number.isFinite(n) && n > 0;

const toBaseUnits = (amount: number, decimals: number) =>
  parseUnits(amount.toFixed(decimals), decimals).toString();

/** Matched by address, since anyone can name a token USDC. */
function heldInWallet({ asset, chain }: Position, positions: readonly Position[]): number {
  const address = SUPPORTED_TOKENS[asset]?.addresses[chain]?.toLowerCase();
  const balance = positions.find(
    (p) =>
      p.positionType === 'wallet' && p.chain === chain && p.assetAddress.toLowerCase() === address,
  );
  return balance?.amount ?? 0;
}

export function planUnwind(
  debt: Position,
  collateral: Position | undefined,
  positions: readonly Position[],
): Unwind {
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

  const debtDecimals = SUPPORTED_TOKENS[debt.asset]?.decimals;
  const collateralDecimals = SUPPORTED_TOKENS[collateral.asset]?.decimals;
  if (debtDecimals === undefined || collateralDecimals === undefined) {
    const unknown = debtDecimals === undefined ? debt.asset : collateral.asset;
    return {
      blockedReason: `Verdant has no token metadata for ${unknown} yet, so it cannot size the amounts.`,
    };
  }

  const params: UnwindParams = {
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
  };
  const held = heldInWallet(debt, positions);
  return {
    params,
    held,
    fewestCycles: fewestFundedCycles(params, BigInt(toBaseUnits(held, debtDecimals))),
  };
}

export function equityIn(collateral: Position, debt: Position): { amount: number; usd: number } {
  const price = collateral.amount > 0 ? collateral.amountUsd / collateral.amount : 0;
  const debtInCollateral = price > 0 ? debt.amountUsd / price : 0;
  return {
    amount: Math.max(collateral.amount - debtInCollateral, 0),
    usd: Math.max(collateral.amountUsd - debt.amountUsd, 0),
  };
}
