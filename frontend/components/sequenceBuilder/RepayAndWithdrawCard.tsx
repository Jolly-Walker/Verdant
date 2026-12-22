'use client';

import { getProtocolDisplayName } from '@/lib/plugins/protocols/metadata';
import { positionToken } from '@/lib/sequenceBuilder/canvas';
import type { TokenState } from '@/lib/sequenceBuilder/types';
import { readHeldLoan } from '@/lib/sequencer/loanSafety';
import { getChainDisplayName } from '@/lib/utils/chains';
import { formatToken, formatUsd } from '@/lib/utils/formatting';
import type { Position } from '@/types/position';
import type { ProtocolId } from '@/types/shared';
import { Option, Options } from './Option';

interface RepayAndWithdrawCardProps {
  tokenIn: TokenState;
  userPositions: Position[];
  selectedPositionId?: string;
  onSelect: (positionId: string, tokenOut: TokenState) => void;
}

export function RepayAndWithdrawCard({
  tokenIn,
  userPositions,
  selectedPositionId,
  onSelect,
}: RepayAndWithdrawCardProps) {
  const matchingBorrows = userPositions.filter(
    (p) => p.positionType === 'borrow' && p.chain === tokenIn.chain && p.asset === tokenIn.token,
  );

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

  if (matchingBorrows.length === 0) {
    return (
      <p className="text-lichen-soft">
        You owe no {tokenIn.token} on {getChainDisplayName(tokenIn.chain)}.
      </p>
    );
  }

  return (
    <Options>
      {matchingBorrows.map((pos) => {
        const freed = getFreed(pos);
        const canWithdraw = freed !== undefined && freed.amount > 0;
        return (
          <Option
            key={pos.id}
            chosen={pos.id === selectedPositionId}
            disabled={!canWithdraw}
            onChoose={() => freed && onSelect(pos.id, freed)}
            name={getProtocolDisplayName(pos.protocol)}
            detail={`${pos.asset} debt`}
            value={formatUsd(pos.amountUsd)}
            owed
            note={
              canWithdraw
                ? `Frees ${formatToken(freed.amount)} ${freed.token}`
                : freed
                  ? 'Repay more to free any collateral safely.'
                  : 'No collateral found for this loan.'
            }
          />
        );
      })}
    </Options>
  );
}
