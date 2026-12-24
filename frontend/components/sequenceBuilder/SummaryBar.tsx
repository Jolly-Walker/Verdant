'use client';

import { Fragment, type ReactNode } from 'react';
import { Spinner } from '@/components/ui/Spinner';
import { computeFees, estimateGasUsd } from '@/lib/sequenceBuilder/logic';
import { formatTokenAmount, type StepsCheck } from '@/lib/sequenceBuilder/steps';
import type { ReadySequence } from '@/lib/sequenceBuilder/types';
import { getChainDisplayName } from '@/lib/utils/chains';
import { formatToken, formatUsd } from '@/lib/utils/formatting';

interface SummaryBarProps {
  check: StepsCheck;
  onCancel: () => void;
  onExecute: () => void;
  isExecuting: boolean;
}

export function SummaryBar({
  check: { ready, missing },
  onCancel,
  onExecute,
  isExecuting,
}: SummaryBarProps) {
  return (
    <div className="flex flex-col gap-4 lg:min-h-[92px] lg:flex-row lg:items-center lg:justify-between lg:gap-6">
      {ready ? (
        <Outcome sequence={ready} />
      ) : (
        <p role="status" className="max-w-prose text-lichen-soft">
          <span className="font-semibold text-lichen">{missing}</span> before you can execute.
        </p>
      )}

      <div className="flex shrink-0 items-center gap-2 max-lg:justify-end">
        <button type="button" onClick={onCancel} disabled={isExecuting} className="btn btn-quiet">
          Cancel
        </button>
        <button
          type="button"
          onClick={onExecute}
          disabled={!ready || isExecuting}
          className="btn btn-primary btn-lg max-sm:flex-1"
        >
          {isExecuting && <Spinner size="sm" />}
          {isExecuting ? 'Executing' : 'Execute Sequence'}
        </button>
      </div>
    </div>
  );
}

function Outcome({ sequence }: { sequence: ReadySequence }) {
  const { source, end } = sequence;
  const { totalFeeUsd, feeBreakdown } = computeFees(sequence);
  const gasUsd = estimateGasUsd(sequence);
  const endChain = getChainDisplayName(end.tokenIn.chain);

  const costs = [
    ...feeBreakdown.map((f) => `${f.label} ${formatUsd(f.feeUsd)},`),
    `gas about ${formatUsd(gasUsd)}`,
  ].map((cost) => (
    <Fragment key={cost}>
      <span className="whitespace-nowrap">{cost}</span>{' '}
    </Fragment>
  ));

  return (
    <dl className="min-w-0 space-y-2.5 lg:flex lg:flex-wrap lg:gap-x-6 lg:gap-y-2 lg:space-y-0 xl:gap-x-10">
      <Total
        label="Leaves"
        value={formatTokenAmount(source)}
        detail={getChainDisplayName(source.chain)}
      />
      {end.kind === 'repay' ? (
        <Total
          label="Pays off"
          value={formatTokenAmount(end.tokenIn)}
          detail={`Debt on ${endChain}`}
        />
      ) : (
        <Total
          label="Arrives"
          value={`${formatToken(end.tokenIn.amount)} ${end.destination.outputTokenSymbol}`}
          detail={`${end.destination.displayName}, ${endChain}`}
        />
      )}
      <Total
        label="Costs"
        value={formatUsd(totalFeeUsd + gasUsd)}
        detail={<span className="block lg:max-w-[185px]">{costs}</span>}
        owed
      />
    </dl>
  );
}

function Total({
  label,
  value,
  detail,
  owed = false,
}: {
  label: string;
  value: string;
  detail: ReactNode;
  owed?: boolean;
}) {
  return (
    <div className="leading-snug max-lg:flex max-lg:items-baseline max-lg:gap-3">
      <dt className="text-sm text-lichen-soft max-lg:w-14 max-lg:shrink-0">{label}</dt>
      <dd>
        <span
          key={value}
          className={`block whitespace-nowrap animate-[settle_0.3s_ease-out] font-display text-lg xl:text-xl font-extrabold ${owed ? 'text-primrose' : ''}`}
        >
          {value}
        </span>
        <span className="block text-balance text-sm text-lichen-soft">{detail}</span>
      </dd>
    </div>
  );
}
