import { NextRequest } from 'next/server';
import { expect, it, vi } from 'vitest';
import { BRIDGE_REGISTRY } from '@/lib/plugins/bridges';
import { GET } from '../route';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/plugins/bridges', () => ({ BRIDGE_REGISTRY: { across: { pollStatus: vi.fn() } } }));

it('passes on the order id that Across tracks delivery by', async () => {
  vi.mocked(BRIDGE_REGISTRY.across.pollStatus).mockResolvedValue({ status: 'pending' });
  const query = 'txHash=0x1&fromChain=base&bridgeId=across&orderId=0xorder';
  const res = await GET(new NextRequest(`http://localhost/api/bridges/status?${query}`));
  expect(await res.json()).toEqual({ status: 'pending' });
  expect(BRIDGE_REGISTRY.across.pollStatus).toHaveBeenCalledWith(
    '0x1',
    'base',
    expect.objectContaining({ orderId: '0xorder' }),
  );
});
