'use client';

import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { WarningBanner } from '@/components/ui/WarningBanner';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { usePositions } from '@/hooks/usePositions';
import { useSequencer } from '@/hooks/useSequencer';
import { useWallet } from '@/hooks/useWallet';
import { DEMO_WALLET_ADDRESS } from '@/lib/demo/wallet';
import { getProtocolDisplayName } from '@/lib/plugins/protocols/metadata';
import {
  activeStep,
  appendStepOfKind,
  canSubmit,
  commitStep,
  initialSteps,
  removeStepAt,
  replaceStepAt,
  resetStepAt,
} from '@/lib/sequenceBuilder/canvas';
import { builderStepsToSequencePlan } from '@/lib/sequenceBuilder/logic';
import type {
  ActionType,
  BuilderStep,
  DepositDestination,
  TokenState,
} from '@/lib/sequenceBuilder/types';
import { getChainDisplayName } from '@/lib/utils/chains';
import { formatToken } from '@/lib/utils/formatting';
import type { BridgeId, ChainId } from '@/types/shared';
import { SidePanel } from './canvas/SidePanel';
import { SummaryBar } from './SummaryBar';

// `@xyflow/react` is ~90 KB gzipped and only the open builder needs it; the
// dashboard mounts this modal (closed) on every load, so the canvas chunk is
// split out and fetched the first time the modal actually renders. The
// placeholder is the canvas' own bare ground, so nothing jumps or flashes.
const CANVAS_LAYOUT = 'min-w-0 flex-1';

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

/** Tailwind's `lg` breakpoint — above it the side panel is permanently docked. */
const DESKTOP_QUERY = '(min-width: 1024px)';

