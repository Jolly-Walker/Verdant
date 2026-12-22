'use client';

import { getProtocolDisplayName } from '@/lib/plugins/protocols/metadata';
import type { TokenState } from '@/lib/sequenceBuilder/types';
import { getChainDisplayName } from '@/lib/utils/chains';
import { formatPercent, formatUsd } from '@/lib/utils/formatting';
import type { Position } from '@/types/position';
import { Option, Options } from './Option';

interface RepayCardProps {
  tokenIn: TokenState;
  userPositions: Position[];
  selectedPositionId?: string;
  onSelect: (positionId: string) => void;
}

export function RepayCard({
  tokenIn,
  userPositions,
  selectedPositionId,
  onSelect,
}: RepayCardProps) {
  const matchingBorrows = userPositions.filter(
    (p) => p.positionType === 'borrow' && p.chain === tokenIn.chain && p.asset === tokenIn.token,
  );

  if (matchingBorrows.length === 0) {
    return (
      <p className="text-lichen-soft">
        You owe no {tokenIn.token} on {getChainDisplayName(tokenIn.chain)}.
      </p>
    );
  }

  return (
    <Options>
      {matchingBorrows.map((pos) => (
        <Option
          key={pos.id}
          chosen={pos.id === selectedPositionId}
          onChoose={() => onSelect(pos.id)}
          name={getProtocolDisplayName(pos.protocol)}
          detail={`${pos.asset} debt`}
          value={formatUsd(pos.amountUsd)}
          valueDetail={`costs ${formatPercent(pos.currentApy || pos.borrowApy || 0)}`}
          owed
        />
      ))}
    </Options>
  );
}
