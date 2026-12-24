'use client';

import { getVenueName } from '@/lib/plugins/protocols/metadata';
import { formatTokenAmount } from '@/lib/sequenceBuilder/steps';
import type { TokenState } from '@/lib/sequenceBuilder/types';
import { getChainDisplayName } from '@/lib/utils/chains';
import { formatUsd } from '@/lib/utils/formatting';
import type { Position } from '@/types/position';

interface WithdrawCardProps {
  tokenIn: TokenState;
  position?: Position;
  onConfirm: (tokenOut: TokenState) => void;
}

export function WithdrawCard({ tokenIn, position, onConfirm }: WithdrawCardProps) {
  const protocolLabel = position ? getVenueName(position) : 'the protocol';

  return (
    <div className="space-y-5">
      <div>
        <p className="font-display text-2xl font-extrabold leading-tight">
          {formatTokenAmount(tokenIn)}
        </p>
        <p className="mt-1 text-[15px] text-lichen-soft">
          Worth {formatUsd(tokenIn.amountUsd)}. It leaves {protocolLabel} on{' '}
          {getChainDisplayName(tokenIn.chain)} and lands in your wallet.
        </p>
      </div>

      <button
        type="button"
        onClick={() =>
          onConfirm({ ...tokenIn, sourcePositionId: undefined, positionType: 'wallet' })
        }
        className="btn btn-primary w-full"
      >
        Confirm Withdraw
      </button>
    </div>
  );
}
