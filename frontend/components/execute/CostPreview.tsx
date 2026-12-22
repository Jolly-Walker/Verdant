'use client';

import { motion } from 'framer-motion';
import { Badge } from '@/components/ui/Badge';
import { Clearing } from '@/components/ui/Clearing';
import { Spinner } from '@/components/ui/Spinner';
import { useQuote } from '@/hooks/useQuote';
import { getChainDisplayName } from '@/lib/utils/chains';
import { formatPercent, formatUsd } from '@/lib/utils/formatting';
import type { CostPreviewInput, CostPreviewResult } from '@/types/quote';

interface CostPreviewProps {
  input?: CostPreviewInput | null;
  /** Optional: pre-fetched result (e.g. from useSequenceCost for a multi-step plan) */
  result?: CostPreviewResult | null;
  isLoading?: boolean;
  error?: string | null;
  isStale?: boolean;
  quoteAge?: number;
  refetch?: () => void;
  /** Step IDs whose bridge quotes are stale (show orange indicator) */
  staleStepIds?: Set<string>;
  /** Step IDs whose bridge quotes have expired (show red indicator) */
  expiredStepIds?: Set<string>;
  /** Labels for each step in the same order as result.steps, for staleness lookup */
  stepIds?: string[];
}

function formatDays(days: number): string {
  const whole = Math.ceil(days);
  return `${whole} ${whole === 1 ? 'day' : 'days'}`;
}

