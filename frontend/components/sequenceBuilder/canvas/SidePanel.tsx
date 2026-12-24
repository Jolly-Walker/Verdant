'use client';

import { useEffect, useRef } from 'react';
import { MoveOutlook } from '@/components/execute/MoveOutlook';
import { movePayback } from '@/lib/sequenceBuilder/logic';
import { PALETTE_METADATA } from '@/lib/sequenceBuilder/palette';
import { actionOf, formatTokenAmount, isPaletteOpen } from '@/lib/sequenceBuilder/steps';
import type {
  ActionStep,
  ActionType,
  BuilderStep,
  ReadySequence,
  SourceStep,
} from '@/lib/sequenceBuilder/types';
import { getChainDisplayName } from '@/lib/utils/chains';
import type { Position } from '@/types/position';
import { BridgeCard } from '../BridgeCard';
import { DepositCard } from '../DepositCard';
import { RepayAndWithdrawCard } from '../RepayAndWithdrawCard';
import { RepayCard } from '../RepayCard';
import { SourceCard } from '../SourceCard';
import { SwapCard } from '../SwapCard';
import { WithdrawCard } from '../WithdrawCard';
import { PalettePanel } from './PalettePanel';

interface SidePanelProps {
  steps: BuilderStep[];
  ready: ReadySequence | null;
  activeStepIndex: number;
  userPositions: Position[];
  /** Each increase moves focus to the heading. */
  headingFocusCount: number;
  onFocusPalette: () => void;
  onAddAction: (kind: ActionType) => void;
  onConfigure: (step: SourceStep | ActionStep) => void;
  onStepEdit: () => void;
}

function introduce(step: BuilderStep): { heading: string; line?: string } {
  if (step.kind === 'source') return { heading: 'Source of funds' };
  const funds = formatTokenAmount(step.tokenIn);
  const place = getChainDisplayName(step.tokenIn.chain);
  if (step.kind === 'action-select') {
    return { heading: 'Add an action', line: `${funds} is on ${place}.` };
  }
  const action = actionOf(step);
  const heading = PALETTE_METADATA[action].label;
  switch (action) {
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

type StepFormProps = Pick<
  SidePanelProps,
  'userPositions' | 'onAddAction' | 'onConfigure' | 'onStepEdit'
> & { step: BuilderStep };

function StepForm({ step, userPositions, onAddAction, onConfigure, onStepEdit }: StepFormProps) {
  if (step.kind === 'source') {
    return (
      <SourceCard
        source={step.tokenOut}
        userPositions={userPositions}
        onSelect={(tokenOut) => onConfigure({ kind: 'source', tokenOut })}
      />
    );
  }

  const { tokenIn } = step;
  if (step.kind === 'action-select') {
    return (
      <PalettePanel tokenIn={tokenIn} userPositions={userPositions} onAddAction={onAddAction} />
    );
  }

  switch (actionOf(step)) {
    case 'deposit':
      return (
        <DepositCard
          tokenIn={tokenIn}
          selectedDestination={step.kind === 'deposit' ? step.destination : undefined}
          onSelect={(destination) => onConfigure({ kind: 'deposit', tokenIn, destination })}
        />
      );
    case 'repay':
      return (
        <RepayCard
          tokenIn={tokenIn}
          userPositions={userPositions}
          selectedPositionId={step.kind === 'repay' ? step.targetPositionId : undefined}
          onSelect={(targetPositionId) => onConfigure({ kind: 'repay', tokenIn, targetPositionId })}
        />
      );
    case 'repayAndWithdraw':
      return (
        <RepayAndWithdrawCard
          tokenIn={tokenIn}
          userPositions={userPositions}
          selectedPositionId={step.kind === 'repayAndWithdraw' ? step.targetPositionId : undefined}
          onSelect={(targetPositionId, tokenOut) =>
            onConfigure({ kind: 'repayAndWithdraw', tokenIn, targetPositionId, tokenOut })
          }
        />
      );
    case 'bridge':
      return (
        <BridgeCard
          tokenIn={tokenIn}
          selectedToChain={step.kind === 'bridge' ? step.tokenOut.chain : undefined}
          selectedBridgeId={step.kind === 'bridge' ? step.bridgeId : undefined}
          onSelect={(bridgeId, feeUsd, tokenOut) =>
            onConfigure({ kind: 'bridge', tokenIn, bridgeId, feeUsd, tokenOut })
          }
          onEdit={onStepEdit}
        />
      );
    case 'swap':
      return (
        <SwapCard
          tokenIn={tokenIn}
          userPositions={userPositions}
          selectedToToken={step.kind === 'swap' ? step.tokenOut.token : undefined}
          onSelect={(feeUsd, tokenOut) => onConfigure({ kind: 'swap', tokenIn, feeUsd, tokenOut })}
          onEdit={onStepEdit}
        />
      );
    case 'withdraw':
      return (
        <WithdrawCard
          tokenIn={tokenIn}
          position={userPositions.find((p) => p.id === tokenIn.sourcePositionId)}
          onConfirm={(tokenOut) => onConfigure({ kind: 'withdraw', tokenIn, tokenOut })}
        />
      );
  }
}

export function SidePanel({
  steps,
  ready,
  activeStepIndex,
  userPositions,
  headingFocusCount,
  onFocusPalette,
  ...formProps
}: SidePanelProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (headingFocusCount > 0) headingRef.current?.focus();
  }, [headingFocusCount]);

  const step = steps[activeStepIndex];
  const { heading, line } = introduce(step);
  const payback = step.kind === 'deposit' && ready ? movePayback(ready, userPositions) : null;
  const canContinue = step.kind !== 'action-select' && isPaletteOpen(steps);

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

      <div
        key={activeStepIndex}
        className="-mx-3 mt-4 min-h-0 flex-1 overflow-y-auto px-3 pb-1 [scrollbar-width:thin]"
      >
        <StepForm step={step} userPositions={userPositions} {...formProps} />
      </div>

      <div aria-live="polite" className="max-sm:[@media(max-height:699px)]:hidden">
        {payback && (
          <div className="pt-3">
            <MoveOutlook {...payback} stacked />
          </div>
        )}
      </div>

      {canContinue && (
        <button type="button" onClick={onFocusPalette} className="btn btn-primary mt-3 w-full">
          Choose next action
        </button>
      )}
    </div>
  );
}
