import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchWithTimeout } from '@/lib/utils/fetch';
import {
  fetchListedMorphoVaults,
  fetchMorphoVaultFacts,
  fetchMorphoVaultPositions,
  resetMorphoVaultCache,
} from '../morphoApi';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/utils/fetch', () => ({ fetchWithTimeout: vi.fn() }));

const page = (address: string, cursor: string | null = null, chain_id = 1) =>
  ({
    ok: true,
    json: async () => ({
      data: [{ vault_address: address, asset_address: '0xa', name: 'N', symbol: 'S', chain_id }],
      cursor,
    }),
  }) as Response;

beforeEach(() => {
  vi.mocked(fetchWithTimeout).mockReset();
  resetMorphoVaultCache();
});

it('reads every page once, and then remembers it', async () => {
  vi.mocked(fetchWithTimeout)
    .mockResolvedValueOnce(page('0x1', 'next'))
    .mockResolvedValueOnce(page('0x2'));
  expect((await fetchListedMorphoVaults(1)).map((v) => v.address)).toEqual(['0x1', '0x2']);
  expect(vi.mocked(fetchWithTimeout).mock.lastCall?.[0]).toContain('cursor=next');
  await fetchListedMorphoVaults(1);
  expect(fetchWithTimeout).toHaveBeenCalledTimes(2);
});

it('ignores a vault on another chain', async () => {
  vi.mocked(fetchWithTimeout).mockResolvedValue(page('0x1', null, 8453));
  expect(await fetchListedMorphoVaults(1)).toEqual([]);
});

it('throws rather than return part of the list', async () => {
  vi.mocked(fetchWithTimeout)
    .mockResolvedValueOnce(page('0x1', 'next'))
    .mockResolvedValueOnce({ ok: false, status: 503 } as Response);
  await expect(fetchListedMorphoVaults(1)).rejects.toThrow('503');
});

const USER = '0x821b0F1A2C3d4E5f6789aBcDeF0123456789AbCd';

const held = (vault_address: string, assets = '5000000000', chain_id = 1) => ({
  chain_id,
  vault_address,
  shares: '4900000000000000000000',
  assets,
  last_indexed_block: '1',
});

/** Morpho's answers by path. A number is an error status. */
function morpho(overrides: Record<string, unknown> = {}) {
  const answers: Record<string, unknown> = {
    [`/v0/vaults-v1/users/${USER}/positions`]: { data: [held('0xV1')], cursor: null },
    ...Object.fromEntries(
      ['0xV1', '0xV2'].flatMap((v) => [
        [
          `/v0/vaults-v1/1:${v}`,
          {
            data: {
              address: v,
              name: `Vault ${v}`,
              asset: { address: '0xUSDC', symbol: 'USDC', decimals: 6 },
            },
          },
        ],
        [`/v0/vaults-v1/1:${v}/apy-averages`, { data: { apy: 0.03 } }],
      ]),
    ),
    '/v0/tokens/1:0xUSDC/price': { data: { price: 0.5 } },
    ...overrides,
  };
  vi.mocked(fetchWithTimeout).mockImplementation(async (url) => {
    const { origin, pathname, searchParams } = new URL(url);
    expect(origin).toBe('https://api.morpho.org');
    const cursor = searchParams.get('cursor');
    const answer = answers[cursor ? `${pathname}#${cursor}` : pathname];
    const status = typeof answer === 'number' ? answer : answer ? 200 : 404;
    return { ok: status === 200, status, json: async () => answer } as Response;
  });
}

const POSITIONS = `/v0/vaults-v1/users/${USER}/positions`;

it('reads a position with its vault, token, price and rate', async () => {
  morpho();
  expect(await fetchMorphoVaultPositions(USER, 1)).toEqual([
    {
      vaultAddress: '0xV1',
      vaultName: 'Vault 0xV1',
      assetAddress: '0xUSDC',
      assetSymbol: 'USDC',
      assetDecimals: 6,
      assets: '5000000000',
      assetPriceUsd: 0.5,
      shares: '4900000000000000000000',
      apy: 0.03,
    },
  ]);
  expect(vi.mocked(fetchWithTimeout).mock.calls[0][0]).toContain('chain_ids=1');
});

it('reads every page of positions, and counts a repeated one once', async () => {
  morpho({
    [POSITIONS]: { data: [held('0xV1')], cursor: 'next' },
    [`${POSITIONS}#next`]: { data: [held('0xV1'), held('0xV2')], cursor: null },
  });
  const found = await fetchMorphoVaultPositions(USER, 1);
  expect(found.map((p) => p.vaultAddress)).toEqual(['0xV1', '0xV2']);
});

it('leaves out an empty position and one on another chain', async () => {
  morpho({ [POSITIONS]: { data: [held('0xV1', '0'), held('0xV2', '5', 8453)], cursor: null } });
  expect(await fetchMorphoVaultPositions(USER, 1)).toEqual([]);
  expect(fetchWithTimeout).toHaveBeenCalledTimes(1);
});

it.each([
  ['the list', { [POSITIONS]: 503 }],
  ['a later page', { [POSITIONS]: { data: [], cursor: 'next' }, [`${POSITIONS}#next`]: 503 }],
  ['a list without data', { [POSITIONS]: {} }],
  ['a vault', { '/v0/vaults-v1/1:0xV1': 503 }],
  ['a price', { '/v0/tokens/1:0xUSDC/price': 503 }],
])('throws when %s does not load', async (_, overrides) => {
  morpho(overrides);
  await expect(fetchMorphoVaultPositions(USER, 1)).rejects.toThrow(/Morpho/);
});

