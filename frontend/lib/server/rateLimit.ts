import 'server-only';
import type { NextResponse } from 'next/server';
import { jsonError } from '@/lib/validation/http';
import { getRateLimitStore } from './rateLimitStore';

interface RateLimit {
  bucket: string;
  /** Requests a minute from one IP address. */
  limit: number;
}

export const RATE_LIMITS = {
  positions: { bucket: 'positions', limit: 60 },
  createPlan: { bucket: 'sequencer-plan', limit: 10 },
  simulate: { bucket: 'simulate', limit: 10 },
} as const satisfies Record<string, RateLimit>;

/** A client can write its own `x-forwarded-for`, so only the entry added by the nearest proxy counts. */
export function getClientIp({ headers }: Request): string {
  const setByVercel = headers.get('x-vercel-forwarded-for')?.split(',')[0].trim();
  const addedByNearestProxy = headers
    .get('x-forwarded-for')
    ?.split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .at(-1);
  return setByVercel || headers.get('x-real-ip')?.trim() || addedByNearestProxy || 'unknown';
}

/** A ready 429 response when the caller is over the limit, or `null` to go on. */
export async function enforceRateLimit(
  req: Request,
  { bucket, limit }: RateLimit,
): Promise<NextResponse | null> {
  const result = await getRateLimitStore().hit(`${bucket}:${getClientIp(req)}`, limit);
  if (result.ok) return null;

  const response = jsonError('Rate limit exceeded. Please slow down and try again.', 429);
  response.headers.set('Retry-After', String(result.retryAfterSeconds));
  return response;
}
