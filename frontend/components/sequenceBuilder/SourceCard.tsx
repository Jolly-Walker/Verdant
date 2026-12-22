'use client';

import type React from 'react';
import { useEffect, useId, useState } from 'react';
import { FieldError } from '@/components/ui/FieldError';
import { getProtocolDisplayName } from '@/lib/plugins/protocols/metadata';
import { positionToken } from '@/lib/sequenceBuilder/canvas';
import type { BuilderStep, TokenState } from '@/lib/sequenceBuilder/types';
import { getChainDisplayName } from '@/lib/utils/chains';
import { formatToken, formatUsd } from '@/lib/utils/formatting';
import type { Position } from '@/types/position';
import { Option, Options } from './Option';

interface SourceCardProps {
  step: BuilderStep & { kind: 'source' };
  userPositions: Position[];
  onSelect: (tokenOut: TokenState) => void;
}

export function SourceCard({ step, userPositions, onSelect }: SourceCardProps) {
  const [selectedPositionId, setSelectedPositionId] = useState<string | null>(
    step.tokenOut.sourcePositionId ||
      (step.tokenOut.positionType === 'wallet'
        ? `wallet-${step.tokenOut.token}-${step.tokenOut.chain}`
        : null),
  );
  const [amountStr, setAmountStr] = useState<string>(
    step.tokenOut.amount > 0 ? step.tokenOut.amount.toString() : '',
  );

  // Filter positions
  const walletPositions = userPositions.filter((p) => p.positionType === 'wallet');
  const supplyPositions = userPositions.filter((p) => p.positionType === 'supply');

  // Find currently selected position
  const selectedPosition = userPositions.find((p) => {
    if (p.positionType === 'wallet') {
      return `wallet-${p.asset}-${p.chain}` === selectedPositionId;
    }
    return p.id === selectedPositionId;
  });

  // Synchronize internal state with step prop changes (e.g. pre-seeding).
  // Keyed on the token's fields, not the `step` object: the parent emits a
  // fresh step on every valid keystroke, and re-running on identity would
  // write `amount.toString()` back over what the user is typing.
  const { amount, sourcePositionId, positionType, token, chain } = step.tokenOut;
  useEffect(() => {
    if (amount > 0) {
      // Re-seed only when the box really holds a different number: a trailing
      // separator or leading dot ("55.", ".5") parses to the same amount and
      // must survive mid-typing.
      setAmountStr((current) =>
        Number.parseFloat(current) === amount ? current : amount.toString(),
      );
    }
    if (sourcePositionId) {
      setSelectedPositionId(sourcePositionId);
    } else if (positionType === 'wallet' && token) {
      setSelectedPositionId(`wallet-${token}-${chain}`);
    }
  }, [amount, sourcePositionId, positionType, token, chain]);

  const handlePositionClick = (pos: Position) => {
    setSelectedPositionId(
      pos.positionType === 'wallet' ? `wallet-${pos.asset}-${pos.chain}` : pos.id,
    );
    // Default to max amount
    setAmountStr(pos.amount.toString());
    onSelect(positionToken(pos));
  };

  const handleAmountChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    // allow decimal string
    if (!/^\d*\.?\d*$/.test(val)) return;
    setAmountStr(val);
    if (selectedPosition) {
      // An empty or over-balance box emits 0, which blocks the sequence: keeping
      // the last valid amount would execute a number the user no longer sees.
      const typed = Number.parseFloat(val);
      const isValid = typed > 0 && typed <= selectedPosition.amount;
      onSelect(positionToken(selectedPosition, isValid ? typed : 0));
    }
  };

  const isOverBalance =
    selectedPosition !== undefined && Number.parseFloat(amountStr) > selectedPosition.amount;

  const amountId = useId();
  const errorId = useId();

  return (
    <div className="flex min-h-full flex-col justify-between gap-3">
      <div className="space-y-3">
        {supplyPositions.length > 0 && (
          <Options label="Supplied">
            {supplyPositions.map((pos) => (
              <Option
                key={pos.id}
                chosen={pos.id === selectedPositionId}
                onChoose={() => handlePositionClick(pos)}
                name={pos.asset}
                detail={`${getProtocolDisplayName(pos.protocol)}, ${getChainDisplayName(pos.chain)}`}
                value={formatUsd(pos.amountUsd)}
              />
            ))}
          </Options>
        )}
        {walletPositions.length > 0 && (
          <Options label="In your wallet">
            {walletPositions.map((pos) => (
              <Option
                key={pos.id}
                chosen={`wallet-${pos.asset}-${pos.chain}` === selectedPositionId}
                onChoose={() => handlePositionClick(pos)}
                name={pos.asset}
                detail={getChainDisplayName(pos.chain)}
                value={formatUsd(pos.amountUsd)}
              />
            ))}
          </Options>
        )}
      </div>

      {selectedPosition && (
        // Down over the panel's own bottom padding, or the list shows through under it.
        <div className="sticky -bottom-1 bg-floor-wet pt-2 pb-1">
          <div className="flex items-baseline justify-between gap-3">
            <label htmlFor={amountId} className="field-label">
              Amount in {selectedPosition.asset}
            </label>
            <span className="text-sm text-lichen-soft">
              You hold {formatToken(selectedPosition.amount)}
            </span>
          </div>
          <div className="relative">
            <input
              id={amountId}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={amountStr}
              onChange={handleAmountChange}
              placeholder="0.0"
              aria-invalid={isOverBalance || undefined}
              aria-describedby={isOverBalance ? errorId : undefined}
              className="field-input pr-16"
            />
            <button
              type="button"
              onClick={() => handlePositionClick(selectedPosition)}
              className="btn btn-quiet absolute inset-y-0 right-0 px-4"
            >
              Max
            </button>
          </div>
          {isOverBalance && (
            <FieldError id={errorId}>More than you hold. Lower the amount to continue.</FieldError>
          )}
        </div>
      )}
    </div>
  );
}
