import { NextRequest } from 'next/server';
import { beforeEach, expect, it, vi } from 'vitest';
import { LISTED_VAULTS } from '@/constants/vaults';
import { fetchMorphoVaultFacts } from '@/lib/data/morphoApi';
import { readListedVaultFacts } from '@/lib/server/listedVaults';
import { GET } from '../route';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/data/morphoApi', () => ({ fetchMorphoVaultFacts: vi.fn() }));
vi.mock('@/lib/server/listedVaults', () => ({ readListedVaultFacts: vi.fn() }));

const MORPHO_VAULT = '0x8eB67A509616cd6A7c1B3c8C21D48FF57df3d458';
const facts = {
  source: 'x',
  token: 'USDC',
  deposits: 1,
  history: null,
  withdrawals: { kind: 'trial', worked: true },
} as const;

const get = (address: string, chain = 'ethereum') =>
  GET(new NextRequest(`http://localhost/api/vaults?${new URLSearchParams({ chain, address })}`));

beforeEach(() => vi.resetAllMocks());

it('reads a listed vault from the chain and any other from Morpho', async () => {
  vi.mocked(readListedVaultFacts).mockResolvedValue({ ...facts, source: 'chain' });
  vi.mocked(fetchMorphoVaultFacts).mockResolvedValue({ ...facts, source: 'Morpho' });
  expect((await (await get(LISTED_VAULTS[0].address)).json()).facts.source).toBe('chain');
  expect((await (await get(MORPHO_VAULT)).json()).facts.source).toBe('Morpho');
});

it('refuses an address that is not one, or a vault nobody lists', async () => {
  expect((await get('0x1')).status).toBe(400);
  vi.mocked(fetchMorphoVaultFacts).mockResolvedValue(null);
  expect((await get(MORPHO_VAULT)).status).toBe(404);
});

it('says that the facts did not load, without the reason', async () => {
  vi.mocked(fetchMorphoVaultFacts).mockRejectedValue(new Error('secret-host down'));
  const res = await get(MORPHO_VAULT);
  expect(res.status).toBe(502);
  expect(JSON.stringify(await res.json())).not.toContain('secret-host');
});