export function CostPreview({
  input = null,
  result: providedResult,
  isLoading: externalLoading,
  error: externalError,
  isStale: externalIsStale,
  quoteAge: externalQuoteAge,
  refetch: externalRefetch,
  staleStepIds,
  expiredStepIds,
  stepIds,
}: CostPreviewProps) {
  const {
    quote: fetchedQuote,
    isLoading: internalLoading,
    error: internalError,
    isStale: internalIsStale,
    quoteAge: internalQuoteAge,
    refetch: internalRefetch,
  } = useQuote(providedResult ? null : input); // skip internal fetch if result provided

  const result = providedResult || fetchedQuote;
  const isLoading = externalLoading ?? internalLoading;
  const error = externalError ?? internalError;
  const isStale = externalIsStale ?? internalIsStale;
  const quoteAge = externalQuoteAge ?? internalQuoteAge;
  const refetch = externalRefetch ?? internalRefetch;

  if (isLoading && !result) {
    return (
      <Clearing className="flex flex-col items-center justify-center min-h-[400px]">
        <Spinner size="lg" />
        <p className="text-lichen-soft mt-4 animate-pulse">Calculating optimal route...</p>
      </Clearing>
    );
  }

  if (error) {
    return (
      <Clearing>
        <h2 className="text-xl font-semibold text-lichen mb-4">Preview Failed</h2>
        <div className="bg-rowan/40 border border-rowan-pale/60 rounded-lg p-4 mb-6">
          <p className="text-sm text-rowan-pale">{error}</p>
        </div>
        <button type="button" onClick={refetch} className="btn btn-primary w-full">
          Retry Calculation
        </button>
      </Clearing>
    );
  }

  if (!result) {
    return (
      <Clearing className="flex items-center justify-center min-h-[400px]">
        <p className="text-lichen-soft text-center max-w-[200px]">
          Select an asset and template to see cost & yield impact
        </p>
      </Clearing>
    );
  }

  const hasMultipleSteps = result.steps.length > 2;
  const hasSubtotals = result.totalGasUsd !== undefined;

  return (
    <Clearing flush className="overflow-hidden">
      {isLoading && (
        <div className="absolute inset-0 bg-floor-bank/40 backdrop-blur-[1px] flex items-center justify-center z-10">
          <Spinner />
        </div>
      )}

      {/* ── Receipt header ──────────────────────────────────────────────── */}
      <div className="px-6 pt-6 pb-5">
        <div className="flex justify-between items-start">
          <div>
            <h2 className="font-display font-bold text-xl text-lichen">Cost &amp; Yield Preview</h2>
            <p className="text-sm text-lichen-soft mt-1">Verdant · Transaction Receipt</p>
          </div>
          {isStale ? (
            <Badge variant="warning" className="cursor-pointer" onClick={refetch}>
              Stale ({quoteAge}s) • Refresh
            </Badge>
          ) : (
            <span className="text-sm text-lichen-soft font-bold">Updated {quoteAge}s ago</span>
          )}
        </div>
      </div>

      {/* perforated tear-line */}
      <div className="h-px mx-6 border-t border-dashed border-lichen-soft/40" aria-hidden="true" />

      <div className="px-6 py-6 space-y-8">
        {/* ── Itemized Step Costs (receipt / timeline) ──────────────────── */}
        <section>
          <h3 className="text-sm font-bold text-lichen-soft mb-5">Itemized Switching Costs</h3>
          <div className="relative">
            {/* vertical timeline rail */}
            <div
              className="absolute left-[5px] top-2 bottom-2 w-px bg-floor-step"
              aria-hidden="true"
            />

            <div className="space-y-5">
              {result.steps.map((step, i) => {
                const stepId = stepIds?.[i];
                const isStepStale = stepId ? staleStepIds?.has(stepId) : false;
                const isStepExpired = stepId ? expiredStepIds?.has(stepId) : false;
                const hasBridgeFee = step.bridgeFeeUsd != null && step.bridgeFeeUsd > 0;

                return (
                  <motion.div
                    key={stepId ?? step.stepLabel}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.25, delay: i * 0.04, ease: 'easeOut' }}
                    className="relative pl-7 space-y-1"
                  >
                    {/* timeline marker */}
                    <span
                      className="absolute left-0 top-1 w-[11px] h-[11px] rounded-full bg-floor-wet border-2 border-lichen"
                      aria-hidden="true"
                    />
                    <div className="flex justify-between text-sm items-start gap-3">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-lichen font-medium">{step.stepLabel}</span>
                        {hasBridgeFee && isStepExpired && (
                          <span className="text-sm bg-primrose/10 text-primrose border border-primrose/20 px-1.5 py-0.5 rounded font-bold">
                            Quote Expired
                          </span>
                        )}
                        {hasBridgeFee && isStepStale && !isStepExpired && (
                          <span className="text-sm bg-primrose/10 text-primrose border border-primrose/25 px-1.5 py-0.5 rounded font-bold">
                            Stale Quote
                          </span>
                        )}
                      </div>
                      <span className="text-lichen tabular-nums tracking-tight shrink-0">
                        {formatUsd(
                          step.gasCostUsd +
                            (step.bridgeFeeUsd || 0) +
                            (step.swapFeeUsd || 0) +
                            (step.slippageUsd || 0),
                        )}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-lichen-soft">
                      <span className="bg-floor-bank/40 border border-floor-step px-1.5 rounded">
                        {getChainDisplayName(step.chain)}
                      </span>
                      <span className="tabular-nums">Gas: {formatUsd(step.gasCostUsd)}</span>
                      {step.bridgeFeeUsd != null && step.bridgeFeeUsd > 0 && (
                        <span className="tabular-nums">• Fee: {formatUsd(step.bridgeFeeUsd)}</span>
                      )}
                      {step.swapFeeUsd != null && step.swapFeeUsd > 0 && (
                        <span className="tabular-nums">• Fee: {formatUsd(step.swapFeeUsd)}</span>
                      )}
                      {step.slippageUsd != null && step.slippageUsd > 0 && (
                        <span className="tabular-nums">
                          • Slippage: {formatUsd(step.slippageUsd)}
                        </span>
                      )}
                    </div>
                  </motion.div>
                );
              })}
            </div>
          </div>

          {/* Subtotals — shown for multi-step plans */}
          {hasMultipleSteps && hasSubtotals && (
            <div className="mt-5 pt-4 border-t border-dashed border-lichen-soft/40 space-y-2">
              {result.totalGasUsd > 0 && (
                <div className="flex justify-between text-sm text-lichen-soft">
                  <span>Total Gas</span>
                  <span className="tabular-nums">{formatUsd(result.totalGasUsd)}</span>
                </div>
              )}
              {result.totalBridgeFeeUsd > 0 && (
                <div className="flex justify-between text-sm text-lichen-soft">
                  <span>Total Bridge Fees</span>
                  <span className="tabular-nums">{formatUsd(result.totalBridgeFeeUsd)}</span>
                </div>
              )}
              {result.totalSwapFeeUsd != null && result.totalSwapFeeUsd > 0 && (
                <div className="flex justify-between text-sm text-lichen-soft">
                  <span>Total Swap Fees</span>
                  <span className="tabular-nums">{formatUsd(result.totalSwapFeeUsd)}</span>
                </div>
              )}
              {result.totalSlippageUsd > 0 && (
                <div className="flex justify-between text-sm text-lichen-soft">
                  <span>Total Slippage</span>
                  <span className="tabular-nums">{formatUsd(result.totalSlippageUsd)}</span>
                </div>
              )}
            </div>
          )}

          {/* Running total — prominent receipt footer */}
          <div className="mt-5 pt-4 border-t-2 border-lichen-soft/40 flex justify-between items-baseline">
            <span className="text-lichen-soft font-semibold text-sm">Total Cost</span>
            <span className="text-2xl font-bold text-lichen tabular-nums tracking-tight">
              {formatUsd(result.totalCostUsd)}
            </span>
          </div>
        </section>

        {/* ── De-leverage Break-even ────────────────────────────────────── */}
        {result.deleverageBreakEven && (
          <section className="bg-floor-bank/40 border border-floor-step rounded-xl p-4 space-y-3">
            <h3 className="text-sm font-bold text-lichen-soft">De-leverage Savings</h3>
            <div className="space-y-2">
              <div className="flex justify-between text-sm">
                <span className="text-lichen-soft">Annual Interest Saved</span>
                <span className="text-lichen font-medium tabular-nums">
                  +{formatUsd(result.deleverageBreakEven.annualInterestSavingsUsd)}/yr
                </span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-lichen-soft">Collateral Yield Foregone</span>
                <span className="text-primrose font-medium tabular-nums">
                  -{formatUsd(result.deleverageBreakEven.annualCollateralCostUsd)}/yr
                </span>
              </div>
              <div className="pt-2 border-t border-floor-step flex justify-between items-center">
                <span className="text-lichen font-semibold text-sm">Net Annual Benefit</span>
                <span
                  className={`font-bold tabular-nums  ${result.deleverageBreakEven.netAnnualUpliftUsd > 0 ? 'text-lichen' : 'text-primrose'}`}
                >
                  {result.deleverageBreakEven.netAnnualUpliftUsd > 0 ? '+' : ''}
                  {formatUsd(result.deleverageBreakEven.netAnnualUpliftUsd)}/yr
                </span>
              </div>
            </div>
            {result.deleverageBreakEven.breakEvenDays !== Infinity &&
              result.deleverageBreakEven.breakEvenDays > 0 && (
                <div className="flex justify-between items-center pt-1">
                  <span className="text-sm text-lichen-soft">Break-even</span>
                  <Badge
                    variant={result.deleverageBreakEven.breakEvenDays > 60 ? 'warning' : 'default'}
                    className="text-sm px-3 py-1"
                  >
                    {formatDays(result.deleverageBreakEven.breakEvenDays)}
                  </Badge>
                </div>
              )}
          </section>
        )}

        {/* ── Yield Impact ─────────────────────────────────────────────── */}
        {(result.currentApyDecimal > 0 || result.targetApyDecimal > 0) && (
          <section>
            <h3 className="text-sm font-bold text-lichen-soft mb-4">Yield Impact</h3>
            <div className="space-y-3">
              <div className="flex justify-between text-sm">
                <span className="text-lichen-soft">Current APY</span>
                <span className="text-lichen font-medium">
                  {formatPercent(result.currentApyDecimal)}
                </span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-lichen-soft">Target APY</span>
                <span className="text-lichen font-medium">
                  {formatPercent(result.targetApyDecimal)}
                </span>
              </div>
              <div className="pt-3 border-t border-floor-step flex justify-between items-center">
                <span className="text-lichen font-semibold">Net Yield Uplift</span>
                <div className="text-right">
                  <div className="text-lg font-bold text-lichen">
                    {result.netUpliftDecimal && result.netUpliftDecimal > 0 ? '+' : ''}
                    {formatPercent(result.netUpliftDecimal || 0)}
                  </div>
                  {result.dailyYieldGainUsd !== null && (
                    <div className="text-sm text-lichen-soft">
                      {result.dailyYieldGainUsd > 0 ? '+' : ''}
                      {formatUsd(result.dailyYieldGainUsd)} / day
                    </div>
                  )}
                </div>
              </div>
            </div>
          </section>
        )}

        {/* ── Standard Break-even ──────────────────────────────────────── */}
        {result.breakEvenDays !== null &&
          result.breakEvenDays > 0 &&
          result.breakEvenDays !== Infinity &&
          !result.deleverageBreakEven && (
            <section className="bg-floor-bank/40 border border-floor-step rounded-xl p-4">
              <div className="flex justify-between items-center">
                <div className="space-y-0.5">
                  <span className="text-sm text-lichen-soft font-bold tracking-tight">
                    Break-even Period
                  </span>
                  <p className="text-sm text-lichen-soft">Recoup switching costs from yield</p>
                </div>
                <Badge
                  variant={result.breakEvenDays > 30 ? 'warning' : 'default'}
                  className="text-sm px-3 py-1"
                >
                  {formatDays(result.breakEvenDays)}
                </Badge>
              </div>
            </section>
          )}

        {/* ── Warnings ─────────────────────────────────────────────────── */}
        {result.warnings.length > 0 && (
          <section className="space-y-2">
            {result.warnings.map((warning) => (
              <div
                key={`${warning.type}-${warning.message}`}
                className="flex gap-3 bg-primrose/10 border border-primrose/25 rounded-lg p-3"
              >
                <span aria-hidden="true">⚠️</span>
                <p className="text-sm text-primrose leading-relaxed">{warning.message}</p>
              </div>
            ))}
          </section>
        )}
      </div>
    </Clearing>
  );
}
