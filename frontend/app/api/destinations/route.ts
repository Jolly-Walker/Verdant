import 'server-only';
import { type NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { fetchDepositDestinations } from '@/lib/data/destinationsFetcher';
import { jsonError, parseQuery } from '@/lib/validation/http';
import { chainSchema } from '@/lib/validation/primitives';

const QuerySchema = z.object({
  token: z.string().optional(),
  chain: chainSchema.optional(),
});

export async function GET(request: NextRequest) {
  const parsed = parseQuery(request.nextUrl.searchParams, QuerySchema);

  if (!parsed.ok) return parsed.response;

  const { token, chain } = parsed.data;

  try {
    const destinations = await fetchDepositDestinations(token, chain);
    return NextResponse.json(
      { destinations },
      {
        headers: {
          'Cache-Control': 's-maxage=300, stale-while-revalidate=900',
        },
      },
    );
  } catch (error) {
    console.error('Destinations fetch error:', error);
    return jsonError('Failed to fetch deposit destinations', 500);
  }
}
