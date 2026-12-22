'use client';

import type React from 'react';
import { useId, useState } from 'react';
import { SUPPORTED_TOKENS } from '@/constants/tokens';
import { estimateDemoSwapFee, estimateDemoTokenPrice } from '@/lib/sequenceBuilder/fixtures';
import type { TokenState } from '@/lib/sequenceBuilder/types';
import { formatToken, formatUsd } from '@/lib/utils/formatting';
import type { Position } from '@/types/position';

interface SwapCardProps {
  tokenIn: TokenState;
  userPositions: Position[];
  selectedToToken?: string;
  onSelect: (toToken: string, feeUsd: number, tokenOut: TokenState) => void;
  /** The form no longer matches the committed step, until `onSelect` commits it again. */
  onEdit: () => void;
}

export function SwapCard({
  tokenIn,
  userPositions,
  selectedToToken,
  onSelect,
  onEdit,
}: SwapCardProps) {
  // Filter tokens available on this chain, priced, and not equal to tokenIn
  const availableTokens = Object.keys(SUPPORTED_TOKENS).filter((symbol) => {
    const config = SUPPORTED_TOKENS[symbol];
    return (
      config.addresses[tokenIn.chain] !== undefined &&
      symbol !== tokenIn.token &&
      estimateDemoTokenPrice(symbol, userPositions) !== null
    );
  });

  const [toToken, setToToken] = useState<string>(selectedToToken || availableTokens[0] || 'WETH');
  const toTokenSelectId = useId();

  const feeUsd = estimateDemoSwapFee(tokenIn.amountUsd);
  const outputAmountUsd = Math.max(tokenIn.amountUsd - feeUsd, 0);

  const toPrice = estimateDemoTokenPrice(toToken, userPositions) ?? 0;
  const outputAmount = toPrice > 0 ? outputAmountUsd / toPrice : 0;

  const handleTokenChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const symbol = e.target.value;
    setToToken(symbol);
    onEdit();
  };

  const handleConfirm = () => {
    onSelect(toToken, feeUsd, {
      token: toToken,
      chain: tokenIn.chain,
      amount: outputAmount,
      amountUsd: outputAmountUsd,
      positionType: 'wallet',
    });
  };

  return (
    <div className="space-y-5">
      <div>
        <label htmlFor={toTokenSelectId} className="field-label">
          To Token
        </label>
        <select
          id={toTokenSelectId}
          value={toToken}
          onChange={handleTokenChange}
          className="field-input"
        >
          {availableTokens.map((symbol) => (
            <option key={symbol} value={symbol}>
              {symbol} ({SUPPORTED_TOKENS[symbol]?.name || ''})
            </option>
          ))}
        </select>
      </div>

      <div>
        <p className="text-[15px] text-lichen-soft">You receive about</p>
        <p className="font-display text-2xl font-extrabold leading-tight">
          {formatToken(outputAmount)} {toToken}
        </p>
        <p className="mt-2 text-[15px] text-lichen-soft">
          Estimated at {formatUsd(toPrice)} for 1 {toToken}, through 1inch, after a{' '}
          <span className="font-semibold text-primrose">{formatUsd(feeUsd)} fee</span>.
        </p>
      </div>

      <button type="button" onClick={handleConfirm} className="btn btn-primary w-full">
        Confirm Swap
      </button>
    </div>
  );
}
