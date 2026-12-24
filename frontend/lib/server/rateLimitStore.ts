import 'server-only';
import { getServerEnv } from './env';

type Hit = { ok: true } | { ok: false; retryAfterSeconds: number };

interface RateLimitStore {
  hit(key: string, limit: number): Promise<Hit>;
}

const WINDOW_MS = 60_000;
const MAX_TRACKED_KEYS = 50_000;

function refusedUntilFree(oldestHitAt: number, now: number): Hit {
  const waitSeconds = Math.ceil((oldestHitAt + WINDOW_MS - now) / 1000);
  return { ok: false, retryAfterSeconds: Math.max(1, waitSeconds) };
}

export class PerProcessRateLimitStore implements RateLimitStore {
  private lastSweepAt = 0;

  constructor(private readonly hits = new Map<string, number[]>()) {}

  async hit(key: string, limit: number): Promise<Hit> {
    const now = Date.now();
    this.forgetIdleKeys(now);

    const recent = (this.hits.get(key) ?? []).filter((t) => t > now - WINDOW_MS);
    const ok = recent.length < limit;
    if (ok) recent.push(now);
    this.hits.set(key, recent);
    return ok ? { ok } : refusedUntilFree(recent[0], now);
  }

  private forgetIdleKeys(now: number): void {
    if (now - this.lastSweepAt <= WINDOW_MS && this.hits.size <= MAX_TRACKED_KEYS) return;
    this.lastSweepAt = now;
    for (const [key, timestamps] of this.hits) {
      if (timestamps.every((t) => t <= now - WINDOW_MS)) this.hits.delete(key);
    }
  }
}

const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]
redis.call('ZREMRANGEBYSCORE', key, 0, now - window)
local count = redis.call('ZCARD', key)
local admitted = 0
if count < limit then
  redis.call('ZADD', key, now, member)
  count = count + 1
  admitted = 1
end
redis.call('PEXPIRE', key, window)
local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
local oldestScore = -1
if oldest[2] ~= nil then
  oldestScore = tonumber(oldest[2])
end
return {admitted, count, oldestScore}
`.trim();

class UpstashRateLimitStore implements RateLimitStore {
  constructor(
    private readonly url: string,
    private readonly token: string,
  ) {}

  async hit(key: string, limit: number): Promise<Hit> {
    try {
      return await this.countInRedis(key, limit);
    } catch (err) {
      console.error('[rateLimit] Upstash store error, failing open:', err);
      return { ok: true };
    }
  }

  private async countInRedis(key: string, limit: number): Promise<Hit> {
    const now = Date.now();
    const uniqueHit = `${now}-${Math.random().toString(36).slice(2)}`;
    const keysAndArgs = ['1', key, String(now), String(WINDOW_MS), String(limit), uniqueHit];
    const res = await fetch(this.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(['EVAL', SLIDING_WINDOW_LUA, ...keysAndArgs]),
      cache: 'no-store',
    });
    if (!res.ok) throw new Error(`Upstash HTTP ${res.status}`);

    const body: { result?: unknown; error?: string } = await res.json();
    if (body.error) throw new Error(body.error);
    if (!Array.isArray(body.result) || body.result.length < 3) {
      throw new Error('Unexpected Upstash response shape');
    }

    const [admitted, , oldestHitAt] = body.result.map(Number);
    if (admitted === 1) return { ok: true };
    return refusedUntilFree(oldestHitAt >= 0 ? oldestHitAt : now, now);
  }
}

let store: RateLimitStore | null = null;

export function getRateLimitStore(): RateLimitStore {
  if (!store) {
    const { UPSTASH_REDIS_REST_URL: url, UPSTASH_REDIS_REST_TOKEN: token } = getServerEnv();
    store = url && token ? new UpstashRateLimitStore(url, token) : new PerProcessRateLimitStore();
  }
  return store;
}

export function resetRateLimitStore(): void {
  store = null;
}
