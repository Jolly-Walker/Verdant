'use client';

import { useState } from 'react';
import { getProtocolDisplayName } from '@/lib/plugins/protocols/metadata';
import type { TokenState } from '@/lib/sequenceBuilder/types';
import { getChainDisplayName } from '@/lib/utils/chains';
import { formatPercent, formatUsd } from '@/lib/utils/formatting';
import type { Position } from '@/types/position';

interface RepayCardProps {
  tokenIn: TokenState;
  userPositions: Position[];
  selectedPositionId?: string;
  isActive: boolean;
  onSelect: (positionId: string) => void;
  onFocus: () => void;
}

export function RepayCard({
  tokenIn,
  userPositions,
  selectedPositionId,
  isActive,
  onSelect,
  onFocus,
}: RepayCardProps) {
  const matchingBorrows = userPositions.filter(
    (p) => p.positionType === 'borrow' && p.chain === tokenIn.chain && p.asset === tokenIn.token,
  );

  const [selectedId, setSelectedId] = useState<string | null>(selectedPositionId || null);

  const handleRowClick = (pos: Position) => {
    setSelectedId(pos.id);
    onSelect(pos.id);
  };

  const selectedPosition = userPositions.find((p) => p.id === selectedPositionId);

  // Complete (read-only) view
  if (!isActive && selectedPosition) {
    return (
      <button
        type="button"
        onClick={onFocus}
        className="w-56 min-h-48 text-left bg-floor-bank/40 border border-floor-step rounded-xl p-4 cursor-pointer hover:border-lichen transition-all flex flex-col justify-between"
      >
        <div>
          <div className="text-sm text-lichen-soft mb-2">Repay</div>
          <div className="font-semibold text-lichen text-sm leading-snug">
            {getProtocolDisplayName(selectedPosition.protocol)} — {selectedPosition.asset} Debt
          </div>
          <div className="text-sm text-lichen-soft mt-1">
            {getChainDisplayName(selectedPosition.chain)} ·{' '}
            <span className="text-primrose font-semibold">
              {formatPercent(selectedPosition.currentApy || selectedPosition.borrowApy || 0)} APY
            </span>
          </div>
        </div>
        <div className="mt-4 pt-2 border-t border-floor-step text-sm text-primrose font-semibold">
          {formatUsd(selectedPosition.amountUsd)} owed
        </div>
      </button>
    );
  }

  return (
    <div className="flex h-full w-full flex-col">
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1 scrollbar-thin">
          {matchingBorrows.map((pos) => {
            const isSel = pos.id === selectedId;
            return (
              <button
                type="button"
                key={pos.id}
                onClick={() => handleRowClick(pos)}
                className={`w-full text-left p-2 rounded text-sm cursor-pointer border transition-colors ${
                  isSel
                    ? 'bg-floor-step/50 border-lichen border-l-2'
                    : 'border-floor-step hover:bg-floor-step/50'
                }`}
              >
                <div className="font-medium text-lichen leading-snug">
                  {getProtocolDisplayName(pos.protocol)} — {pos.asset} Debt
                </div>
                <div className="flex items-center justify-between mt-1 text-sm">
                  <span className="text-lichen-soft">{getChainDisplayName(pos.chain)}</span>
                  <span className="font-semibold text-primrose">{formatUsd(pos.amountUsd)}</span>
                </div>
                <div className="text-sm text-lichen-soft mt-0.5">
                  {formatPercent(pos.currentApy || pos.borrowApy || 0)} borrow APY
                </div>
              </button>
            );
          })}

          {matchingBorrows.length === 0 && (
            <div className="text-sm text-lichen-soft text-center py-6">
              No matching debt positions on {getChainDisplayName(tokenIn.chain)}.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