/** Mounted only while open, so every open starts from fresh state. */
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
  // Below `lg` the side panel lives in an overlay sheet opened by a button
  // under the canvas, rendered *instead of* the docked aside, never alongside it, so
  // only one SourceCard / PalettePanel state ever exists.
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const sheetRef = useRef<HTMLElement>(null);
  const sheetTriggerRef = useRef<HTMLButtonElement>(null);
  const wasSheetOpen = useRef(false);

  const [steps, setSteps] = useState<BuilderStep[]>(() =>
    initialSteps(positions, initialPositionId),
  );
  const [activeStepIndex, setActiveStepIndex] = useState<number>(steps.length - 1);
  // Bumped whenever the control the user was on is about to unmount; SidePanel
  // parks focus on its heading so keyboard focus never falls back to <body>.
  const [panelFocusNonce, setPanelFocusNonce] = useState(0);

  // Sheet focus: in on open, back to the trigger on close (the trigger only
  // re-mounts on the closing render, so restoring has to happen in an effect).
  useEffect(() => {
    if (isSheetOpen) sheetRef.current?.focus();
    else if (wasSheetOpen.current) sheetTriggerRef.current?.focus();
    wasSheetOpen.current = isSheetOpen;
  }, [isSheetOpen]);

  // Stable identities: these ride inside React Flow node data, so the canvas'
  // node-graph memo re-derives only when the graph really changed and not on
  // unrelated re-renders (opening the mobile sheet, an execute error landing).
  const handleStepFocus = useCallback(
    (idx: number) => {
      setActiveStepIndex(idx);
      // Below `lg` the SidePanel is not mounted until the sheet opens, so
      // without this a node tap changes nothing the user can see.
      if (!isDesktop) setIsSheetOpen(true);
    },
    [isDesktop],
  );

  const handleFocusPalette = useCallback(() => {
    setActiveStepIndex(steps.length - 1);
    setPanelFocusNonce((n) => n + 1);
    if (!isDesktop) setIsSheetOpen(true);
  }, [steps.length, isDesktop]);

  const handleRemoveStep = useCallback(
    (idx: number) => {
      const next = removeStepAt(steps, idx);
      if (next === steps) return;
      setSteps(next);
      // Focus follows the new tail when the removed step was at/before focus;
      // an earlier step still under review keeps its form.
      setActiveStepIndex((current) => (current >= idx ? next.length - 1 : current));
      // The "x" that was just activated has unmounted with its own node.
      setPanelFocusNonce((n) => n + 1);
    },
    [steps],
  );

  // Commits the active step, reopens the palette on its output token, and
  // advances focus to it.
  const commitStepAndAdvance = (updatedStep: BuilderStep) => {
    const updated = commitStep(steps, activeStepIndex, updatedStep);
    setSteps(updated);
    setActiveStepIndex(updated.length - 1);
    // The confirm button the user just pressed unmounts with its config card.
    setPanelFocusNonce((n) => n + 1);
  };

  // Step event handlers
  // SourceCard emits on every valid keystroke, so focus deliberately stays on
  // the root while it is being edited (advancing would unmount the form
  // mid-typing). The root's "+" port / the panel's "Choose next action" CTA
  // move focus to the palette.
  const handleSourceSelect = (tokenOut: TokenState) => {
    setSteps(commitStep([], 0, { kind: 'source', tokenOut }));
  };

  const handleActionSelect = (action: ActionType) => {
    const next = appendStepOfKind(steps, action);
    if (next === steps) return;
    setSteps(next);
    setActiveStepIndex(next.length - 1);
    // The palette row that was just activated unmounts with the palette.
    setPanelFocusNonce((n) => n + 1);
  };

  const handleDepositSelect = (destination: DepositDestination) => {
    const currentStep = steps[activeStepIndex];
    if (currentStep.kind !== 'deposit') return;

    setSteps(replaceStepAt(steps, activeStepIndex, { ...currentStep, destination }));
  };

  const handleRepaySelect = (targetPositionId: string) => {
    const currentStep = steps[activeStepIndex];
    if (currentStep.kind !== 'repay') return;

    setSteps(replaceStepAt(steps, activeStepIndex, { ...currentStep, targetPositionId }));
  };

  const handleWithdrawConfirm = (tokenOut: TokenState) => {
    const currentStep = steps[activeStepIndex];
    if (currentStep.kind !== 'withdraw') return;

    commitStepAndAdvance({ ...currentStep, tokenOut });
  };

  const handleRepayAndWithdrawSelect = (targetPositionId: string, tokenOut: TokenState) => {
    const currentStep = steps[activeStepIndex];
    if (currentStep.kind !== 'repayAndWithdraw') return;

    commitStepAndAdvance({ ...currentStep, targetPositionId, tokenOut });
  };

  const handleBridgeSelect = (
    toChain: ChainId,
    bridgeId: BridgeId,
    feeUsd: number,
    tokenOut: TokenState,
  ) => {
    const currentStep = steps[activeStepIndex];
    if (currentStep.kind !== 'bridge') return;

    commitStepAndAdvance({ ...currentStep, toChain, bridgeId, feeUsd, tokenOut });
  };

  const handleSwapSelect = (toToken: string, feeUsd: number, tokenOut: TokenState) => {
    const currentStep = steps[activeStepIndex];
    if (currentStep.kind !== 'swap') return;

    commitStepAndAdvance({ ...currentStep, toToken, feeUsd, tokenOut });
  };

  const handleStepEdit = () => setSteps(resetStepAt(steps, activeStepIndex));

  const handleExecute = async () => {
    if (!canSubmit(steps)) return;
    setIsExecuting(true);
    setExecuteError(null);

    try {
      const activeAddress = address || DEMO_WALLET_ADDRESS;
      const customPlan = builderStepsToSequencePlan(steps, activeAddress, positions);

      const plan = await createPlan('custom', { customPlan });
      onClose();
      router.push(`/sequence/${plan.id}`);
    } catch (e) {
      console.error(e);
      // createPlan throws an Error carrying the server's message — surface it.
      setExecuteError(e instanceof Error ? e.message : 'Failed to execute sequence.');
    } finally {
      setIsExecuting(false);
    }
  };

  const sidePanel = (
    <SidePanel
      steps={steps}
      activeStepIndex={activeStepIndex}
      userPositions={positions}
      focusNonce={panelFocusNonce}
      onFocusPalette={handleFocusPalette}
      onAddAction={handleActionSelect}
      onSourceSelect={handleSourceSelect}
      onDepositSelect={handleDepositSelect}
      onRepaySelect={handleRepaySelect}
      onWithdrawConfirm={handleWithdrawConfirm}
      onRepayAndWithdrawSelect={handleRepayAndWithdrawSelect}
      onBridgeSelect={handleBridgeSelect}
      onSwapSelect={handleSwapSelect}
      onStepEdit={handleStepEdit}
    />
  );

  // Same step SidePanel resolves to pick palette-vs-form.
  const paletteMode = activeStep(steps, activeStepIndex).kind === 'action-select';
  const sheetLabel = paletteMode ? 'Add step' : 'Configure step';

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
            steps={steps}
            onCancel={onClose}
            onExecute={handleExecute}
            isExecuting={isExecuting}
          />
        </div>
      }
    >
      {/* The subtracted height is the dialog's header, footer and padding, so from `sm` up
          the row ends above the footer, which stacks below `lg`. On a phone the dialog is
          the screen, so the row fills it. */}
      <div className="relative flex h-full min-h-[320px] flex-col gap-3 sm:h-[clamp(320px,calc(88dvh-370px),540px)] lg:h-[clamp(320px,calc(88dvh-268px),540px)] lg:flex-row lg:gap-7">
        <SequenceCanvas
          // Behind the sheet it must not hold tab stops. React Flow sets `visibility`
          // inline on its nodes, so they need telling separately.
          className={`${CANVAS_LAYOUT} ${isSheetOpen && !isDesktop ? 'invisible [&_*]:!invisible' : ''}`}
          steps={steps}
          activeStepIndex={activeStepIndex}
          onFocusStep={handleStepFocus}
          onRemoveStep={handleRemoveStep}
          onFocusPalette={handleFocusPalette}
          onAddAction={handleActionSelect}
        />

        {/* Persistent side panel from `lg` up; below it, a trigger under the canvas and
            an overlay sheet hosting the one and only SidePanel instance. */}
        {isDesktop ? (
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
              onClick={() => setIsSheetOpen(false)}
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
