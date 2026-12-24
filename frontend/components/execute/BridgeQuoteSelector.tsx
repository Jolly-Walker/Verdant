'use client';

import { DoneMark } from '@/components/sequence/DoneMark';
import { BRIDGE_DISPLAY_MAP } from '@/lib/plugins/bridges/metadata';
import { formatDuration, formatUsd } from '@/lib/utils/formatting';
import type { BridgeId, BridgeQuote } from '@/types/shared';

interface BridgeQuoteSelectorProps {
  quotes: BridgeQuote[];
  selectedId: BridgeId | null;
  onSelect: (quote: BridgeQuote) => void;
  /** While the chosen route is being checked or signed. */
  isLocked?: boolean;
  /** Transfer value, for the high-fee flag; without it no quote is flagged. */
  amountUsd?: number;
}

/** The routes a bridge step can take. The chosen one is pressed into darker ground and ticked. */
export function BridgeQuoteSelector({
  quotes,
  selectedId,
  onSelect,
  isLocked,
  amountUsd,
}: BridgeQuoteSelectorProps) {
  return (
    <section aria-labelledby="bridge-routes">
      <h3 id="bridge-routes" className="text-[19px] font-semibold">
        {quotes.length > 1 ? 'Choose a bridge' : 'Your bridge'}
      </h3>
      <ul className="-mx-4 mt-2 space-y-1">
        {quotes.map((quote) => {
          const { displayName, description } = BRIDGE_DISPLAY_MAP[quote.bridgeId];
          const isSelected = selectedId === quote.bridgeId;
          const feePercent = amountUsd ? (quote.feeUsd / amountUsd) * 100 : 0;

          return (
            <li key={quote.bridgeId}>
              <button
                type="button"
                aria-pressed={isSelected}
                disabled={isLocked}
                onClick={() => onSelect(quote)}
                className={`flex w-full items-center gap-4 rounded-2xl px-4 py-3 text-left leading-snug transition-colors ${
                  isSelected ? 'bg-floor-bank' : 'hover:bg-floor-step/50'
                }`}
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[17px] font-semibold">{displayName}</span>
                  <span className="block text-[15px] text-lichen-soft">{description}</span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block text-[17px] font-semibold text-primrose">
                    {formatUsd(quote.feeUsd)}
                  </span>
                  <span className="block text-[15px] text-lichen-soft">
                    {formatDuration(quote.estimatedTimeSeconds)}
                  </span>
                  {feePercent > 0.5 && (
                    <span className="block text-[15px] font-semibold text-primrose">
                      High fee: {feePercent.toFixed(2)}%
                    </span>
                  )}
                </span>
                <span className="w-6 shrink-0">{isSelected && <DoneMark />}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
