'use client';

import { Fragment, type ReactNode } from 'react';
import { Spinner } from '@/components/ui/Spinner';
import { whatIsMissing } from '@/lib/sequenceBuilder/canvas';
import { computeTokenDelta, estimateGasUsd } from '@/lib/sequenceBuilder/logic';
import type { BuilderStep } from '@/lib/sequenceBuilder/types';
import { getChainDisplayName } from '@/lib/utils/chains';
import { formatToken, formatUsd } from '@/lib/utils/formatting';

interface SummaryBarProps {
  steps: BuilderStep[];
  onCancel: () => void;
  onExecute: () => void;
  isExecuting?: boolean;
}

/** What leaves, what arrives and what it costs, or what is still to do before it can run. */
export function SummaryBar({ steps, onCancel, onExecute, isExecuting = false }: SummaryBarProps) {
  const missing = whatIsMissing(steps);

  return (
    <div className="flex flex-col gap-4 lg:min-h-[92px] lg:flex-row lg:items-center lg:justify-between lg:gap-6">
      {missing === null ? (
        <Outcome steps={steps} />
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
          disabled={missing !== null || isExecuting}
          className="btn btn-primary btn-lg max-sm:flex-1"
        >
          {isExecuting && <Spinner size="sm" />}
          {isExecuting ? 'Executing' : 'Execute Sequence'}
        </button>
      </div>
    </div>
  );
}

function Outcome({ steps }: { steps: BuilderStep[] }) {
  const { input, output, totalFeeUsd, feeBreakdown } = computeTokenDelta(steps);
  const gasUsd = estimateGasUsd(steps);
  const last = steps[steps.length - 1];
  if (!input || !output) return null;

  // Unbroken, so a line never parts a figure from its name.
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
        value={`${formatToken(input.amount)} ${input.token}`}
        detail={getChainDisplayName(input.chain)}
      />
      {last.kind === 'repay' ? (
        <Total
          label="Pays off"
          value={`${formatToken(output.amount)} ${last.tokenIn.token}`}
          detail={`Debt on ${getChainDisplayName(output.chain)}`}
        />
      ) : (
        <Total
          label="Arrives"
          value={`${formatToken(output.amount)} ${output.token}`}
          detail={`${output.label}, ${getChainDisplayName(output.chain)}`}
        />
      )}
      <Total
        label="Costs"
        value={formatUsd(totalFeeUsd + gasUsd)}
        // Narrow enough to stay beside the others: a second row outgrows the dialog.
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
        {/* Keyed on the figure, so a changed one settles into place. */}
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
