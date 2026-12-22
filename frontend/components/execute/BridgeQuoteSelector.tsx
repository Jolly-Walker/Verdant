'use client';

import { BRIDGE_DISPLAY_MAP } from '@/lib/plugins/bridges/metadata';
import { formatUsd } from '@/lib/utils/formatting';
import type { BridgeId, BridgeQuote } from '@/types/shared';

interface BridgeQuoteSelectorProps {
  quotes: BridgeQuote[];
  selectedId: BridgeId | null;
  onSelect: (quote: BridgeQuote) => void;
  /** Transfer value, for the high-fee flag; without it no quote is flagged. */
  amountUsd?: number;
}

export function BridgeQuoteSelector({
  quotes,
  selectedId,
  onSelect,
  amountUsd,
}: BridgeQuoteSelectorProps) {
  if (quotes.length === 0) {
    return (
      <div className="text-center py-4 text-verdant-text-muted text-sm">
        No bridge quotes available.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <h3 className="fl-eyebrow mb-2">Select Bridge Provider</h3>
      {quotes.map((quote) => {
        const metadata = BRIDGE_DISPLAY_MAP[quote.bridgeId];
        const isSelected = selectedId === quote.bridgeId;
        const feePercent = amountUsd ? (quote.feeUsd / amountUsd) * 100 : 0;
        const isHighFee = feePercent > 0.5;

        return (
          <button
            type="button"
            key={quote.bridgeId}
            onClick={() => onSelect(quote)}
            className="w-full text-left transition-all"
          >
            <div
              className={`p-4 border-2 rounded-lg transition-all ${
                isSelected
                  ? 'border-verdant-moss bg-verdant-moss/10'
                  : 'border-verdant-rule bg-verdant-surface hover:bg-verdant-paper'
              }`}
            >
              <div className="flex justify-between items-start mb-1">
                <span className="font-semibold text-verdant-text-primary">
                  {metadata.displayName}
                </span>
                <div className="text-right">
                  <div className="font-bold text-verdant-text-primary font-mono text-sm">
                    {formatUsd(quote.feeUsd)}
                  </div>
                  {isHighFee && (
                    <span className="text-[10px] text-verdant-loss font-bold bg-verdant-loss/10 border border-verdant-loss/25 px-1.5 py-0.5 rounded">
                      HIGH FEE: <span className="font-mono">{feePercent.toFixed(2)}%</span>
                    </span>
                  )}
                </div>
              </div>
              <p className="text-xs text-verdant-text-muted mb-2">{metadata.description}</p>
              <div className="flex justify-between items-center text-[10px] text-verdant-text-muted uppercase">
                <span className="font-mono">
                  ~{Math.ceil(quote.estimatedTimeSeconds / 60)} mins
                </span>
                {isSelected && <span className="text-verdant-moss font-bold">Selected</span>}
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
}
