'use client';

import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Modal } from '@/components/ui/Modal';
import { WarningBanner } from '@/components/ui/WarningBanner';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { usePositions } from '@/hooks/usePositions';
import { useSequencer } from '@/hooks/useSequencer';
import { useWallet } from '@/hooks/useWallet';
import { DEMO_WALLET_ADDRESS } from '@/lib/demo/wallet';
import { getProtocolDisplayName } from '@/lib/plugins/protocols/metadata';
import { buildSequencePlan } from '@/lib/sequenceBuilder/logic';
import {
  appendStepOfKind,
  checkSteps,
  commitStep,
  initialSteps,
  isTransit,
  removeStepAt,
  resetStepAt,
} from '@/lib/sequenceBuilder/steps';
import type { ActionStep, ActionType, BuilderStep, SourceStep } from '@/lib/sequenceBuilder/types';
import { getChainDisplayName } from '@/lib/utils/chains';
import { formatToken } from '@/lib/utils/formatting';
import { SidePanel } from './canvas/SidePanel';
import { SummaryBar } from './SummaryBar';

const CANVAS_LAYOUT = 'min-w-0 flex-1';
const HEIGHT_LEFT_BY_DIALOG =
  'h-full min-h-[320px] sm:h-[clamp(320px,calc(88dvh-398px),540px)] lg:h-[clamp(320px,calc(88dvh-268px),540px)]';
const DOCKED_PANEL_QUERY = '(min-width: 1024px)';

const SequenceCanvas = dynamic(
  () => import('./canvas/SequenceCanvas').then((m) => m.SequenceCanvas),
  {
    ssr: false,
    loading: () => (
      <div className={`${CANVAS_LAYOUT} rounded-[28px] bg-floor-fern`} aria-hidden="true" />
    ),
  },
);

interface SequenceBuilderModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialPositionId?: string;
}

export function SequenceBuilderModal({ isOpen, ...props }: SequenceBuilderModalProps) {
  return isOpen ? <OpenSequenceBuilder {...props} /> : null;
}

