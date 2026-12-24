import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cacheBridgeQuotes, getCachedBridgeQuotes } from '@/lib/data/bridgeQuotesCache';
import { BRIDGE_REGISTRY } from '@/lib/plugins/bridges';
import type { BridgeId, BridgeQuote } from '@/types/shared';
import { GET } from '../route';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/data/bridgeQuotesCache', () => ({
  getCachedBridgeQuotes: vi.fn(),
  cacheBridgeQuotes: vi.fn(),
}));
vi.mock('@/lib/plugins/bridges', () => {
  const bridge = (extra: object = {}) => ({
    supportedTokens: ['USDC'],
    supportedRoutes: [{ from: 'arbitrum', to: 'ethereum' }],
    getQuote: vi.fn(),
    ...extra,
  });
  return {
    BRIDGE_REGISTRY: {
      across: bridge(),
      nearIntents: bridge(),
      layerzero: bridge({ unavailableReason: 'It cannot finish.' }),
    },
  };
});

const { across, nearIntents, layerzero } = BRIDGE_REGISTRY;
const quote = (bridgeId: BridgeId, expectedOutputAmount: string): BridgeQuote => ({
  bridgeId,
  feeUsd: 1,
  estimatedTimeSeconds: 60,
  expectedOutputAmount,
  slippagePercent: 0.5,
  expiresAt: new Date(0),
  rawQuote: {},
});

async function get(token = 'USDC') {
  const query = new URLSearchParams({
    fromChain: 'arbitrum',
    toChain: 'ethereum',
    token,
    amount: '1000000',
    recipientAddress: '0x742d35Cc6634C0532925a3b844Bc454e4438f44e',
  });
  const res = await GET(new NextRequest(`http://localhost/api/bridges/quote?${query}`));
  return { status: res.status, body: await res.json() };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getCachedBridgeQuotes).mockResolvedValue(null);
  vi.mocked(across.getQuote).mockResolvedValue(quote('across', '990000'));
  vi.mocked(nearIntents.getQuote).mockResolvedValue(quote('nearIntents', '995000'));
});

describe('GET /api/bridges/quote', () => {
  it('recommends the bridge that delivers most, and never asks an unavailable one', async () => {
    const { status, body } = await get();
    expect(status).toBe(200);
    expect(body.quotes.map((q: BridgeQuote) => q.bridgeId)).toEqual(['nearIntents', 'across']);
    expect(body.recommended.bridgeId).toBe('nearIntents');
    expect(layerzero.getQuote).not.toHaveBeenCalled();
    expect(vi.mocked(cacheBridgeQuotes).mock.calls[0][1]).toHaveLength(2);
  });

  it('answers with the bridges that did quote', async () => {
    vi.mocked(across.getQuote).mockRejectedValue(new Error('down'));
    expect((await get()).body.quotes).toHaveLength(1);
    vi.mocked(nearIntents.getQuote).mockResolvedValue(null);
    expect(await get()).toEqual({
      status: 502,
      body: { error: 'Failed to fetch quotes from any bridge' },
    });
  });

  it('uses remembered quotes', async () => {
    vi.mocked(getCachedBridgeQuotes).mockResolvedValue([quote('across', '1')]);
    expect((await get()).body.recommended.bridgeId).toBe('across');
    expect(across.getQuote).not.toHaveBeenCalled();
  });

  it('says when no bridge takes the route, and when the lookup fails', async () => {
    expect(await get('WETH')).toEqual({
      status: 404,
      body: { error: 'No bridge supports this route' },
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(getCachedBridgeQuotes).mockRejectedValue(new Error('db'));
    expect(await get()).toEqual({ status: 502, body: { error: 'Failed to fetch bridge quotes' } });
  });
});
