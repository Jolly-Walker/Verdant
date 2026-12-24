'use client';

import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { CostPreview } from '@/components/execute/CostPreview';
import { AppHeader } from '@/components/layout/AppHeader';
import { DemoNotice } from '@/components/layout/DemoNotice';
import { MossGround } from '@/components/moss/MossGround';
import { Clearing } from '@/components/ui/Clearing';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { getTemplateDisplayName } from '@/lib/sequencer/templates';
import type { CostPreviewResult } from '@/types/quote';
import type { SequencePlan } from '@/types/sequencer';
import type { BridgeId } from '@/types/shared';
import { CurrentStep, type StepProblem } from './CurrentStep';
import { SequenceComplete } from './SequenceComplete';
import { StepProgress } from './StepProgress';
import { StepTrail } from './StepTrail';

const CLEARING = 'current-step';
const SETTLE = { type: 'spring', stiffness: 170, damping: 24 } as const;

interface SequencePlanViewProps {
  plan: SequencePlan;
  currentStepId: string | null;
  /** Why the last attempt to simulate or sign did not go through. */
  problem: StepProblem | null;
  onSign: (stepId: string) => void;
  onSimulate: (stepId: string, bridgeId?: BridgeId) => void;
  /** Waits again for a transaction that was already sent. */
  onResume: (stepId: string) => void;
  /** Settles a step whose wallet answer was lost. */
  onRecover: (stepId: string, txHash?: string) => void;
  onBridgeArrived: (stepId: string) => Promise<void>;
  /** The step whose wallet prompt or transaction this tab is waiting for. */
  busyStepId: string | null;
  costResult: CostPreviewResult | null;
  costLoading: boolean;
  /** Why the current costs did not load. */
  costError: string | null;
  staleStepIds: Set<string>;
  expiredStepIds: Set<string>;
  onRefetchCost: () => void;
}

/**
 * The wide clearing holds the step to act on, first in the document and on the
 * page; the list beside it holds them all.
 */
export function SequencePlanView({
  plan,
  currentStepId,
  problem,
  onSign,
  onSimulate,
  onResume,
  onRecover,
  onBridgeArrived,
  busyStepId,
  costResult,
  costLoading,
  costError,
  staleStepIds,
  expiredStepIds,
  onRefetchCost,
}: SequencePlanViewProps) {
  const still = useReducedMotion() ?? false;
  const isStacked = useMediaQuery('(max-width: 1023px)');
  const isComplete = plan.status === 'complete';
  const index = plan.steps.findIndex((s) => s.id === currentStepId);
  const current = plan.steps[index];
  // Once complete, saying so is the heading of the page.
  const Title = isComplete ? 'p' : 'h1';
  const at = isComplete ? 'complete' : (current?.id ?? 'none');

  // The button that was pressed goes with its step, so carry the focus on to the next.
  const clearing = useRef<HTMLDivElement>(null);
  const was = useRef(at);
  useEffect(() => {
    if (was.current === at) return;
    was.current = at;
    clearing.current
      ?.querySelector<HTMLElement>(`[data-at=${JSON.stringify(at)}] :is(h1, h2)`)
      ?.focus();
  }, [at]);

  return (
    <MossGround edges={EDGES} className="flex min-h-dvh flex-col">
      <Clearing tone="fern" bleed="top left right" flush className="pb-10 lg:pb-4">
        <AppHeader />
        <div className="px-5 pt-3 sm:px-10">
          <Title className="font-display text-2xl font-bold leading-tight sm:text-[28px]">
            {plan.description}
          </Title>
          <p className="mt-1 text-[15px] text-lichen-soft">
            {plan.templateId && plan.templateId !== 'custom'
              ? `${getTemplateDisplayName(plan.templateId)}, created `
              : 'Created '}
            {plan.createdAt.toLocaleDateString()}
          </p>
        </div>
      </Clearing>

      <main className="grid flex-1 grid-cols-[minmax(0,1fr)] gap-y-[72px] pb-[52px] max-lg:pt-8 lg:grid-cols-[minmax(0,1fr)_300px] lg:gap-x-[84px] lg:pr-8 xl:grid-cols-[minmax(0,1fr)_390px] xl:gap-x-[92px] xl:pr-10">
        <Clearing
          id={CLEARING}
          bleed="left"
          bank={isStacked ? STACKED_BANK : undefined}
          flush
          className="relative px-5 pb-10 pt-9 sm:px-10"
        >
          <div ref={clearing} className="lg:sticky lg:top-8">
            <div className="mb-6">
              <StepProgress
                done={plan.steps.filter((s) => s.status === 'confirmed').length}
                total={plan.steps.length}
              />
            </div>
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.div
                key={at}
                data-at={at}
                initial={still ? false : { opacity: 0, x: 56 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, transition: { duration: 0.1 } }}
                transition={{ ...SETTLE, delay: 0.08 }}
              >
                {isComplete ? (
                  <SequenceComplete
                    costUsd={costResult?.totalCostUsd ?? null}
                    plannedCostUsd={costError ? plan.totalCostUsd : null}
                  />
                ) : (
                  current && (
                    <CurrentStep
                      step={current}
                      position={index + 1}
                      total={plan.steps.length}
                      isQuoteExpired={expiredStepIds.has(current.id)}
                      warnings={costResult?.warnings ?? []}
                      problem={problem}
                      onSign={() => onSign(current.id)}
                      isBusy={busyStepId === current.id}
                      onSimulate={(bridgeId) => onSimulate(current.id, bridgeId)}
                      onResume={() => onResume(current.id)}
                      onRecover={(txHash) => onRecover(current.id, txHash)}
                      onBridgeArrived={() => onBridgeArrived(current.id)}
                    />
                  )
                )}
              </motion.div>
            </AnimatePresence>

            {/* Slides when the step above it changes height. */}
            <motion.div layout={still ? false : 'position'} transition={SETTLE}>
              {!isComplete && (
                <div className="mt-7 max-w-[620px]">
                  <CostPreview
                    result={costResult}
                    plannedTotalUsd={plan.totalCostUsd}
                    isLoading={costLoading}
                    error={costError}
                    staleStepIds={staleStepIds}
                    expiredStepIds={expiredStepIds}
                    onRefetch={onRefetchCost}
                  />
                  <Link
                    href="/dashboard"
                    className="link mt-2.5 inline-block py-[11px] text-[15px]"
                  >
                    Cancel and return to dashboard
                  </Link>
                </div>
              )}
              <DemoNotice className={isComplete ? 'mt-5' : 'mt-2.5'} />
            </motion.div>
          </div>
        </Clearing>

        {/* However long the list, the moss stops short of it. */}
        <Clearing
          tone="fern"
          bleed="right"
          flush
          className="ml-auto w-full max-lg:pb-10 lg:self-start lg:pb-6 lg:pt-10"
        >
          <StepTrail
            plan={plan}
            currentStepId={currentStepId}
            to={isStacked ? undefined : CLEARING}
          />
        </Clearing>
      </main>
    </MossGround>
  );
}

/** The steps are read, so the forest stays under them. */
const EDGES = { bottom: 60, 'bottom right': 210 };
/** Without room for forest beside the clearing, it lies above and below. */
const STACKED_BANK = { top: 120, bottom: 120 };
