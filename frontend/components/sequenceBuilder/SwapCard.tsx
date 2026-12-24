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
  onSelect: (feeUsd: number, tokenOut: TokenState) => void;
  onEdit: () => void;
}

export function SwapCard({
  tokenIn,
  userPositions,
  selectedToToken,
  onSelect,
  onEdit,
}: SwapCardProps) {
  const options = Object.entries(SUPPORTED_TOKENS).flatMap(([symbol, { name, addresses }]) => {
    const priceUsd = estimateDemoTokenPrice(symbol, userPositions);
    const isOffered = symbol !== tokenIn.token && addresses[tokenIn.chain];
    return isOffered && priceUsd !== null ? [{ symbol, name, priceUsd }] : [];
  });
  const [toToken, setToToken] = useState(selectedToToken ?? options[0].symbol);
  const toTokenSelectId = useId();

  const { priceUsd } = options.find(({ symbol }) => symbol === toToken) ?? options[0];
  const feeUsd = estimateDemoSwapFee(tokenIn.amountUsd);
  const outputAmountUsd = Math.max(tokenIn.amountUsd - feeUsd, 0);
  const outputAmount = outputAmountUsd / priceUsd;

  const handleTokenChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    setToToken(e.target.value);
    onEdit();
  };

  const handleConfirm = () => {
    onSelect(feeUsd, {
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
          {options.map(({ symbol, name }) => (
            <option key={symbol} value={symbol}>
              {symbol} ({name})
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
          Estimated at {formatUsd(priceUsd)} for 1 {toToken}, through 1inch, after a{' '}
          <span className="font-semibold text-primrose">{formatUsd(feeUsd)} fee</span>.
        </p>
      </div>

      <button type="button" onClick={handleConfirm} className="btn btn-primary w-full">
        Confirm Swap
      </button>
    </div>
  );
}
