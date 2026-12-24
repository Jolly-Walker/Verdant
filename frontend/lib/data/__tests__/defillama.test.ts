import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { findPoolApy, resetDefillamaCache } from '../defillama';
import { fetchDepositDestinations } from '../destinationsFetcher';
import { findPoolApyByIds } from '../poolApyLookup';

describe('findPoolApy', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    resetDefillamaCache();
  });

  it('returns the highest-TVL match with real supply and borrow APYs', async () => {
    const pools = {
      data: [
        {
          pool: 'pool-small',
          project: 'euler-v2',
          chain: 'Ethereum',
          symbol: 'USDC',
          apy: 3.0,
          tvlUsd: 1_000_000,
          totalSupplyUsd: 1_000_000,
          totalBorrowUsd: 500_000,
        },
        {
          pool: 'pool-big',
          project: 'euler-v2',
          chain: 'Ethereum',
          symbol: 'USDC',
          apy: 4.5,
          tvlUsd: 9_000_000,
          totalSupplyUsd: 9_000_000,
          totalBorrowUsd: 4_500_000,
        },
      ],
    };
    const borrow = { data: [{ pool: 'pool-big', apyBaseBorrow: 6.2 }] };

    const fetchMock = vi
      .spyOn(global, 'fetch')
      .mockImplementation((url: string | URL | Request) => {
        const u = String(url);
        return Promise.resolve(Response.json(u.includes('poolsBorrow') ? borrow : pools));
      });

    const result = await findPoolApy('euler-v2', 'Ethereum', 'USDC');

    expect(result).not.toBeNull();
    expect(result?.poolId).toBe('pool-big');
    expect(result?.apy).toBeCloseTo(0.045, 6);
    expect(result?.borrowApyDecimal).toBeCloseTo(0.062, 6);
    expect(result?.utilisationDecimal).toBeCloseTo(0.5, 6);
    expect(fetchMock).toHaveBeenCalled();
  });

  it('returns null when no pool matches the protocol/chain/asset', async () => {
    vi.spyOn(global, 'fetch').mockImplementation(async () => Response.json({ data: [] }));

    const result = await findPoolApy('euler-v2', 'Ethereum', 'USDC');
    expect(result).toBeNull();
  });
});

/** A row as the live feed sends it: no `category`. */
function feedPool(over: Record<string, unknown>) {
  return {
    pool: 'id',
    project: 'aave-v3',
    chain: 'Ethereum',
    symbol: 'USDC',
    apy: 3.5,
    apyBase: 3.5,
    apyReward: null,
    apyMean30d: 3.4,
    tvlUsd: 50_000_000,
    exposure: 'single',
    poolMeta: null,
    underlyingTokens: ['0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48'],
    rewardTokens: null,
    ...over,
  };
}

function mockFeed(data: unknown[]) {
  vi.spyOn(global, 'fetch').mockImplementation((url: string | URL | Request) =>
    Promise.resolve(Response.json({ data: String(url).includes('poolsBorrow') ? [] : data })),
  );
}

describe('the feed as DefiLlama sends it today', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    resetDefillamaCache();
  });

  it('lists deposit destinations for registered protocols only', async () => {
    mockFeed([
      feedPool({ pool: 'aave' }),
      feedPool({ pool: 'unknown', project: 'some-new-farm', apy: 40 }),
    ]);

    const result = await fetchDepositDestinations('USDC', 'ethereum');
    expect(result.map((d) => d.id)).toEqual(['aave']);
  });

  it("leaves out Aave's other markets, which a deposit would not reach", async () => {
    mockFeed([
      feedPool({ pool: 'main' }),
      feedPool({ pool: 'umbrella', apy: 6, poolMeta: 'Umbrella' }),
      feedPool({ pool: 'prime', poolMeta: 'Prime Instance' }),
    ]);

    const result = await fetchDepositDestinations('USDC', 'ethereum');
    expect(result.map((d) => d.id)).toEqual(['main']);
  });

  const pendle = (over: Record<string, unknown>) =>
    feedPool({ project: 'pendle-v2', symbol: 'SUSDE', ...over });

  it('finds the rate of the exact PT held, not another maturity or the LP', async () => {
    mockFeed([
      pendle({ pool: 'lp', apy: 5.1, tvlUsd: 9e7, poolMeta: 'For LP | Maturity 25FEB2027' }),
      pendle({ pool: 'later', apy: 8, tvlUsd: 8e7, poolMeta: 'For buying PT-sUSDE-27MAY2027' }),
      pendle({ pool: 'held', apy: 6.2, tvlUsd: 1e7, poolMeta: 'For buying PT-sUSDE-25FEB2027' }),
    ]);

    const result = await findPoolApyByIds('pendle', 'ethereum', 'PT-sUSDE-25FEB2027');
    expect(result?.poolId).toBe('held');
    expect(result?.apy).toBeCloseTo(0.062, 6);
  });

  it('gives no Pendle rate when the asset does not name one PT', async () => {
    mockFeed([
      pendle({ pool: 'lp', poolMeta: 'For LP | Maturity 25FEB2027' }),
      pendle({ pool: 'pt', poolMeta: 'For buying PT-sUSDE-25FEB2027' }),
    ]);

    expect(await findPoolApyByIds('pendle', 'ethereum', 'sUSDE')).toBeNull();
    expect(await findPoolApyByIds('pendle', 'ethereum', 'PT-sUSDE')).toBeNull();
  });
});