function OpenSequenceBuilder({
  onClose,
  initialPositionId,
}: Omit<SequenceBuilderModalProps, 'isOpen'>) {
  const router = useRouter();
  const { positions } = usePositions();
  const { createPlan } = useSequencer();
  const { address } = useWallet();
  const [isExecuting, setIsExecuting] = useState(false);
  const [executeError, setExecuteError] = useState<string | null>(null);
  const isPanelDocked = useMediaQuery(DOCKED_PANEL_QUERY);
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const sheetRef = useRef<HTMLElement>(null);
  const sheetTriggerRef = useRef<HTMLButtonElement>(null);

  const [steps, setSteps] = useState<BuilderStep[]>(() =>
    initialSteps(positions, initialPositionId),
  );
  const [activeStepIndex, setActiveStepIndex] = useState(steps.length - 1);
  const [headingFocusCount, setHeadingFocusCount] = useState(0);
  const check = checkSteps(steps);

  useEffect(() => {
    if (isSheetOpen) sheetRef.current?.focus();
  }, [isSheetOpen]);

  const closeSheet = () => {
    flushSync(() => setIsSheetOpen(false));
    sheetTriggerRef.current?.focus();
  };

  const focusHeading = useCallback(() => setHeadingFocusCount((count) => count + 1), []);

  const revealPanel = useCallback(() => {
    if (!isPanelDocked) setIsSheetOpen(true);
  }, [isPanelDocked]);

  const handleStepFocus = useCallback(
    (idx: number) => {
      setActiveStepIndex(idx);
      revealPanel();
    },
    [revealPanel],
  );

  const handleFocusPalette = useCallback(() => {
    handleStepFocus(steps.length - 1);
    focusHeading();
  }, [steps.length, handleStepFocus, focusHeading]);

  const handleRemoveStep = useCallback(
    (idx: number) => {
      const next = removeStepAt(steps, idx);
      if (next === steps) return;
      setSteps(next);
      setActiveStepIndex((current) => (current >= idx ? next.length - 1 : current));
      focusHeading();
    },
    [steps, focusHeading],
  );

  const handleConfigure = (step: SourceStep | ActionStep) => {
    const next = commitStep(steps, activeStepIndex, step);
    setSteps(next);
    if (isTransit(step)) {
      setActiveStepIndex(next.length - 1);
      focusHeading();
    }
  };

  const handleAddAction = (action: ActionType) => {
    const next = appendStepOfKind(steps, action);
    if (next === steps) return;
    setSteps(next);
    setActiveStepIndex(next.length - 1);
    focusHeading();
  };

  const handleExecute = async () => {
    if (!check.ready) return;
    setIsExecuting(true);
    setExecuteError(null);

    try {
      const customPlan = buildSequencePlan(check.ready, address || DEMO_WALLET_ADDRESS, positions);
      const plan = await createPlan('custom', { customPlan });
      onClose();
      router.push(`/sequence/${plan.id}`);
    } catch (e) {
      console.error(e);
      setExecuteError(e instanceof Error ? e.message : 'Failed to execute sequence.');
    } finally {
      setIsExecuting(false);
    }
  };

  const sidePanel = (
    <SidePanel
      steps={steps}
      ready={check.ready}
      activeStepIndex={activeStepIndex}
      userPositions={positions}
      headingFocusCount={headingFocusCount}
      onFocusPalette={handleFocusPalette}
      onAddAction={handleAddAction}
      onConfigure={handleConfigure}
      onStepEdit={() => setSteps(resetStepAt(steps, activeStepIndex))}
    />
  );

  const sheetLabel =
    steps[activeStepIndex].kind === 'action-select' ? 'Add step' : 'Configure step';

  const loan = positions.find((p) => p.id === initialPositionId && p.positionType === 'borrow');

  return (
    <Modal
      isOpen
      onClose={onClose}
      subtitle={
        loan
          ? `You owe ${formatToken(loan.amount)} ${loan.asset} to ${getProtocolDisplayName(loan.protocol)} on ${getChainDisplayName(loan.chain)}.`
          : undefined
      }
      title={loan ? `Repay ${loan.asset} loan` : 'Build a sequence'}
      size="2xl"
      footer={
        <div className="flex flex-col gap-3">
          {executeError && <WarningBanner message={executeError} variant="error" />}
          <SummaryBar
            check={check}
            onCancel={onClose}
            onExecute={handleExecute}
            isExecuting={isExecuting}
          />
        </div>
      }
    >
      <div className={`relative flex flex-col gap-3 lg:flex-row lg:gap-7 ${HEIGHT_LEFT_BY_DIALOG}`}>
        <SequenceCanvas
          // React Flow sets `visibility` inline on its nodes, so hiding the canvas alone misses them.
          className={`${CANVAS_LAYOUT} ${isSheetOpen && !isPanelDocked ? 'invisible [&_*]:!invisible' : ''}`}
          steps={steps}
          activeStepIndex={activeStepIndex}
          onFocusStep={handleStepFocus}
          onRemoveStep={handleRemoveStep}
          onFocusPalette={handleFocusPalette}
          onAddAction={handleAddAction}
        />

        {isPanelDocked ? (
          <aside className="w-[344px] shrink-0">{sidePanel}</aside>
        ) : isSheetOpen ? (
          <section
            ref={sheetRef}
            tabIndex={-1}
            aria-label={`${sheetLabel} panel`}
            className="absolute inset-0 z-10 flex animate-[settle_0.22s_ease-out] flex-col bg-floor-wet focus:outline-none"
          >
            <button
              type="button"
              onClick={closeSheet}
              className="btn btn-quiet -ml-5 mb-1 self-start"
            >
              Back to canvas
            </button>
            <div className="min-h-0 flex-1">{sidePanel}</div>
          </section>
        ) : (
          <button
            ref={sheetTriggerRef}
            type="button"
            onClick={() => setIsSheetOpen(true)}
            className="btn btn-secondary shrink-0"
          >
            {sheetLabel}
          </button>
        )}
      </div>
    </Modal>
  );
}
