import { beforeEach, expect, it, vi } from 'vitest';
import { fetchWithTimeout } from '@/lib/utils/fetch';
import {
  fetchListedMorphoVaults,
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
