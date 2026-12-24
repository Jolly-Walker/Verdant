import { NextRequest } from 'next/server';
import { beforeEach, expect, it, vi } from 'vitest';
import type { RawPosition } from '@/types/shared';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/server/rateLimit', () => ({ enforceRateLimit: async () => null }));
vi.mock('@/lib/data/zerion', () => ({ fetchZerionPositions: async () => [] }));
vi.mock('@/lib/data/solana', () => ({ fetchSolanaTokenBalances: async () => [] }));

const { fetchPositions } = vi.hoisted(() => ({ fetchPositions: vi.fn() }));
vi.mock('@/lib/plugins/protocols', () => ({
  PROTOCOL_REGISTRY: {
    morpho: {
      displayName: 'Morpho',
      supportedChains: ['ethereum', 'base'],
      fetcher: { fetchPositions },
    },
  },
}));

import { GET } from '../route';

const held = { id: 'm', protocol: 'morpho', chain: 'ethereum', asset: 'USDC' } as RawPosition;
const get = () =>
  GET(new NextRequest(`http://localhost/api/positions?address=0x${'1'.repeat(40)}`));

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  fetchPositions.mockReset();
});

it('names a venue it could not read, and does not let the answer be cached', async () => {
  fetchPositions.mockImplementation(async (_: string, chain: string) => {
    if (chain === 'base') throw new Error('503');
    return [{ ...held, assetAddress: '0xa', positionType: 'supply', metadata: {} }];
  });
  const res = await get();
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ positions: [{ id: 'm' }], unread: ['Morpho on Base'] });
  expect(res.headers.get('Cache-Control')).toBe('no-store');
});

it('reports nothing unread for a wallet that is really empty', async () => {
  fetchPositions.mockResolvedValue([]);
  const res = await get();
  expect(await res.json()).toEqual({ positions: [], unread: [] });
  expect(res.headers.get('Cache-Control')).toContain('s-maxage=60');
});
