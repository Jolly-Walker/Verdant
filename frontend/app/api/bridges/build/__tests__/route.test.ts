import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { simulateTransactions } from '@/lib/simulation/simulate';
import { POST } from '../route';

vi.mock('server-only', () => ({}));

vi.mock('@/lib/plugins/bridges', () => ({
  BRIDGE_REGISTRY: {
    across: {
      buildBridgeTx: vi.fn().mockResolvedValue([
        { chainId: 1, to: '0xToken', data: '0xApprove', value: 0n, description: 'Approve' },
        { chainId: 1, to: '0xContract', data: '0xData', value: 1n, description: 'Test Bridge' },
      ]),
    },
  },
}));

vi.mock('@/lib/simulation/simulate', () => ({
  simulateTransactions: vi.fn(),
}));

describe('Bridge Build API Route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const createMockRequest = (body: Record<string, unknown>) => {
    return new NextRequest('http://localhost/api/bridges/build', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  };

  // Builds a fully-formed serialized bridge quote (as the client would post it).
  const fullQuote = (rawQuote: Record<string, unknown>) => ({
    bridgeId: 'across',
    feeUsd: 1.0,
    estimatedTimeSeconds: 120,
    expectedOutputAmount: '1000000',
    slippagePercent: 0.5,
    expiresAt: new Date().toISOString(),
    rawQuote,
  });

  it('returns 400 if validation fails due to missing walletAddress', async () => {
    const req = createMockRequest({
      bridgeId: 'across',
      quote: fullQuote({ recipientAddress: '0x123', originChainId: 1 }),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toBeDefined();
  });

  it('returns 400 if walletAddress does not match recipientAddress', async () => {
    const req = createMockRequest({
      bridgeId: 'across',
      walletAddress: '0xMismatch',
      quote: fullQuote({ recipientAddress: '0x123', originChainId: 1 }),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toBe('walletAddress does not match recipientAddress');
  });

  it('returns 400 if origin chain is unsupported', async () => {
    const req = createMockRequest({
      bridgeId: 'across',
      walletAddress: '0x123',
      quote: fullQuote({ recipientAddress: '0x123', originChainId: 999999 }), // Unsupported chain ID
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toContain('Unsupported origin chain');
  });

  it('returns 400 if simulation fails', async () => {
    vi.mocked(simulateTransactions).mockResolvedValue({
      success: false,
      revertReason: 'Insufficient balance',
      simulatedAt: new Date(),
    });

    const req = createMockRequest({
      bridgeId: 'across',
      walletAddress: '0x123',
      quote: fullQuote({ recipientAddress: '0x123', originChainId: 1 }),
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toBe('Insufficient balance');
  });

  it('returns every transaction, simulated together, if simulation succeeds', async () => {
    vi.mocked(simulateTransactions).mockResolvedValue({
      success: true,
      gasEstimate: 21000n,
      gasCostUsd: 0.5,
      simulatedAt: new Date(),
    });

    const req = createMockRequest({
      bridgeId: 'across',
      walletAddress: '0x123',
      quote: fullQuote({ recipientAddress: '0x123', originChainId: 1 }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.transactions.map((t: { to: string }) => t.to)).toEqual(['0xToken', '0xContract']);
    expect(vi.mocked(simulateTransactions).mock.calls[0][0].transactions).toHaveLength(2);
  });
});
