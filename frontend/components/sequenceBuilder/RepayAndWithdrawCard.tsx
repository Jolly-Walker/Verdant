'use client';

import { getProtocolDisplayName } from '@/lib/plugins/protocols/metadata';
import { loansPayableWith } from '@/lib/sequenceBuilder/logic';
import { formatTokenAmount, positionToken } from '@/lib/sequenceBuilder/steps';
import type { TokenState } from '@/lib/sequenceBuilder/types';
import { readHeldLoan } from '@/lib/sequencer/loanSafety';
import { getChainDisplayName } from '@/lib/utils/chains';
import { formatUsd } from '@/lib/utils/formatting';
import type { Position } from '@/types/position';
import { Option, Options } from './Option';

interface RepayAndWithdrawCardProps {
  tokenIn: TokenState;
  userPositions: Position[];
  selectedPositionId?: string;
  onSelect: (positionId: string, tokenOut: TokenState) => void;
}

function freedCollateral(
  loan: Position,
  repaid: number,
  positions: Position[],
): TokenState | undefined {
  const [largest] = positions
    .filter(
      (p) => p.positionType === 'supply' && p.chain === loan.chain && p.protocol === loan.protocol,
    )
    .sort((a, b) => b.amountUsd - a.amountUsd);
  if (!largest) return undefined;
  const { maxSafeWithdraw } = readHeldLoan(positions, {
    protocol: loan.protocol,
    chain: loan.chain,
    borrowAsset: loan.asset,
    collateralAsset: largest.asset,
  });
  return { ...positionToken(largest, maxSafeWithdraw(repaid)), positionType: 'wallet' };
}

export function RepayAndWithdrawCard({
  tokenIn,
  userPositions,
  selectedPositionId,
  onSelect,
}: RepayAndWithdrawCardProps) {
  const loans = loansPayableWith(tokenIn, userPositions);

  if (loans.length === 0) {
    return (
      <p className="text-lichen-soft">
        You owe no {tokenIn.token} on {getChainDisplayName(tokenIn.chain)}.
      </p>
    );
  }

  return (
    <Options>
      {loans.map((loan) => {
        const freed = freedCollateral(loan, tokenIn.amount, userPositions);
        const canWithdraw = freed !== undefined && freed.amount > 0;
        return (
          <Option
            key={loan.id}
            chosen={loan.id === selectedPositionId}
            disabled={!canWithdraw}
            onChoose={() => freed && onSelect(loan.id, freed)}
            name={getProtocolDisplayName(loan.protocol)}
            detail={`${loan.asset} debt`}
            value={formatUsd(loan.amountUsd)}
            owed
            note={
              canWithdraw
                ? `Frees ${formatTokenAmount(freed)}`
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
