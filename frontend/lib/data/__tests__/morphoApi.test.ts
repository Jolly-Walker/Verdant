import { beforeEach, expect, it, vi } from 'vitest';
import { fetchWithTimeout } from '@/lib/utils/fetch';
import { fetchListedMorphoVaults, resetMorphoVaultCache } from '../morphoApi';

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
