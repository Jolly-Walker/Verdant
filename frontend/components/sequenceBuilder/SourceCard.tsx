'use client';

import type React from 'react';
import { useId, useState } from 'react';
import { FieldError } from '@/components/ui/FieldError';
import { getVenueName } from '@/lib/plugins/protocols/metadata';
import { positionToken } from '@/lib/sequenceBuilder/steps';
import type { TokenState } from '@/lib/sequenceBuilder/types';
import { getChainDisplayName } from '@/lib/utils/chains';
import { formatToken, formatUsd } from '@/lib/utils/formatting';
import type { Position } from '@/types/position';
import { Option, Options } from './Option';

interface SourceCardProps {
  source: TokenState | null;
  userPositions: Position[];
  onSelect: (tokenOut: TokenState) => void;
}

function isHeldAs(source: TokenState | null, pos: Position): boolean {
  if (!source) return false;
  if (source.sourcePositionId) return pos.id === source.sourcePositionId;
  return pos.positionType === 'wallet' && pos.asset === source.token && pos.chain === source.chain;
}

export function SourceCard({ source, userPositions, onSelect }: SourceCardProps) {
  const [amountStr, setAmountStr] = useState(
    source && source.amount > 0 ? source.amount.toString() : '',
  );
  const walletPositions = userPositions.filter((p) => p.positionType === 'wallet');
  const supplyPositions = userPositions.filter((p) => p.positionType === 'supply');
  const selectedPosition = userPositions.find((p) => isHeldAs(source, p));

  const selectAll = (pos: Position) => {
    setAmountStr(pos.amount.toString());
    onSelect(positionToken(pos));
  };

  const handleAmountChange = (e: React.ChangeEvent<HTMLInputElement>, held: Position) => {
    const text = e.target.value;
    if (!/^\d*\.?\d*$/.test(text)) return;
    setAmountStr(text);
    const typed = Number.parseFloat(text);
    const usable = typed > 0 && typed <= held.amount ? typed : 0;
    onSelect(positionToken(held, usable));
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
                chosen={isHeldAs(source, pos)}
                onChoose={() => selectAll(pos)}
                name={pos.asset}
                detail={`${getVenueName(pos)}, ${getChainDisplayName(pos.chain)}`}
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
                chosen={isHeldAs(source, pos)}
                onChoose={() => selectAll(pos)}
                name={pos.asset}
                detail={getChainDisplayName(pos.chain)}
                value={formatUsd(pos.amountUsd)}
              />
            ))}
          </Options>
        )}
      </div>

      {selectedPosition && (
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
              onChange={(e) => handleAmountChange(e, selectedPosition)}
              placeholder="0.0"
              aria-invalid={isOverBalance || undefined}
              aria-describedby={isOverBalance ? errorId : undefined}
              className="field-input pr-16"
            />
            <button
              type="button"
              onClick={() => selectAll(selectedPosition)}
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
