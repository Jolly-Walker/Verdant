'use client';

import { useState } from 'react';
import { getProtocolDisplayName } from '@/lib/plugins/protocols/metadata';
import { positionToken } from '@/lib/sequenceBuilder/canvas';
import type { TokenState } from '@/lib/sequenceBuilder/types';
import { readHeldLoan } from '@/lib/sequencer/loanSafety';
import { getChainDisplayName } from '@/lib/utils/chains';
import { formatToken, formatUsd } from '@/lib/utils/formatting';
import type { Position } from '@/types/position';
import type { ProtocolId } from '@/types/shared';

interface RepayAndWithdrawCardProps {
  tokenIn: TokenState;
  userPositions: Position[];
  selectedPositionId?: string;
  isActive: boolean;
  onSelect: (positionId: string, tokenOut: TokenState) => void;
  onFocus: () => void;
}

export function RepayAndWithdrawCard({
  tokenIn,
  userPositions,
  selectedPositionId,
  isActive,
  onSelect,
  onFocus,
}: RepayAndWithdrawCardProps) {
  const matchingBorrows = userPositions.filter(
    (p) => p.positionType === 'borrow' && p.chain === tokenIn.chain && p.asset === tokenIn.token,
  );

  const [selectedId, setSelectedId] = useState<string | null>(selectedPositionId || null);

  const getCollateralPosition = (borrowPos: Position) => {
    const potentialCollaterals = userPositions.filter(
      (p) =>
        p.chain === borrowPos.chain &&
        p.protocol === borrowPos.protocol &&
        p.positionType === 'supply',
    );
    return potentialCollaterals.length > 0
      ? [...potentialCollaterals].sort((a, b) => b.amountUsd - a.amountUsd)[0]
      : undefined;
  };

  /** The collateral this repayment frees: all of it once the loan is cleared, else what is safe. */
  const getFreed = (borrowPos: Position): TokenState | undefined => {
    const collateral = getCollateralPosition(borrowPos);
    if (!collateral) return undefined;
    const loan = readHeldLoan(userPositions, {
      protocol: borrowPos.protocol as ProtocolId,
      chain: borrowPos.chain,
      borrowAsset: borrowPos.asset,
      collateralAsset: collateral.asset,
    });
    return {
      ...positionToken(collateral, loan.maxSafeWithdraw(tokenIn.amount)),
      positionType: 'wallet', // this step already withdraws it
    };
  };

  const handleRowClick = (pos: Position, freed: TokenState) => {
    setSelectedId(pos.id);
    onSelect(pos.id, freed);
  };

  const selectedPosition = userPositions.find((p) => p.id === selectedPositionId);
  const selectedFreed = selectedPosition && getFreed(selectedPosition);

  // Complete (read-only) view
  if (!isActive && selectedPosition) {
    return (
      <button
        type="button"
        onClick={onFocus}
        className="w-56 min-h-48 text-left bg-verdant-paper border border-verdant-rule rounded-xl p-4 cursor-pointer hover:border-verdant-moss transition-all flex flex-col justify-between"
      >
        <div>
          <div className="fl-eyebrow mb-2">REPAY & WITHDRAW</div>
          <div className="font-semibold text-verdant-text-primary text-sm leading-snug">
            {getProtocolDisplayName(selectedPosition.protocol)} {selectedPosition.asset} debt ·{' '}
            <span className="font-mono">{formatUsd(selectedPosition.amountUsd)}</span>
          </div>
        </div>
        <div className="mt-4 pt-2 border-t border-verdant-rule">
          {selectedFreed ? (
            <div className="text-xs text-verdant-text-primary">
              → Frees:{' '}
              <span className="font-mono font-semibold">
                {formatToken(selectedFreed.amount)} {selectedFreed.token}
              </span>{' '}
              <span className="text-verdant-text-muted">
                ({formatUsd(selectedFreed.amountUsd)})
              </span>
            </div>
          ) : (
            <div className="text-xs text-verdant-loss">
              Collateral position not found — proceed manually.
            </div>
          )}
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
            const freed = getFreed(pos);
            const canWithdraw = freed !== undefined && freed.amount > 0;
            return (
              <button
                type="button"
                key={pos.id}
                disabled={!canWithdraw}
                onClick={() => freed && handleRowClick(pos, freed)}
                className={`w-full text-left p-2 rounded text-xs cursor-pointer border transition-colors disabled:cursor-not-allowed ${
                  isSel
                    ? 'bg-verdant-moss/10 border-verdant-moss border-l-2'
                    : 'border-verdant-rule hover:bg-verdant-paper'
                }`}
              >
                <div className="font-medium text-verdant-text-primary leading-snug">
                  {getProtocolDisplayName(pos.protocol)} — {pos.asset} Debt
                </div>
                <div className="flex items-center justify-between mt-1 text-[10px]">
                  <span className="text-verdant-text-muted">{getChainDisplayName(pos.chain)}</span>
                  <span className="font-mono font-semibold text-verdant-loss">
                    {formatUsd(pos.amountUsd)}
                  </span>
                </div>
                <div
                  className={`mt-1 text-[11px] ${canWithdraw ? 'text-verdant-profit' : 'text-verdant-text-muted'}`}
                >
                  {canWithdraw
                    ? `Frees ${formatToken(freed.amount)} ${freed.token}`
                    : freed
                      ? 'Repay more to free any collateral safely.'
                      : 'No collateral found for this loan.'}
                </div>
              </button>
            );
          })}

          {matchingBorrows.length === 0 && (
            <div className="text-xs text-verdant-text-muted text-center py-6">
              No matching debt positions on {getChainDisplayName(tokenIn.chain)}.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
