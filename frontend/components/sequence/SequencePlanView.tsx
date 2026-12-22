import { CostPreview } from '@/components/execute/CostPreview';
import { WarningBanner } from '@/components/ui/WarningBanner';
import { getTemplateDisplayName } from '@/lib/sequencer/templates';
import { formatUsd } from '@/lib/utils/formatting';
import type { CostPreviewResult } from '@/types/quote';
import type { SequencePlan } from '@/types/sequencer';
import { SequenceProgress } from './SequenceProgress';
import { SequenceStepCard } from './SequenceStepCard';

export function SequencePlanView({
  plan,
  currentStepId,
  onSign,
  onEdit,
  costResult = null,
  costLoading = false,
  staleStepIds,
  expiredStepIds,
  hasExpiredQuotes = false,
  onRefetchCost,
}: {
  plan: SequencePlan;
  currentStepId: string | null;
  onSign: (stepId: string) => void;
  onEdit: () => void;
  costResult?: CostPreviewResult | null;
  costLoading?: boolean;
  staleStepIds?: Set<string>;
  expiredStepIds?: Set<string>;
  hasExpiredQuotes?: boolean;
  onRefetchCost?: () => void;
}) {
  const totalGasCost = plan.steps.reduce(
    (acc, step) => acc + (step.simulation?.gasCostUsd || 0),
    0,
  );
  // The receipt below itemizes `costResult`, so the header must quote the same total.
  const estCost = costResult?.totalCostUsd ?? (plan.totalCostUsd || totalGasCost);
  const confirmedCount = plan.steps.filter((s) => s.status === 'confirmed').length;

  const meta: { label: string; value: string; mono?: boolean }[] = [
    { label: 'Est. cost', value: formatUsd(estCost), mono: true },
    { label: 'Progress', value: `${confirmedCount} of ${plan.steps.length} confirmed` },
    ...(plan.templateId ? [{ label: 'Type', value: getTemplateDisplayName(plan.templateId) }] : []),
    { label: 'Created', value: new Date(plan.createdAt).toLocaleDateString() },
  ];

  const stepCards = plan.steps.map((step, index) => ({
    isCurrent: step.id === currentStepId,
    card: (
      <SequenceStepCard
        key={step.id}
        step={step}
        index={index}
        isCurrent={step.id === currentStepId}
        onAction={async () => onSign(step.id)}
        isQuoteExpired={expiredStepIds?.has(step.id) ?? false}
      />
    ),
  }));
  const currentCard = stepCards.find((s) => s.isCurrent)?.card;
  const otherCards = stepCards.filter((s) => !s.isCurrent).map((s) => s.card);

  const sectionHeading =
    'mb-4 text-[11px] font-semibold uppercase tracking-[0.2em] text-verdant-text-muted';

  return (
    <main className="mx-auto max-w-[1180px] px-4 py-6 sm:px-6 lg:py-10">
      {/* ---------- Masthead ---------- */}
      <header>
        <p className="fl-eyebrow">Transaction sequence</p>
        <h1 className="fl-serif mt-2 text-balance text-2xl leading-tight text-verdant-pine sm:text-3xl lg:text-4xl">
          {plan.description}
        </h1>

        <dl className="mt-5 grid grid-cols-2 gap-x-9 gap-y-3 sm:flex sm:flex-wrap sm:items-end">
          {meta.map((m) => (
            <div key={m.label}>
              <dt className="text-[11px] font-semibold uppercase tracking-widest text-verdant-text-muted">
                {m.label}
              </dt>
              <dd
                className={`mt-1 text-[15px] text-verdant-text-primary ${m.mono ? 'font-mono' : ''}`}
              >
                {m.value}
              </dd>
            </div>
          ))}
        </dl>

        <hr className="fl-double-rule mt-6" />
      </header>

      {/* ---------- Body: spine rail + active column ----------
          The active column comes first in the document, so on a phone the step
          to act on is above the spine instead of below it. */}
      <div className="mt-6 grid gap-10 lg:mt-8 lg:grid-cols-[290px_1fr]">
        <div className="min-w-0 space-y-6">
          {currentCard && (
            <section>
              <h2 className={sectionHeading}>Current step</h2>
              {currentCard}
            </section>
          )}

          {hasExpiredQuotes && (
            <div className="flex flex-col gap-3 rounded-xl border border-verdant-loss/30 bg-verdant-loss/10 p-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-verdant-loss">
                Bridge quote expired — refresh before signing
              </p>
              <button type="button" onClick={onRefetchCost} className="btn btn-danger btn-sm">
                Refresh Quotes
              </button>
            </div>
          )}

          {/* Kept outside the collapsed receipt so they are read before signing. */}
          {costResult?.warnings.map((w) => (
            <WarningBanner key={`${w.type}-${w.message}`} message={w.message} />
          ))}

          <details className="group">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-xl border border-verdant-rule bg-verdant-surface px-5 py-4 shadow-organic [&::-webkit-details-marker]:hidden">
              <span>
                <span className="block text-sm font-semibold text-verdant-text-primary">
                  Total cost
                </span>
                <span className="block text-xs text-verdant-text-muted">
                  <span className="group-open:hidden">Show itemized receipt</span>
                  <span className="hidden group-open:inline">Hide itemized receipt</span>
                </span>
              </span>
              <span className="font-mono text-xl font-bold tabular-nums text-verdant-text-primary">
                {costLoading && !costResult ? 'Calculating…' : formatUsd(estCost)}
              </span>
            </summary>
            <div className="mt-3">
              <CostPreview
                result={costResult && { ...costResult, warnings: [] }}
                isLoading={costLoading}
                staleStepIds={staleStepIds}
                expiredStepIds={expiredStepIds}
                stepIds={plan.steps.map((s) => s.id)}
                refetch={onRefetchCost}
              />
            </div>
          </details>

          {otherCards.length > 0 && (
            <section>
              <h2 className={sectionHeading}>{currentCard ? 'Other steps' : 'Steps'}</h2>
              <div className="space-y-4">{otherCards}</div>
            </section>
          )}

          <button
            type="button"
            onClick={onEdit}
            className="text-sm text-verdant-text-muted underline-offset-4 transition-colors hover:text-verdant-text-primary hover:underline"
          >
            Cancel and return to dashboard
          </button>
        </div>

        <aside className="lg:sticky lg:top-24 lg:order-first lg:self-start">
          <h2 className={sectionHeading}>Execution spine</h2>
          <SequenceProgress plan={plan} currentStepId={currentStepId} />
        </aside>
      </div>
    </main>
  );
}
