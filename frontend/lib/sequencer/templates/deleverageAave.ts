import { getProtocolDisplayName } from '@/lib/plugins/protocols/metadata';
import { formatAtomicToken } from '@/lib/utils/formatting';
import type { DeleverageAaveParams, SequencePlan, SequenceStep } from '@/types/sequencer';
import { draftPlan, protocolStep } from './steps';

export const SAFE_TARGET_HF = 1.05;
const FLOAT_TOLERANCE = 0.001;
const FRACTION_SCALE = 1_000_000;

export function computeOptimalCycles(
  totalDebtUsd: number,
  totalCollateralUsd: number,
  lt: number,
  targetHF: number = SAFE_TARGET_HF,
  maxCycles: number = 20,
): number {
  for (let i = 1; i <= maxCycles; i++) {
    const repayPerCycle = totalDebtUsd / i;
    let debt = totalDebtUsd;
    let collateral = totalCollateralUsd;
    let feasible = true;

    for (let c = 0; c < i; c++) {
      debt = Math.max(0, debt - repayPerCycle);
      const maxWithdraw =
        debt === 0 ? collateral : Math.max(0, collateral - (debt * targetHF) / lt);
      collateral = Math.max(0, collateral - maxWithdraw);
      if (debt > 0 && (collateral * lt) / debt < targetHF - 0.0001) {
        feasible = false;
        break;
      }
    }

    if (feasible) return i;
  }
  return maxCycles;
}

export function buildDeleverageAavePlan(params: DeleverageAaveParams): SequencePlan {
  const { totalDebtUsd, totalCollateralUsd, borrowAsset, collateralAsset } = params;
  if (totalDebtUsd === 0) throw new Error('Total debt must be greater than zero for de-leveraging');
  if (totalCollateralUsd === 0) {
    throw new Error('Total collateral must be greater than zero for de-leveraging');
  }

  const loan = {
    protocol: params.protocol,
    chain: params.chain,
    walletAddress: params.walletAddress,
  };
  const liquidationThreshold = (params.initialHealthFactor * totalDebtUsd) / totalCollateralUsd;
  const totalDebt = BigInt(params.totalDebt);
  const totalCollateral = BigInt(params.totalCollateral);
  const cycles = cyclesThatEachRepay(totalDebt, params.cycles || 1);
  const evenRepay = totalDebt / BigInt(cycles);

  const steps: SequenceStep[] = [];
  let collateralUsd = totalCollateralUsd;
  let withdrawn = 0n;

  for (let i = 0; i < cycles; i++) {
    const cyclesLeft = cycles - 1 - i;
    const isLastCycle = cyclesLeft === 0;
    const debtLeftUsd = (totalDebtUsd * cyclesLeft) / cycles;
    const healthFactorWith = (securedByUsd: number) =>
      isLastCycle ? Infinity : (securedByUsd * liquidationThreshold) / debtLeftUsd;

    const repay = isLastCycle ? totalDebt - evenRepay * BigInt(i) : evenRepay;
    steps.push(
      protocolStep({
        ...loan,
        id: `repay-${i}`,
        label: `Cycle ${i + 1}: Repay ${formatAtomicToken(repay.toString(), borrowAsset)} ${borrowAsset}`,
        after: i === 0 ? undefined : `withdraw-${i - 1}`,
        action: 'repay',
        asset: borrowAsset,
        baseUnits: repay.toString(),
        projectedHealthFactor: healthFactorWith(collateralUsd),
      }),
    );

    const lockedUsd = isLastCycle ? 0 : (debtLeftUsd * SAFE_TARGET_HF) / liquidationThreshold;
    const withdrawUsd = Math.max(0, collateralUsd - lockedUsd);
    const withdraw = isLastCycle
      ? totalCollateral - withdrawn
      : fractionOf(totalCollateral, withdrawUsd / totalCollateralUsd);
    collateralUsd -= withdrawUsd;
    withdrawn += withdraw;

    const healthFactor = healthFactorWith(collateralUsd);
    if (healthFactor < SAFE_TARGET_HF - FLOAT_TOLERANCE) {
      throw new Error(
        `Cycle ${i + 1} withdrawal would drop Health Factor to ${healthFactor.toFixed(2)}, which is below the safe limit of ${SAFE_TARGET_HF}. Aborting plan creation.`,
      );
    }
    steps.push(
      protocolStep({
        ...loan,
        id: `withdraw-${i}`,
        label: `Cycle ${i + 1}: Withdraw ${formatAtomicToken(withdraw.toString(), collateralAsset)} ${collateralAsset}`,
        after: `repay-${i}`,
        action: 'withdraw',
        asset: collateralAsset,
        baseUnits: withdraw.toString(),
        projectedHealthFactor: healthFactor,
      }),
    );
  }

  return draftPlan({
    walletAddress: params.walletAddress,
    positionSizeUsd: totalDebtUsd,
    description: `De-leverage ${collateralAsset}/${borrowAsset} loop on ${getProtocolDisplayName(params.protocol)}`,
    steps,
  });
}

function cyclesThatEachRepay(totalDebt: bigint, requested: number): number {
  const cycles = Math.max(1, requested);
  return BigInt(cycles) > totalDebt ? Math.max(1, Number(totalDebt)) : cycles;
}

const fractionOf = (amount: bigint, fraction: number) =>
  (amount * BigInt(Math.round(fraction * FRACTION_SCALE))) / BigInt(FRACTION_SCALE);
