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
        className="w-56 min-h-48 text-left bg-verdant-paper border border-verdant-rule rounded-xl p-4 cursor-pointer hover:border-verdant-moss transition-all flex flex-col justify-between"
      >
        <div>
          <div className="fl-eyebrow mb-2">SWAP</div>
          <div className="font-semibold text-verdant-text-primary text-sm leading-snug">
            {tokenIn.token} → {selectedToToken}
          </div>
          <div className="text-xs text-verdant-text-muted mt-1 font-mono">
            1inch ·{' '}
            <span className="font-semibold text-verdant-text-primary">
              {formatUsd(actualFeeUsd)} fee
            </span>
          </div>
        </div>
        <div className="mt-4 pt-2 border-t border-verdant-rule font-mono text-xs text-verdant-text-muted">
          Rate: 1 {selectedToToken} = {formatUsd(toPrice)}
        </div>
      </button>
    );
  }

  return (
    <div className="flex h-full w-full flex-col">
      <div>
        <div className="text-xs text-verdant-text-muted mb-2">
          From: <span className="font-semibold text-verdant-text-primary">{tokenIn.token}</span>
        </div>

        {/* To token selector */}
        <div className="mb-2">
          <label
            htmlFor={toTokenSelectId}
            className="field-label text-[9px] uppercase tracking-wider"
          >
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
        <div className="text-[10px] text-verdant-text-muted space-y-1 mt-3 pt-2 border-t border-verdant-rule/60">
          <div className="flex justify-between">
            <span>Routing:</span>
            <span className="font-medium text-verdant-text-primary">1inch</span>
          </div>
          <div className="flex justify-between">
            <span>Est. Fee:</span>
            <span className="font-mono text-verdant-text-primary">{formatUsd(feeUsd)} (0.04%)</span>
          </div>
          <div className="flex justify-between">
            <span>Est. Price:</span>
            <span className="font-mono text-verdant-text-primary">{formatUsd(toPrice)}</span>
          </div>
          <div className="flex justify-between mt-1 font-mono text-[9px] text-verdant-profit">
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
