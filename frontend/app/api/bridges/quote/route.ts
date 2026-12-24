import { type NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { cacheBridgeQuotes, getCachedBridgeQuotes } from '@/lib/data/bridgeQuotesCache';
import { BRIDGE_REGISTRY } from '@/lib/plugins/bridges';
import { isValidAddress } from '@/lib/utils/chains';
import { sortBridgeQuotes } from '@/lib/utils/quotes';
import { jsonError, parse } from '@/lib/validation/http';
import { chainSchema, slippagePercentSchema } from '@/lib/validation/primitives';

const BridgeQuoteQuerySchema = z
  .object({
    fromChain: chainSchema,
    toChain: chainSchema,
    token: z.string(),
    amount: z.string(),
    recipientAddress: z.string(),
    slippagePercent: z
      .string()
      .optional()
      .default('0.5')
      .transform((v) => parseFloat(v))
      .pipe(slippagePercentSchema),
  })
  .superRefine((data, ctx) => {
    if (!isValidAddress(data.recipientAddress, data.toChain)) {
      ctx.addIssue({
        code: 'custom',
        path: ['recipientAddress'],
        message: `Invalid recipient address for ${data.toChain}`,
      });
    }
  });

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const parsed = parse(BridgeQuoteQuerySchema, {
    fromChain: searchParams.get('fromChain'),
    toChain: searchParams.get('toChain'),
    token: searchParams.get('token'),
    amount: searchParams.get('amount'),
    recipientAddress: searchParams.get('recipientAddress'),
    slippagePercent: searchParams.get('slippagePercent') || undefined,
  });
  if (!parsed.ok) return parsed.response;

  const route = parsed.data;

  try {
    const cached = await getCachedBridgeQuotes(route);
    if (cached) {
      return NextResponse.json({ quotes: cached, recommended: cached[0] });
    }

    const eligible = Object.values(BRIDGE_REGISTRY).filter(
      (b) =>
        !b.unavailableReason &&
        b.supportedTokens.includes(route.token) &&
        b.supportedRoutes.some((r) => r.from === route.fromChain && r.to === route.toChain),
    );

    if (eligible.length === 0) {
      return jsonError('No bridge supports this route', 404);
    }

    const results = await Promise.allSettled(eligible.map((b) => b.getQuote(route)));
    const quotes = sortBridgeQuotes(
      results.flatMap((r) => (r.status === 'fulfilled' && r.value ? [r.value] : [])),
    );
    if (quotes.length === 0) return jsonError('Failed to fetch quotes from any bridge', 502);

    await cacheBridgeQuotes(route, quotes);
    return NextResponse.json({ quotes, recommended: quotes[0] });
  } catch (err) {
    console.error('[bridges/quote] Failed to fetch quotes:', err);
    return jsonError('Failed to fetch bridge quotes', 502);
  }
}