it('still shows a position whose rate did not load', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  morpho({ '/v0/vaults-v1/1:0xV1/apy-averages': 503 });
  expect(await fetchMorphoVaultPositions(USER, 1)).toMatchObject([
    { vaultAddress: '0xV1', apy: null },
  ]);
});

it('keeps a position in a token Morpho cannot price', async () => {
  morpho({ '/v0/tokens/1:0xUSDC/price': { data: { price: null } } });
  expect(await fetchMorphoVaultPositions(USER, 1)).toMatchObject([
    { vaultAddress: '0xV1', assetPriceUsd: null },
  ]);
});

it('leaves out a vault for a broken token, which anyone can make, and keeps the rest', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  morpho({
    [POSITIONS]: { data: [held('0xV1'), held('0xV2')], cursor: null },
    '/v0/vaults-v1/1:0xV1': {
      data: { name: 'Broken', asset: { address: '0xBAD', symbol: null, decimals: null } },
    },
  });
  const found = await fetchMorphoVaultPositions(USER, 1);
  expect(found.map((p) => p.vaultAddress)).toEqual(['0xV2']);
});

describe('fetchMorphoVaultFacts', () => {
  const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
  const VAULT = '/v0/vaults-v1/1:0xF1';
  const NOW = 1_798_000_000;
  const day = (daysAgo: number, price: string, assets = '4000000') => ({
    timestamp: NOW - daysAgo * 86_400,
    total_assets: assets,
    share_price_ray: price,
  });
  const listing = {
    chain_id: 1,
    vault_address: '0xF1',
    asset_address: USDC,
    name: 'Lost Some',
    symbol: 'LS',
    curator: '0x0000000000000000000000000000000000000000',
    owner: '0x00000000000000000000000000000000000000AA',
    performance_fee_wad: '50000000000000000',
    creation_timestamp: 1_700_000_000,
  };

  function answer(overrides: Record<string, unknown> = {}) {
    const answers: Record<string, unknown> = {
      '/v0/vaults-v1': { data: [listing], cursor: null },
      [`${VAULT}/state`]: { data: { total_assets: '4000000', withdrawable_assets: '1000000' } },
      [`${VAULT}/state/history?lookback=ninety_days`]: {
        data: [day(90, '700', '8000000'), day(30, '790'), day(0, '800')],
      },
      [`${VAULT}/state/history?lookback=one_year`]: { data: [day(364, '1000'), day(100, '690')] },
      [`${VAULT}/allocations`]: {
        data: {
          allocations: [
            { market_id: 'm1', supply_assets: '1000000' },
            { market_id: 'm2', supply_assets: '2000000' },
            { market_id: 'm3', supply_assets: '1000000' },
            { market_id: 'm4', supply_assets: '0' },
          ],
        },
      },
      '/v0/blue/markets': {
        data: [
          { market_id: 'm1', collateral_token: '0xC1' },
          { market_id: 'm2', collateral_token: null },
          { market_id: 'm3', collateral_token: '0xC1' },
        ],
      },
      '/v0/tokens/1:0xC1': { data: { symbol: 'weETH' } },
      '/v0/curators': {
        data: [
          {
            name: 'Acme',
            addresses: [{ chain_id: 1, curator_address: listing.owner.toLowerCase() }],
          },
        ],
      },
      ...overrides,
    };
    vi.mocked(fetchWithTimeout).mockImplementation(async (input) => {
      const path = String(input).replace('https://api.morpho.org', '');
      const body = answers[path] ?? answers[path.split('?')[0]];
      if (typeof body !== 'object') return { ok: false, status: body ?? 404 } as Response;
      return { ok: true, json: async () => body } as Response;
    });
  }

  it('reads what a person would look up before depositing', async () => {
    answer();
    const facts = await fetchMorphoVaultFacts('0xf1', 1);
    expect(facts).toMatchObject({
      token: 'USDC',
      deposits: 4,
      withdrawals: { kind: 'available', amount: 1 },
      lentAgainst: [
        { collateral: 'weETH', share: 0.5 },
        { collateral: null, share: 0.5 },
      ],
      runBy: 'Acme',
      fee: 0.05,
      openedAt: 1_700_000_000,
    });
    expect(facts?.history?.days).toBe(364);
    expect(facts?.history?.shareValueChange).toBeCloseTo(-0.2);
    expect(facts?.history?.worstFall).toBeCloseTo(0.31);
    expect(facts?.history?.depositsChange90d).toBeCloseTo(-0.5);
  });

  it('shows an address when a name does not load', async () => {
    answer({ '/v0/curators': 500 });
    expect((await fetchMorphoVaultFacts('0xF1', 1))?.runBy).toBe('0x0000...00AA');
  });

  it('gives no facts rather than part of them when the history does not load', async () => {
    answer({ [`${VAULT}/state/history?lookback=one_year`]: 500 });
    await expect(fetchMorphoVaultFacts('0xF1', 1)).rejects.toThrow('500');
  });

  it('knows nothing about a vault that Morpho does not list', async () => {
    answer();
    expect(await fetchMorphoVaultFacts('0xF2', 1)).toBeNull();
  });
});
