import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { enforceRateLimit } from '../rateLimit';
import { resetRateLimitStore } from '../rateLimitStore';

vi.mock('server-only', () => ({}));

const NOW = 1_700_000_000_000;
const redis = vi.fn();
const hit = () =>
  enforceRateLimit(new Request('http://localhost/x', { headers: { 'x-real-ip': '192.0.2.5' } }), {
    bucket: 'positions',
    limit: 60,
  });

describe('enforceRateLimit with a shared store', () => {
  beforeEach(() => {
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.example');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'token');
    vi.stubGlobal('fetch', redis);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.useFakeTimers({ now: NOW });
    resetRateLimitStore();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('asks Redis to count the request in a one-minute window', async () => {
    redis.mockResolvedValue(Response.json({ result: [1, 1, NOW] }));
    expect(await hit()).toBeNull();
    const [url, init] = redis.mock.calls[0];
    expect(url).toBe('https://redis.example');
    expect(init.headers.Authorization).toBe('Bearer token');
    const [command, , ...args] = JSON.parse(init.body);
    expect(command).toBe('EVAL');
    expect(args.slice(0, 5)).toEqual(['1', 'positions:192.0.2.5', String(NOW), '60000', '60']);
  });

  it('says how long to wait once the window is full', async () => {
    redis.mockResolvedValue(Response.json({ result: [0, 60, NOW - 45_000] }));
    const blocked = await hit();
    expect(blocked?.status).toBe(429);
    expect(blocked?.headers.get('Retry-After')).toBe('15');
    redis.mockResolvedValue(Response.json({ result: [0, 60, -1] }));
    expect((await hit())?.headers.get('Retry-After')).toBe('60');
  });

  it.each([
    ['is unreachable', () => Promise.reject(new Error('down'))],
    ['answers with an HTTP error', async () => new Response('', { status: 500 })],
    ['reports a script error', async () => Response.json({ error: 'ERR' })],
    ['answers with something else', async () => Response.json({ result: 'OK' })],
  ])('lets the request through when Redis %s', async (_, answer) => {
    redis.mockImplementation(answer);
    expect(await hit()).toBeNull();
  });
});
