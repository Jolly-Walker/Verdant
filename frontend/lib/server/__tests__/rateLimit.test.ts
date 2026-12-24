import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { NextRequest } from 'next/server';
import { enforceRateLimit, getClientIp, RATE_LIMITS } from '../rateLimit';
import { PerProcessRateLimitStore, resetRateLimitStore } from '../rateLimitStore';

const NOW = 1_700_000_000_000;

it('allows the requests a minute that SPECS §19 sets', () => {
  expect(RATE_LIMITS).toEqual({
    positions: { bucket: 'positions', limit: 60 },
    createPlan: { bucket: 'sequencer-plan', limit: 10 },
    simulate: { bucket: 'simulate', limit: 10 },
  });
});

describe('getClientIp', () => {
  it('reads the RIGHTMOST x-forwarded-for entry (the spoofable leftmost is ignored)', () => {
    const req = new NextRequest(new URL('http://localhost/x'), {
      headers: { 'x-forwarded-for': '1.2.3.4, 5.6.7.8' },
    });
    expect(getClientIp(req)).toBe('5.6.7.8');
  });

  it('resists a forged leftmost entry', () => {
    const req = new NextRequest(new URL('http://localhost/x'), {
      headers: { 'x-forwarded-for': 'evil-spoof, 203.0.113.9' },
    });
    expect(getClientIp(req)).toBe('203.0.113.9');
  });

  it('prefers x-vercel-forwarded-for over x-forwarded-for', () => {
    const req = new NextRequest(new URL('http://localhost/x'), {
      headers: {
        'x-vercel-forwarded-for': '198.51.100.7',
        'x-forwarded-for': 'spoof, other',
      },
    });
    expect(getClientIp(req)).toBe('198.51.100.7');
  });

  it('falls back to x-real-ip when no vercel header is present', () => {
    const req = new NextRequest(new URL('http://localhost/x'), {
      headers: { 'x-real-ip': '192.0.2.5' },
    });
    expect(getClientIp(req)).toBe('192.0.2.5');
  });

  it('falls back to unknown when no header is present', () => {
    const req = new NextRequest(new URL('http://localhost/x'));
    expect(getClientIp(req)).toBe('unknown');
  });
});

describe('enforceRateLimit', () => {
  beforeEach(() => {
    vi.stubEnv('UPSTASH_REDIS_REST_URL', '');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', '');
    resetRateLimitStore();
    vi.useFakeTimers({ now: NOW });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  const request = (ip: string, bucket: string, limit: number) =>
    enforceRateLimit(
      new NextRequest('http://localhost/x', { headers: { 'x-forwarded-for': ip } }),
      { bucket, limit },
    );

  it('returns null until the limit is hit, then a 429 with Retry-After', async () => {
    expect(await request('9.9.9.9', 'positions', 2)).toBeNull();
    vi.advanceTimersByTime(20_000);
    expect(await request('9.9.9.9', 'positions', 2)).toBeNull();

    const blocked = await request('9.9.9.9', 'positions', 2);
    expect(blocked?.status).toBe(429);
    expect(blocked?.headers.get('Retry-After')).toBe('40');
    expect(await blocked?.json()).toEqual({
      error: 'Rate limit exceeded. Please slow down and try again.',
    });
  });

  it('isolates windows per IP and per bucket', async () => {
    expect(await request('1.1.1.1', 'simulate', 1)).toBeNull();
    expect(await request('2.2.2.2', 'simulate', 1)).toBeNull();
    expect(await request('1.1.1.1', 'simulate', 1)).not.toBeNull();
    expect(await request('1.1.1.1', 'positions', 1)).toBeNull();
  });

  it('frees capacity once the window slides past old hits', async () => {
    expect(await request('3.3.3.3', 'simulate', 1)).toBeNull();
    expect(await request('3.3.3.3', 'simulate', 1)).not.toBeNull();
    vi.advanceTimersByTime(60_001);
    expect(await request('3.3.3.3', 'simulate', 1)).toBeNull();
  });

  it('forgets idle keys, so memory does not grow with every address seen', async () => {
    const hits = new Map<string, number[]>();
    const store = new PerProcessRateLimitStore(hits);
    await store.hit('idle-a', 5);
    await store.hit('idle-b', 5);
    expect(hits.size).toBe(2);

    vi.advanceTimersByTime(60_001);
    await store.hit('fresh', 5);
    expect([...hits.keys()]).toEqual(['fresh']);
  });
});
