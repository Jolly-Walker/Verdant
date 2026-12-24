import { getProtocolDisplayName } from '@/lib/plugins/protocols/metadata';
import { formatAtomicToken } from '@/lib/utils/formatting';
import type { DeleverageAaveParams, SequencePlan, SequenceStep } from '@/types/sequencer';
import { draftPlan, protocolStep } from './steps';

export const SAFE_TARGET_HF = 1.05;
const FLOAT_TOLERANCE = 0.001;
const FRACTION_SCALE = 1_000_000;
const MOST_CYCLES_TRIED = 20;

type Loan = Omit<DeleverageAaveParams, 'cycles' | 'walletAddress'>;

interface Cycle {
  repay: bigint;
  withdraw: bigint;
  healthFactorRepaid: number;
  healthFactorWithdrawn: number;
}

function splitIntoCycles(loan: Loan, requested: number): Cycle[] {
  const { totalDebtUsd, totalCollateralUsd } = loan;
  const liquidationThreshold = (loan.initialHealthFactor * totalDebtUsd) / totalCollateralUsd;
  const totalDebt = BigInt(loan.totalDebt);
  const totalCollateral = BigInt(loan.totalCollateral);
  const cycles = cyclesThatEachRepay(totalDebt, requested);
  const evenRepay = totalDebt / BigInt(cycles);

  let collateralUsd = totalCollateralUsd;
  let withdrawn = 0n;

  return Array.from({ length: cycles }, (_, i) => {
    const cyclesLeft = cycles - 1 - i;
    const isLastCycle = cyclesLeft === 0;
    const debtLeftUsd = (totalDebtUsd * cyclesLeft) / cycles;
    const healthFactorWith = (securedByUsd: number) =>
      isLastCycle ? Infinity : (securedByUsd * liquidationThreshold) / debtLeftUsd;

    const repay = isLastCycle ? totalDebt - evenRepay * BigInt(i) : evenRepay;
    const healthFactorRepaid = healthFactorWith(collateralUsd);

    const lockedUsd = isLastCycle ? 0 : (debtLeftUsd * SAFE_TARGET_HF) / liquidationThreshold;
    const withdrawUsd = Math.max(0, collateralUsd - lockedUsd);
    const withdraw = isLastCycle
      ? totalCollateral - withdrawn
      : fractionOf(totalCollateral, withdrawUsd / totalCollateralUsd);
    collateralUsd -= withdrawUsd;
    withdrawn += withdraw;

    return {
      repay,
      withdraw,
      healthFactorRepaid,
      healthFactorWithdrawn: healthFactorWith(collateralUsd),
    };
  });
}

const isUnsafe = ({ healthFactorWithdrawn }: Cycle) =>
  healthFactorWithdrawn < SAFE_TARGET_HF - FLOAT_TOLERANCE;

/**
 * The fewest cycles that `held` base units of the borrowed token can pay for, or `undefined` if
 * no number can. A withdrawal pays for the next repayment only when it is in the same token.
 */
export function fewestFundedCycles(loan: Loan, held: bigint): number | undefined {
  if (held >= BigInt(loan.totalDebt)) return 1;
  if (loan.borrowAsset !== loan.collateralAsset) return undefined;

  for (let count = 2; count <= MOST_CYCLES_TRIED; count++) {
    const cycles = splitIntoCycles(loan, count);
    if (cycles.some(isUnsafe)) return undefined;
    if (canFund(cycles, held)) return cycles.length;
  }
  return undefined;
}

function canFund(cycles: Cycle[], held: bigint): boolean {
  let funds = held;
  return cycles.every(({ repay, withdraw }) => {
    const isFunded = funds >= repay;
    funds += withdraw - repay;
    return isFunded;
  });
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

  const steps = splitIntoCycles(params, params.cycles || 1).flatMap((cycle, i): SequenceStep[] => {
    if (isUnsafe(cycle)) {
      throw new Error(
        `Cycle ${i + 1} withdrawal would drop Health Factor to ${cycle.healthFactorWithdrawn.toFixed(2)}, which is below the safe limit of ${SAFE_TARGET_HF}. Aborting plan creation.`,
      );
    }
    const repay = cycle.repay.toString();
    const withdraw = cycle.withdraw.toString();
    return [
      protocolStep({
        ...loan,
        id: `repay-${i}`,
        label: `Cycle ${i + 1}: Repay ${formatAtomicToken(repay, borrowAsset)} ${borrowAsset}`,
        after: i === 0 ? undefined : `withdraw-${i - 1}`,
        action: 'repay',
        asset: borrowAsset,
        baseUnits: repay,
        projectedHealthFactor: cycle.healthFactorRepaid,
      }),
      protocolStep({
        ...loan,
        id: `withdraw-${i}`,
        label: `Cycle ${i + 1}: Withdraw ${formatAtomicToken(withdraw, collateralAsset)} ${collateralAsset}`,
        after: `repay-${i}`,
        action: 'withdraw',
        asset: collateralAsset,
        baseUnits: withdraw,
        projectedHealthFactor: cycle.healthFactorWithdrawn,
      }),
    ];
  });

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
