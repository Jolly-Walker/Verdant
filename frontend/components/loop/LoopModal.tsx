'use client';

import { useRouter } from 'next/navigation';
import { type ReactNode, useState } from 'react';
import { useSequencer } from '@/hooks/useSequencer';
import { getChainDisplayName } from '@/lib/utils/chains';
import { formatPercent, formatToken } from '@/lib/utils/formatting';
import type { Position } from '@/types/position';
import { money } from '../positions/describe';
import { HealthFactor } from '../ui/HealthFactor';
import { Modal } from '../ui/Modal';
import { Spinner } from '../ui/Spinner';
import { WarningBanner } from '../ui/WarningBanner';
import { equityIn, marketOf, planUnwind } from './unwind';

const MOST_CYCLES = 10;

const cycleCount = (n: number) => `${n} ${n === 1 ? 'cycle' : 'cycles'}`;

interface LoopModalProps {
  onClose: () => void;
  debt: Position;
  collateral?: Position;
  positions: readonly Position[];
}

export function LoopModal({ onClose, debt, collateral, positions }: LoopModalProps) {
  const router = useRouter();
  const { createPlan } = useSequencer();
  const { blockedReason, params, held, fewestCycles } = planUnwind(debt, collateral, positions);
  const firstOption = fewestCycles ?? 1;
  const [cycles, setCycles] = useState(firstOption);
  const [isExecuting, setIsExecuting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const wallet = `Your wallet on ${getChainDisplayName(debt.chain)} holds ${formatToken(held ?? 0)} ${debt.asset}`;
  const shortfall =
    params &&
    fewestCycles === undefined &&
    (params.borrowAsset === params.collateralAsset
      ? `${wallet}, too little to start this unwind in any number of cycles.`
      : `${wallet}, and this unwind repays ${formatToken(debt.amount)}. The ${params.collateralAsset} you withdraw cannot repay ${debt.asset}, so more cycles do not lower what you need.`);

  const debtRate = debt.borrowApy ?? debt.currentApy;
  const equity = collateral && equityIn(collateral, debt);
  const cycleOptions = Array.from(
    { length: Math.max(1, MOST_CYCLES + 1 - firstOption) },
    (_, i) => firstOption + i,
  );

  const handleExecuteDeleverage = async () => {
    if (!params) return;

    setIsExecuting(true);
    setError(null);

    try {
      const plan = await createPlan('deleverageAave', { ...params, cycles });
      onClose();
      router.push(`/sequence/${plan.id}`);
    } catch (e) {
      console.error(e);
      setError(e instanceof Error ? e.message : 'Could not build the de-leverage plan.');
    } finally {
      setIsExecuting(false);
    }
  };

  const footer = (
    <div className="space-y-4">
      {error && <WarningBanner message={error} variant="error" />}
      <div className="flex items-center justify-end gap-3">
        <button type="button" onClick={onClose} disabled={isExecuting} className="btn btn-quiet">
          Cancel
        </button>
        <button
          type="button"
          onClick={handleExecuteDeleverage}
          disabled={isExecuting || !params}
          className="btn btn-primary"
        >
          {isExecuting && <Spinner size="sm" />}
          {isExecuting ? 'Building plan' : 'Review unwind plan'}
        </button>
      </div>
    </div>
  );

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="De-leverage"
      subtitle={`${debt.asset} borrowed from ${marketOf(debt)}`}
      size="md"
      footer={footer}
    >
      <div className="space-y-7 pt-1">
        {blockedReason && <WarningBanner message={blockedReason} />}
        {shortfall && <WarningBanner message={shortfall} />}

        <div>
          <dl className="flex flex-wrap gap-x-10 gap-y-5">
            <Amount label="You repay" owed>
              {formatToken(debt.amount)} {debt.asset}
            </Amount>
            {collateral && equity && (
              <Amount label="You keep, about">
                {formatToken(equity.amount)} {collateral.asset}
              </Amount>
            )}
          </dl>
          <p className="mt-4 text-[15px] text-lichen-soft">
            {debtRate === null
              ? 'The rate on this debt is not available'
              : `The debt costs ${formatPercent(debtRate)} a year`}
            {collateral && equity && (
              <>
                {debtRate === null ? '. It' : ' and'} is backed by {formatToken(collateral.amount)}{' '}
                {collateral.asset}, worth {money(collateral.amountUsd)}. What you keep is the
                difference, {money(equity.usd)} at today&apos;s prices
              </>
            )}
            .
          </p>
        </div>

        {typeof debt.healthFactor === 'number' && (
          <div className="flex items-center justify-between gap-4">
            <p className="text-[15px] font-medium">Health factor now</p>
            <HealthFactor value={debt.healthFactor} />
          </div>
        )}

        <div>
          <label htmlFor="loop-cycles" className="field-label">
            Repay and withdraw in
          </label>
          <select
            id="loop-cycles"
            value={cycles}
            onChange={(e) => setCycles(Number.parseInt(e.target.value, 10))}
            disabled={!params}
            aria-describedby="loop-cycles-why"
            className="field-input sm:w-48"
          >
            {cycleOptions.map((c) => (
              <option key={c} value={c}>
                {cycleCount(c)}
              </option>
            ))}
          </select>
          <p id="loop-cycles-why" className="mt-2 text-[15px] text-lichen-soft">
            {cycles > 1 && `Each cycle repays ${formatToken(debt.amount / cycles)} ${debt.asset}. `}
            {fewestCycles !== undefined &&
              (fewestCycles === 1
                ? 'One cycle is enough, because your wallet holds the whole debt.'
                : `${wallet}, so at least ${fewestCycles} cycles are needed. Each withdrawal then pays for the next repayment.`)}
          </p>
        </div>

        <p className="text-[15px] text-lichen-soft">
          The next screen simulates every step and itemizes its cost before you sign anything.
        </p>
      </div>
    </Modal>
  );
}

function Amount({
  label,
  owed = false,
  children,
}: {
  label: string;
  owed?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-[15px] text-lichen-soft">{label}</dt>
      <dd
        className={`font-display text-[32px] font-black leading-tight ${owed ? 'text-primrose' : ''}`}
      >
        {children}
      </dd>
    </div>
  );
}
