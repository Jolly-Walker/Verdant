'use client';

import { useEffect, useRef } from 'react';
import { MoveOutlook } from '@/components/execute/MoveOutlook';
import { activeStep, isPaletteOpen, PALETTE_METADATA } from '@/lib/sequenceBuilder/canvas';
import { movePayback } from '@/lib/sequenceBuilder/logic';
import type {
  ActionType,
  BuilderStep,
  DepositDestination,
  TokenState,
} from '@/lib/sequenceBuilder/types';
import { getChainDisplayName } from '@/lib/utils/chains';
import { formatToken } from '@/lib/utils/formatting';
import type { Position } from '@/types/position';
import type { BridgeId, ChainId } from '@/types/shared';
import { BridgeCard } from '../BridgeCard';
import { DepositCard } from '../DepositCard';
import { RepayAndWithdrawCard } from '../RepayAndWithdrawCard';
import { RepayCard } from '../RepayCard';
import { SourceCard } from '../SourceCard';
import { SwapCard } from '../SwapCard';
import { WithdrawCard } from '../WithdrawCard';
import { PalettePanel } from './PalettePanel';

export interface SidePanelProps {
  steps: BuilderStep[];
  activeStepIndex: number;
  userPositions: Position[];
  /**
   * Bumped by the parent whenever the control the user was on has just been
   * unmounted (a step added or removed, the palette pulled forward). Each bump
   * parks focus on this panel's heading instead of letting it fall to `<body>`
   * and restart the dialog's tab trap. `0` means "nothing happened yet".
   */
  focusNonce: number;
  onFocusPalette: () => void;
  onAddAction: (kind: ActionType) => void;
  onSourceSelect: (tokenOut: TokenState) => void;
  onDepositSelect: (destination: DepositDestination) => void;
  onRepaySelect: (targetPositionId: string) => void;
  onWithdrawConfirm: (tokenOut: TokenState) => void;
  onRepayAndWithdrawSelect: (targetPositionId: string, tokenOut: TokenState) => void;
  onBridgeSelect: (
    toChain: ChainId,
    bridgeId: BridgeId,
    feeUsd: number,
    tokenOut: TokenState,
  ) => void;
  onSwapSelect: (toToken: string, feeUsd: number, tokenOut: TokenState) => void;
  onStepEdit: () => void;
}

/** What the panel is about to do, said with the amount it acts on. */
function introduce(step: BuilderStep): { heading: string; line?: string } {
  if (step.kind === 'source') return { heading: 'Source of funds' };
  const { token, chain, amount } = step.tokenIn;
  const funds = `${formatToken(amount)} ${token}`;
  const place = getChainDisplayName(chain);
  const heading =
    step.kind === 'action-select' ? 'Add an action' : PALETTE_METADATA[step.kind].label;
  switch (step.kind) {
    case 'action-select':
      return { heading, line: `${funds} is on ${place}.` };
    case 'bridge':
      return { heading, line: `${funds} leaves ${place}.` };
    case 'swap':
      return { heading, line: `${funds} on ${place}, for another token.` };
    case 'deposit':
      return { heading, line: `Choose where ${funds} goes on ${place}.` };
    case 'repay':
    case 'repayAndWithdraw':
      return { heading, line: `Choose what ${funds} pays off on ${place}.` };
    case 'withdraw':
      return { heading, line: 'Funds in a protocol come out first.' };
  }
}

/**
 * Palette ⇄ config-form switcher. When the active step is the trailing
 * action-select the palette shows; otherwise the active step's per-kind card
 * is mounted. Forms never live on the canvas. Sits straight on the dialog's
 * floor, so it draws no ground of its own.
 */
export function SidePanel({
  steps,
  activeStepIndex,
  userPositions,
  focusNonce,
  onFocusPalette,
  onAddAction,
  onSourceSelect,
  onDepositSelect,
  onRepaySelect,
  onWithdrawConfirm,
  onRepayAndWithdrawSelect,
  onBridgeSelect,
  onSwapSelect,
  onStepEdit,
}: SidePanelProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focusNonce > 0) headingRef.current?.focus();
  }, [focusNonce]);

  const step = activeStep(steps, activeStepIndex);
  const { heading, line } = introduce(step);
  const earned = step.kind === 'deposit' ? movePayback(steps, userPositions) : null;
  // The palette is open behind a step the user navigated back to (or is still
  // typing into), so offer the way forward without stealing the form.
  const showContinue = step.kind !== 'action-select' && isPaletteOpen(steps);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <h3
        ref={headingRef}
        tabIndex={-1}
        className="font-display text-[22px] font-extrabold leading-tight focus:outline-none"
      >
        {heading}
      </h3>
      {line && <p className="mt-1 text-[15px] text-lichen-soft">{line}</p>}

      {/* Re-key on index so switching between two steps of the same kind
          remounts the card and re-seeds its internal state from the step. The
          side gutters give the options' hover and the focus rings room. */}
      <div
        key={activeStepIndex}
        className="-mx-3 mt-4 min-h-0 flex-1 overflow-y-auto px-3 pb-1 [scrollbar-width:thin]"
      >
        {step.kind === 'action-select' && (
          <PalettePanel
            tokenIn={step.tokenIn}
            userPositions={userPositions}
            onAddAction={onAddAction}
          />
        )}
        {step.kind === 'source' && (
          <SourceCard step={step} userPositions={userPositions} onSelect={onSourceSelect} />
        )}
        {step.kind === 'deposit' && (
          <div className="flex min-h-full flex-col justify-between gap-3">
            <DepositCard
              tokenIn={step.tokenIn}
              selectedDestination={step.destination.id ? step.destination : undefined}
              onSelect={onDepositSelect}
            />
            {earned && (
              // In view while the markets scroll, unless the screen is too short for both.
              <div className="-bottom-1 -mx-3 bg-floor-wet px-3 pt-2 pb-1 [@media(min-height:700px)]:sticky">
                <MoveOutlook dailyGainUsd={earned.dailyGainUsd} costUsd={earned.costUsd} stacked />
              </div>
            )}
          </div>
        )}
        {step.kind === 'repay' && (
          <RepayCard
            tokenIn={step.tokenIn}
            userPositions={userPositions}
            selectedPositionId={step.targetPositionId || undefined}
            onSelect={onRepaySelect}
          />
        )}
        {step.kind === 'repayAndWithdraw' && (
          <RepayAndWithdrawCard
            tokenIn={step.tokenIn}
            userPositions={userPositions}
            selectedPositionId={step.targetPositionId || undefined}
            onSelect={onRepayAndWithdrawSelect}
          />
        )}
        {step.kind === 'bridge' && (
          <BridgeCard
            tokenIn={step.tokenIn}
            selectedToChain={step.toChain || undefined}
            selectedBridgeId={step.bridgeId || undefined}
            onSelect={onBridgeSelect}
            onEdit={onStepEdit}
          />
        )}
        {step.kind === 'swap' && (
          <SwapCard
            tokenIn={step.tokenIn}
            userPositions={userPositions}
            selectedToToken={step.toToken || undefined}
            onSelect={onSwapSelect}
            onEdit={onStepEdit}
          />
        )}
        {step.kind === 'withdraw' && (
          <WithdrawCard
            tokenIn={step.tokenIn}
            position={userPositions.find((p) => p.id === step.sourcePositionId)}
            onConfirm={onWithdrawConfirm}
          />
        )}
      </div>

      {showContinue && (
        <button type="button" onClick={onFocusPalette} className="btn btn-primary mt-3 w-full">
          Choose next action
        </button>
      )}
    </div>
  );
}
