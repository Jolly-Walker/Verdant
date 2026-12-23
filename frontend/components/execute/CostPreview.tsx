import { Badge } from '@/components/ui/Badge';
import { getChainDisplayName } from '@/lib/utils/chains';
import { formatPercent, formatUsd } from '@/lib/utils/formatting';
import type { CostPreviewResult, StepCost } from '@/types/quote';
import { MoveOutlook } from './MoveOutlook';

interface CostPreviewProps {
  /** `null` until the first estimate arrives. */
  result: CostPreviewResult | null;
  totalUsd: number;
  isLoading: boolean;
  /** Steps whose bridge quote is over 30 seconds old. Includes the expired ones. */
  staleStepIds: Set<string>;
  /** Steps whose bridge quote can no longer be signed. */
  expiredStepIds: Set<string>;
  onRefetch: () => void;
}

/** What the whole plan costs: one line, with a receipt folded under it. */
export function CostPreview({
  result,
  totalUsd,
  isLoading,
  staleStepIds,
  expiredStepIds,
  onRefetch,
}: CostPreviewProps) {
  if (isLoading && !result) {
    return <p className="text-[17px] text-lichen-soft">Adding up the cost</p>;
  }
  const isExpired = expiredStepIds.size > 0;

  return (
    <div>
      {staleStepIds.size > 0 && (
        <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-2 text-[17px]">
          <p role="status" className="font-semibold text-primrose">
            {isExpired
              ? 'The bridge quote has expired. Refresh it before signing.'
              : 'The bridge quote is over 30 seconds old.'}
          </p>
          <button
            type="button"
            onClick={onRefetch}
            disabled={isLoading}
            className="btn btn-secondary btn-sm"
          >
            {isLoading ? 'Refreshing quotes' : 'Refresh quotes'}
          </button>
        </div>
      )}
      {result && <Outlook result={result} />}
      <details className="group">
        <summary className="-my-2 inline-flex min-h-11 py-2 cursor-pointer list-none flex-wrap items-baseline gap-x-3 gap-y-1 rounded-lg text-[17px] text-lichen-soft [&::-webkit-details-marker]:hidden">
          <span>
            Total cost{' '}
            <span className="text-xl font-bold text-primrose">{formatUsd(totalUsd)}</span>
          </span>
          <span className="link text-[15px]">
            <span className="group-open:hidden">Show itemized receipt</span>
            <span className="hidden group-open:inline">Hide itemized receipt</span>
          </span>
        </summary>
        {result && (
          <Receipt result={result} staleStepIds={staleStepIds} expiredStepIds={expiredStepIds} />
        )}
      </details>
    </div>
  );
}

function Receipt({
  result,
  staleStepIds,
  expiredStepIds,
}: {
  result: CostPreviewResult;
  staleStepIds: Set<string>;
  expiredStepIds: Set<string>;
}) {
  const kinds = [
    { name: 'gas', usd: result.totalGasUsd },
    { name: 'bridge fees', usd: result.totalBridgeFeeUsd },
    { name: 'swap fees', usd: result.totalSwapFeeUsd ?? 0 },
    { name: 'slippage', usd: result.totalSlippageUsd },
  ].filter((kind) => kind.usd > 0);

  return (
    <div className="mt-5 space-y-6">
      <ul className="space-y-3">
        {result.steps.map((step) => (
          <li
            key={step.stepId ?? step.stepLabel}
            className="flex items-start justify-between gap-6 leading-snug"
          >
            <div>
              <p className="font-semibold">{step.stepLabel}</p>
              <p className="text-[15px] text-lichen-soft">
                {getChainDisplayName(step.chain)}, {partsOf(step)}
              </p>
              {step.stepId && staleStepIds.has(step.stepId) && (
                <Badge variant="warning" className="mt-1">
                  {expiredStepIds.has(step.stepId) ? 'Quote expired' : 'Stale quote'}
                </Badge>
              )}
            </div>
            <span className="font-semibold">{formatUsd(stepTotal(step))}</span>
          </li>
        ))}
      </ul>
      {kinds.length > 1 && (
        <p className="text-lichen-soft">
          In all, {listOf(kinds.map((kind) => `${formatUsd(kind.usd)} is ${kind.name}`))}.
        </p>
      )}
      <YieldChange result={result} />
    </div>
  );
}

const stepTotal = (s: StepCost) =>
  s.gasCostUsd + (s.bridgeFeeUsd || 0) + (s.swapFeeUsd || 0) + (s.slippageUsd || 0);

function partsOf(step: StepCost): string {
  const parts: string[] = [];
  // A bridge fee can cover the gas as well.
  if (step.gasCostUsd > 0 || !step.bridgeFeeUsd) parts.push(`${formatUsd(step.gasCostUsd)} gas`);
  if (step.bridgeFeeUsd) parts.push(`${formatUsd(step.bridgeFeeUsd)} bridge fee`);
  if (step.swapFeeUsd) parts.push(`${formatUsd(step.swapFeeUsd)} swap fee`);
  if (step.slippageUsd) parts.push(`${formatUsd(step.slippageUsd)} slippage`);
  return listOf(parts);
}

const listOf = (parts: string[]) =>
  parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;

/** The rates or interest behind the break-even time. */
function YieldChange({ result }: { result: CostPreviewResult }) {
  const { deleverageBreakEven: saved, currentApyDecimal, targetApyDecimal } = result;
  if (saved) {
    return (
      <p className="text-lichen-soft">
        You stop paying <Sum>{formatUsd(saved.annualInterestSavingsUsd)}</Sum> a year in interest
        and give up <Sum>{formatUsd(saved.annualCollateralCostUsd)}</Sum> a year in collateral
        yield. {saved.netAnnualUpliftUsd >= 0 ? 'You gain' : 'You lose'}{' '}
        <Sum>{formatUsd(Math.abs(saved.netAnnualUpliftUsd))}</Sum> a year.
      </p>
    );
  }
  if (!(currentApyDecimal > 0 || targetApyDecimal > 0)) return null;
  const uplift = result.netUpliftDecimal ?? 0;
  const daily = result.dailyYieldGainUsd;
  return (
    <p className="text-lichen-soft">
      This earns <Sum>{formatPercent(currentApyDecimal)}</Sum> now and{' '}
      <Sum>{formatPercent(targetApyDecimal)}</Sum> after the move
      {uplift !== 0 && (
        <>
          , {formatPercent(Math.abs(uplift))} {uplift > 0 ? 'more' : 'less'}
        </>
      )}
      {!!daily && (
        <>
          {' '}
          or <Sum>{formatUsd(Math.abs(daily))}</Sum> a day
        </>
      )}
      .
    </p>
  );
}

const Sum = ({ children }: { children: string }) => (
  <span className="font-semibold text-lichen">{children}</span>
);

/** Stays out of the receipt: it is what the cost is weighed against. */
function Outlook({ result }: { result: CostPreviewResult }) {
  const saved = result.deleverageBreakEven;
  // Two zero rates mean they were not looked up, not that nothing changes.
  const isKnown = saved || result.currentApyDecimal > 0 || result.targetApyDecimal > 0;
  const daily = saved ? saved.netAnnualUpliftUsd / 365 : result.dailyYieldGainUsd;
  if (!isKnown || daily === null) return null;
  return (
    <div className="mb-4">
      <MoveOutlook dailyGainUsd={daily} costUsd={result.totalCostUsd} />
    </div>
  );
}
