import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

vi.mock('@/lib/data/prices', () => ({
  fetchTokenPrices: vi.fn().mockResolvedValue({ 'coingecko:usd-coin': 1.0 }),
}));

import { BRIDGE_QUOTE_TTL_MS } from '@/constants/bridges';
import type { BridgeQuote, BridgeQuoteParams } from '@/types/shared';
import { nearIntentsBridgePlugin } from '../nearIntents';

describe('nearIntentsBridgePlugin', () => {
  const mockNow = 1700000000000;
  const mockQuoteParams: BridgeQuoteParams = {
    fromChain: 'ethereum',
    toChain: 'solana',
    token: 'USDC',
    amount: '100000000',
    recipientAddress: 'user.sol',
    slippagePercent: 0.5,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(mockNow);
    global.fetch = vi.fn();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should return a quote correctly', async () => {
    vi.mocked(global.fetch).mockResolvedValueOnce(
      Response.json({
        jsonrpc: '2.0',
        id: 1,
        result: '0x1234567890123456789012345678901234567890',
      }),
    );

    const quote = await nearIntentsBridgePlugin.getQuote(mockQuoteParams);

    expect(quote).not.toBeNull();
    expect(quote?.bridgeId).toBe('nearIntents');
    expect(quote?.expectedOutputAmount).toBe('99700000');
    expect(quote?.feeUsd).toBeCloseTo(0.3, 6);
    expect(quote?.rawQuote).toMatchObject({
      depositAddress: '0x1234567890123456789012345678901234567890',
    });

    expect(quote?.expiresAt.getTime()).toBe(mockNow + BRIDGE_QUOTE_TTL_MS);

    expect(global.fetch).toHaveBeenCalledWith(
      'https://bridge.chaindefuser.com/rpc',
      expect.objectContaining({
        method: 'POST',
        body: expect.stringContaining('deposit_address'),
      }),
    );
  });

  it('takes its fee out of an ETH transfer', async () => {
    vi.mocked(global.fetch).mockResolvedValueOnce(Response.json({ result: '0xdeposit' }));
    const quote = await nearIntentsBridgePlugin.getQuote({
      ...mockQuoteParams,
      token: 'ETH',
      amount: '1000000000000000000',
    });
    expect(quote?.expectedOutputAmount).toBe('997000000000000000');
  });

  it('should map chains correctly', async () => {
    vi.mocked(global.fetch).mockImplementation(async () =>
      Response.json({ jsonrpc: '2.0', result: '0x1234567890123456789012345678901234567890' }),
    );

    await nearIntentsBridgePlugin.getQuote({ ...mockQuoteParams, fromChain: 'arbitrum' });
    expect(global.fetch).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        body: expect.stringContaining('eth:42161'),
      }),
    );

    await nearIntentsBridgePlugin.getQuote({ ...mockQuoteParams, fromChain: 'base' });
    expect(global.fetch).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        body: expect.stringContaining('eth:8453'),
      }),
    );
  });

  it('should build an ERC20 bridge transaction correctly', async () => {
    const mockQuote: Partial<BridgeQuote> = {
      bridgeId: 'nearIntents',
      feeUsd: 2.0,
      estimatedTimeSeconds: 60,
      expectedOutputAmount: '100000000',
      slippagePercent: 0.5,
      expiresAt: new Date(),
      rawQuote: {
        depositAddress: '0x1234567890123456789012345678901234567890',
        fromChain: 'ethereum',
        token: 'USDC',
        amount: '100000000',
        recipientAddress: 'user.sol',
      },
    };

    const [tx] = await nearIntentsBridgePlugin.buildBridgeTx(mockQuote as BridgeQuote);

    expect(tx.chainId).toBe(1);
    expect(tx.to).toBe('0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48');
    expect(tx.data).toBeDefined();
    expect(tx.value).toBe(0n);
    expect(tx.description).toContain('Bridge USDC');
  });

  it('should build a native ETH bridge transaction correctly', async () => {
    const mockQuote: Partial<BridgeQuote> = {
      bridgeId: 'nearIntents',
      feeUsd: 2.0,
      estimatedTimeSeconds: 60,
      expectedOutputAmount: '1000000000000000000',
      slippagePercent: 0.5,
      expiresAt: new Date(),
      rawQuote: {
        depositAddress: '0x1234567890123456789012345678901234567890',
        fromChain: 'ethereum',
        token: 'ETH',
        amount: '1000000000000000000',
        recipientAddress: 'user.sol',
      },
    };

    const [tx] = await nearIntentsBridgePlugin.buildBridgeTx(mockQuote as BridgeQuote);

    expect(tx.chainId).toBe(1);
    expect(tx.to).toBe('0x1234567890123456789012345678901234567890');
    expect(tx.value).toBe(1000000000000000000n);
    expect(tx.description).toContain('Bridge ETH');
  });

  it('should return pending when no deposit address is available', async () => {
    const status = await nearIntentsBridgePlugin.pollStatus('0x123', 'ethereum');
    expect(status.status).toBe('pending');
    expect(status.trackingUrl).toBe('https://explorer.near-intents.org');
  });

  it('should report complete when 1Click status is SUCCESS', async () => {
    vi.mocked(global.fetch).mockResolvedValueOnce(
      Response.json({
        status: 'SUCCESS',
        swapDetails: { destinationChainTxHashes: [{ hash: 'soltx123' }] },
      }),
    );

    const status = await nearIntentsBridgePlugin.pollStatus('0x123', 'ethereum', {
      depositAddress: '0xdeposit',
    });
    expect(status.status).toBe('complete');
    expect(status.destinationTxHash).toBe('soltx123');
  });

  it('should report failed when 1Click status is REFUNDED', async () => {
    vi.mocked(global.fetch).mockResolvedValueOnce(Response.json({ status: 'REFUNDED' }));

    const status = await nearIntentsBridgePlugin.pollStatus('0x123', 'ethereum', {
      depositAddress: '0xdeposit',
    });
    expect(status.status).toBe('failed');
  });

  it('should return null for unsupported toChain', async () => {
    const quote = await nearIntentsBridgePlugin.getQuote({
      ...mockQuoteParams,
      toChain: 'arbitrum',
    });
    expect(quote).toBeNull();
  });

  it('should return null for unsupported token', async () => {
    vi.mocked(global.fetch).mockResolvedValueOnce(
      Response.json({ jsonrpc: '2.0', result: '0x123' }),
    );

    const quote = await nearIntentsBridgePlugin.getQuote({
      ...mockQuoteParams,
      token: 'LINK',
    });
    expect(quote).toBeNull();
  });

  it('should return null when RPC returns error', async () => {
    vi.mocked(global.fetch).mockResolvedValueOnce(
      Response.json({ jsonrpc: '2.0', error: { message: 'invalid account' } }),
    );

    const quote = await nearIntentsBridgePlugin.getQuote(mockQuoteParams);
    expect(quote).toBeNull();
  });

  it('should return null when API returns non-OK response', async () => {
    vi.mocked(global.fetch).mockResolvedValueOnce(new Response(null, { status: 500 }));

    const quote = await nearIntentsBridgePlugin.getQuote(mockQuoteParams);
    expect(quote).toBeNull();
  });

  it('should return null when API throws', async () => {
    vi.mocked(global.fetch).mockRejectedValueOnce(new Error('Network error'));

    const quote = await nearIntentsBridgePlugin.getQuote(mockQuoteParams);
    expect(quote).toBeNull();
  });

  it('should return null if getQuote times out', async () => {
    vi.mocked(global.fetch).mockImplementation(
      (_url, options) =>
        new Promise((_resolve, reject) => {
          options?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );

    const quotePromise = nearIntentsBridgePlugin.getQuote(mockQuoteParams);

    await vi.advanceTimersByTimeAsync(8001);

    const quote = await quotePromise;
    expect(quote).toBeNull();
  }, 15000);
});
