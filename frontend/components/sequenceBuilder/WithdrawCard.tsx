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
  isActive: boolean;
  onConfirm: (tokenOut: TokenState) => void;
  onFocus: () => void;
}

export function WithdrawCard({
  tokenIn,
  position,
  isActive,
  onConfirm,
  onFocus,
}: WithdrawCardProps) {
  const protocolLabel = position ? getProtocolDisplayName(position.protocol) : 'Protocol';

  const handleConfirm = () => {
    onConfirm({
      token: tokenIn.token,
      chain: tokenIn.chain,
      amount: tokenIn.amount,
      amountUsd: tokenIn.amountUsd,
      positionType: 'wallet',
    });
  };

  // Complete (read-only) view
  if (!isActive) {
    return (
      <button
        type="button"
        onClick={onFocus}
        className="w-56 min-h-48 text-left bg-floor-bank/40 border border-floor-step rounded-xl p-4 cursor-pointer hover:border-lichen transition-all flex flex-col justify-between"
      >
        <div>
          <div className="text-sm text-lichen-soft mb-2">Withdraw</div>
          <div className="font-semibold text-lichen text-sm leading-snug">
            {protocolLabel} {tokenIn.token}
          </div>
          <div className="text-sm text-lichen-soft mt-1">{getChainDisplayName(tokenIn.chain)}</div>
        </div>
        <div className="mt-4 pt-2 border-t border-floor-step text-sm text-lichen font-bold">
          {formatUsd(tokenIn.amountUsd)} → {formatToken(tokenIn.amount)} {tokenIn.token}
        </div>
      </button>
    );
  }

  return (
    <div className="flex h-full w-full flex-col">
      <div>
        <div className="text-sm text-lichen mb-2">Confirm exit from supply position:</div>

        <div className="space-y-1 text-sm text-lichen-soft mt-2">
          <div>
            Protocol: <span className="font-medium text-lichen">{protocolLabel}</span>
          </div>
          <div>
            Chain:{' '}
            <span className="font-medium text-lichen">{getChainDisplayName(tokenIn.chain)}</span>
          </div>
          <div>
            Asset: <span className="font-medium text-lichen">{tokenIn.token}</span>
          </div>
          <div className="pt-2 font-bold text-lichen text-sm">
            {formatToken(tokenIn.amount)} {tokenIn.token}
          </div>
          <div className="text-sm text-lichen-soft">({formatUsd(tokenIn.amountUsd)})</div>
        </div>
      </div>

      <button type="button" onClick={handleConfirm} className="btn btn-primary btn-sm mt-3 w-full">
        Confirm Withdraw
      </button>
    </div>
  );
}
