import type { DefillamaChain } from '@/lib/plugins/types/chain-plugin';
import { fetchWithTimeout } from '@/lib/utils/fetch';

const YIELDS_API = 'https://yields.llama.fi/pools';
const YIELDS_BORROW_API = 'https://yields.llama.fi/poolsBorrow';
const TIMEOUT_MS = 10_000;
const CACHE_TTL_MS = 15 * 60 * 1000;

/** One row of the yields feed. Every rate is a percentage. */
export interface DefillamaPool {
  pool: string;
  project: string;
  chain: string;
  symbol: string;
  apy: number;
  apyBase: number | null;
  apyReward: number | null;
  apyMean30d: number | null;
  tvlUsd: number;
  totalSupplyUsd: number | null;
  totalBorrowUsd: number | null;
  exposure: 'single' | 'multi' | null;
  /** Free text that tells apart pools with the same symbol. */
  poolMeta: string | null;
  underlyingTokens: string[] | null;
  rewardTokens: string[] | null;
  category: string | null;
}

type PoolRow = Pick<DefillamaPool, 'pool' | 'project' | 'chain' | 'symbol'> &
  Partial<DefillamaPool>;

const toPool = (row: PoolRow): DefillamaPool => ({
  pool: row.pool,
  project: row.project,
  chain: row.chain,
  symbol: row.symbol,
  apy: row.apy || 0,
  apyBase: row.apyBase ?? null,
  apyReward: row.apyReward ?? null,
  apyMean30d: row.apyMean30d ?? null,
  tvlUsd: row.tvlUsd || 0,
  totalSupplyUsd: row.totalSupplyUsd ?? null,
  totalBorrowUsd: row.totalBorrowUsd ?? null,
  exposure: row.exposure ?? null,
  poolMeta: row.poolMeta ?? null,
  underlyingTokens: row.underlyingTokens ?? null,
  rewardTokens: row.rewardTokens ?? null,
  category: row.category ?? null,
});

interface Cached<T> {
  data: T;
  fetchedAt: number;
}

const isFresh = (cached: Cached<unknown>) => Date.now() - cached.fetchedAt < CACHE_TTL_MS;

let poolCache: Cached<DefillamaPool[]> | null = null;
let borrowCache: Cached<Map<string, number>> | null = null;

export function resetDefillamaCache(): void {
  poolCache = null;
  borrowCache = null;
}

export async function fetchPoolApys(): Promise<DefillamaPool[]> {
  if (poolCache && isFresh(poolCache)) return poolCache.data;

  const res = await fetchWithTimeout(YIELDS_API, { timeout: TIMEOUT_MS });
  if (!res.ok) throw new Error(`Defillama API error: ${res.status}`);

  const json: { data?: PoolRow[] } = await res.json();
  const data = (json.data ?? []).map(toPool);
  poolCache = { data, fetchedAt: Date.now() };
  return data;
}

/** Borrow rate per pool, as a decimal. Empty when it cannot be read, so supply rates still show. */
async function fetchBorrowRates(): Promise<Map<string, number>> {
  if (borrowCache && isFresh(borrowCache)) return borrowCache.data;

  const data = new Map<string, number>();
  try {
    const res = await fetchWithTimeout(YIELDS_BORROW_API, { timeout: TIMEOUT_MS });
    const json: { data?: { pool?: string; apyBaseBorrow?: number | null }[] } = res.ok
      ? await res.json()
      : {};
    for (const { pool, apyBaseBorrow } of json.data ?? []) {
      if (pool && apyBaseBorrow != null) data.set(pool, apyBaseBorrow / 100);
    }
  } catch (e) {
    console.warn('[defillama] could not read borrow rates:', e);
  }
  borrowCache = { data, fetchedAt: Date.now() };
  return data;
}

/**
 * Whether a pool's rate is the rate of holding `asset`. Pendle lists a market once 'For LP'
 * and once 'For buying PT-sUSDE-25FEB2027', both under the symbol of the underlying token.
 */
function isPoolForAsset(pool: DefillamaPool, asset: string): boolean {
  const wanted = asset.toUpperCase();
  const meta = pool.poolMeta?.toUpperCase() ?? '';
  if (meta.startsWith('FOR LP')) return false;
  if (meta.startsWith('FOR BUYING ')) return meta === `FOR BUYING ${wanted}`;
  return pool.symbol.toUpperCase().includes(wanted);
}

/** The rates of a project's largest pool for an asset. Every rate is a decimal. */
export async function findPoolApy(
  project: string,
  chain: DefillamaChain,
  asset: string,
): Promise<{
  poolId: string;
  apy: number;
  borrowApyDecimal: number | null;
  tvlUsd: number;
  utilisationDecimal: number | null;
} | null> {
  const [pools, borrowRates] = await Promise.all([fetchPoolApys(), fetchBorrowRates()]);

  const matches = pools.filter(
    (p) =>
      p.project.toLowerCase() === project.toLowerCase() &&
      p.chain.toLowerCase() === chain.toLowerCase() &&
      isPoolForAsset(p, asset),
  );
  if (matches.length === 0) return null;

  const { pool, apy, tvlUsd, totalSupplyUsd, totalBorrowUsd } = matches.reduce((a, b) =>
    a.tvlUsd > b.tvlUsd ? a : b,
  );
  return {
    poolId: pool,
    apy: apy / 100,
    borrowApyDecimal: borrowRates.get(pool) ?? null,
    tvlUsd,
    utilisationDecimal:
      totalSupplyUsd && totalSupplyUsd > 0 && totalBorrowUsd !== null
        ? totalBorrowUsd / totalSupplyUsd
        : null,
  };
}
