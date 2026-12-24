import { NextRequest } from 'next/server';
import { expect, it, vi } from 'vitest';
import { findPoolApyByIds } from '@/lib/data/poolApyLookup';
import { GET } from '../route';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/data/poolApyLookup', () => ({ findPoolApyByIds: vi.fn() }));

const pool = {
  poolId: 'p',
  apy: 0.05,
  borrowApyDecimal: null,
  tvlUsd: 1,
  utilisationDecimal: null,
};
const get = async (query: string) => {
  const res = await GET(new NextRequest(`http://localhost/api/apys?${query}`));
  return { status: res.status, body: await res.json() };
};

it('gives the rate of a known market', async () => {
  vi.mocked(findPoolApyByIds).mockResolvedValue(pool);
  expect(await get('protocol=aave&chain=base&asset=USDC')).toEqual({ status: 200, body: pool });
  expect(findPoolApyByIds).toHaveBeenCalledWith('aave', 'base', 'USDC');
});

it.each([
  ['protocol=aave&chain=base', 400, 'Missing required params: protocol, chain, asset'],
  ['protocol=aave&chain=&asset=USDC', 400, 'Missing required params: protocol, chain, asset'],
  ['protocol=nope&chain=base&asset=USDC', 400, 'Unknown protocol or chain'],
  ['protocol=aave&chain=nope&asset=USDC', 400, 'Unknown protocol or chain'],
])('refuses ?%s', async (query, status, error) => {
  expect(await get(query)).toEqual({ status, body: { error } });
});

it('tells a missing rate from a failed lookup', async () => {
  const query = 'protocol=aave&chain=base&asset=XYZ';
  vi.mocked(findPoolApyByIds).mockResolvedValue(null);
  expect(await get(query)).toEqual({
    status: 404,
    body: { error: 'No APY data found for aave/base/XYZ' },
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.mocked(findPoolApyByIds).mockRejectedValue(new Error('down'));
  expect(await get(query)).toEqual({ status: 500, body: { error: 'Failed to fetch APY data' } });
});
