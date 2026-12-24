import 'server-only';
import { and, desc, eq, gt } from 'drizzle-orm';
import { getDb } from '@/lib/db/client';
import { bridgeQuotesCache } from '@/lib/db/schema';
import type { BridgeQuote, ChainId } from '@/types/shared';

interface BridgeQuoteCacheKey {
  fromChain: ChainId;
  toChain: ChainId;
  token: string;
  /** In base units. */
  amount: string;
  recipientAddress: string;
  slippagePercent: number;
}

const CACHE_TTL_MS = 30 * 1000;

export async function getCachedBridgeQuotes(
  key: BridgeQuoteCacheKey,
): Promise<BridgeQuote[] | null> {
  const [row] = await getDb()
    .select({ quotes: bridgeQuotesCache.quotes })
    .from(bridgeQuotesCache)
    .where(
      and(
        eq(bridgeQuotesCache.fromChain, key.fromChain),
        eq(bridgeQuotesCache.toChain, key.toChain),
        eq(bridgeQuotesCache.token, key.token),
        eq(bridgeQuotesCache.amountWei, key.amount),
        eq(bridgeQuotesCache.recipient, key.recipientAddress),
        eq(bridgeQuotesCache.slippagePercent, String(key.slippagePercent)),
        gt(bridgeQuotesCache.expiresAt, new Date()),
      ),
    )
    .orderBy(desc(bridgeQuotesCache.fetchedAt))
    .limit(1);

  return row ? row.quotes : null;
}

export async function cacheBridgeQuotes(
  key: BridgeQuoteCacheKey,
  quotes: BridgeQuote[],
): Promise<void> {
  await getDb()
    .insert(bridgeQuotesCache)
    .values({
      fromChain: key.fromChain,
      toChain: key.toChain,
      token: key.token,
      amountWei: key.amount,
      recipient: key.recipientAddress,
      slippagePercent: String(key.slippagePercent),
      quotes,
      expiresAt: new Date(Date.now() + CACHE_TTL_MS),
    });
}
