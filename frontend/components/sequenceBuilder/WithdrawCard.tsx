'use client';

import { getProtocolDisplayName } from '@/lib/plugins/protocols/metadata';
import type { TokenState } from '@/lib/sequenceBuilder/types';
import { getChainDisplayName } from '@/lib/utils/chains';
import { formatToken, formatUsd } from '@/lib/utils/formatting';
import type { Position } from '@/types/position';

interface WithdrawCardProps {
  tokenIn: TokenState;
  /** The held position being exited, when the token comes from one. */
  position?: Position;
  onConfirm: (tokenOut: TokenState) => void;
}

export function WithdrawCard({ tokenIn, position, onConfirm }: WithdrawCardProps) {
  const protocolLabel = position ? getProtocolDisplayName(position.protocol) : 'the protocol';

  const handleConfirm = () => {
    onConfirm({
      token: tokenIn.token,
      chain: tokenIn.chain,
      amount: tokenIn.amount,
      amountUsd: tokenIn.amountUsd,
      positionType: 'wallet',
    });
  };

  return (
    <div className="space-y-5">
      <div>
        <p className="font-display text-2xl font-extrabold leading-tight">
          {formatToken(tokenIn.amount)} {tokenIn.token}
        </p>
        <p className="mt-1 text-[15px] text-lichen-soft">
          Worth {formatUsd(tokenIn.amountUsd)}. It leaves {protocolLabel} on{' '}
          {getChainDisplayName(tokenIn.chain)} and lands in your wallet.
        </p>
      </div>

      <button type="button" onClick={handleConfirm} className="btn btn-primary w-full">
        Confirm Withdraw
      </button>
    </div>
  );
}
