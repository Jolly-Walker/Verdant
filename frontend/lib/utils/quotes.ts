import type { BridgeQuote } from '@/types/shared';

export function sortBridgeQuotes(quotes: BridgeQuote[]): BridgeQuote[] {
  return [...quotes].sort((a, b) => {
    const diff = BigInt(b.expectedOutputAmount) - BigInt(a.expectedOutputAmount);
    return diff > 0n ? 1 : diff < 0n ? -1 : 0;
  });
}
