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
  selectedFeeUsd?: number;
  isActive: boolean;
  onSelect: (toToken: string, feeUsd: number, tokenOut: TokenState) => void;
  /** The form no longer matches the committed step, until `onSelect` commits it again. */
  onEdit: () => void;
  onFocus: () => void;
}

export function SwapCard({
  tokenIn,
  userPositions,
  selectedToToken,
  selectedFeeUsd,
  isActive,
  onSelect,
  onEdit,
  onFocus,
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

  // Complete (read-only) view
  if (!isActive && selectedToToken) {
    const actualFeeUsd = selectedFeeUsd !== undefined ? selectedFeeUsd : feeUsd;
    return (
      <button
        type="button"
        onClick={onFocus}
        className="w-56 min-h-48 text-left bg-floor-bank/40 border border-floor-step rounded-xl p-4 cursor-pointer hover:border-lichen transition-all flex flex-col justify-between"
      >
        <div>
          <div className="text-sm text-lichen-soft mb-2">Swap</div>
          <div className="font-semibold text-lichen text-sm leading-snug">
            {tokenIn.token} → {selectedToToken}
          </div>
          <div className="text-sm text-lichen-soft mt-1">
            1inch · <span className="font-semibold text-lichen">{formatUsd(actualFeeUsd)} fee</span>
          </div>
        </div>
        <div className="mt-4 pt-2 border-t border-floor-step text-sm text-lichen-soft">
          Rate: 1 {selectedToToken} = {formatUsd(toPrice)}
        </div>
      </button>
    );
  }

  return (
    <div className="flex h-full w-full flex-col">
      <div>
        <div className="text-sm text-lichen-soft mb-2">
          From: <span className="font-semibold text-lichen">{tokenIn.token}</span>
        </div>

        {/* To token selector */}
        <div className="mb-2">
          <label htmlFor={toTokenSelectId} className="field-label text-sm">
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

        {/* Route info */}
        <div className="text-sm text-lichen-soft space-y-1 mt-3 pt-2 border-t border-floor-step/60">
          <div className="flex justify-between">
            <span>Routing:</span>
            <span className="font-medium text-lichen">1inch</span>
          </div>
          <div className="flex justify-between">
            <span>Est. Fee:</span>
            <span className="text-lichen">{formatUsd(feeUsd)} (0.04%)</span>
          </div>
          <div className="flex justify-between">
            <span>Est. Price:</span>
            <span className="text-lichen">{formatUsd(toPrice)}</span>
          </div>
          <div className="flex justify-between mt-1 text-sm text-lichen">
            <span>Receive:</span>
            <span>
              ~{formatToken(outputAmount)} {toToken}
            </span>
          </div>
        </div>
      </div>

      <button type="button" onClick={handleConfirm} className="btn btn-primary btn-sm mt-3 w-full">
        Confirm Swap
      </button>
    </div>
  );
}
