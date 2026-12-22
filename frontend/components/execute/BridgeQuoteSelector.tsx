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
      <div className="text-center py-4 text-lichen-soft text-sm">No bridge quotes available.</div>
    );
  }

  return (
    <div className="space-y-3">
      <h3 className="text-sm text-lichen-soft mb-2">Select Bridge Provider</h3>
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
                  ? 'border-lichen bg-floor-step/50'
                  : 'border-floor-step bg-floor-wet hover:bg-floor-step/50'
              }`}
            >
              <div className="flex justify-between items-start mb-1">
                <span className="font-semibold text-lichen">{metadata.displayName}</span>
                <div className="text-right">
                  <div className="font-bold text-lichen text-sm">{formatUsd(quote.feeUsd)}</div>
                  {isHighFee && (
                    <span className="text-sm text-primrose font-bold bg-primrose/10 border border-primrose/25 px-1.5 py-0.5 rounded">
                      High fee: <span>{feePercent.toFixed(2)}%</span>
                    </span>
                  )}
                </div>
              </div>
              <p className="text-sm text-lichen-soft mb-2">{metadata.description}</p>
              <div className="flex justify-between items-center text-sm text-lichen-soft">
                <span>~{Math.ceil(quote.estimatedTimeSeconds / 60)} mins</span>
                {isSelected && <span className="text-lichen font-bold">Selected</span>}
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
}
