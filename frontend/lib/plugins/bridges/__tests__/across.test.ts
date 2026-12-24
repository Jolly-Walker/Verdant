import { decodeFunctionData, encodeFunctionData, erc20Abi, type Hex, parseAbi } from 'viem';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { resetServerEnvWarnings } from '@/lib/server/env';
import type { BridgeQuoteParams } from '@/types/shared';
import { acrossBridgePlugin } from '../across';

const USER = '0x1234567890123456789012345678901234567890';
const STRANGER = '0x9999999999999999999999999999999999999999';
const USDC_ETHEREUM = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const USDC_ARBITRUM = '0xaf88d065e77c8cC2239327C5EDb3A432268e5831';
const NATIVE = '0x0000000000000000000000000000000000000000';
const DEPOSIT_CONTRACT = '0xC3C54DEB984E847949CB0400e0baDA8103e1F069';
const ORDER_ID = `0x${'ab'.repeat(32)}` as const;

const abi = parseAbi([
  'function store(bytes32 witness, address token, uint256 amount) payable',
  'function storeApproved(bytes32 witness, address token, uint256 amount, uint256 minAmount)',
]);
const store = (order: Hex = ORDER_ID, token: Hex = USDC_ETHEREUM, amount = 100_000_000n) =>
  encodeFunctionData({ abi, functionName: 'store', args: [order, token, amount] });

const PARAMS: BridgeQuoteParams = {
  fromChain: 'ethereum',
  toChain: 'arbitrum',
  token: 'USDC',
  amount: '100000000',
  recipientAddress: USER,
  slippagePercent: 0.5,
};

const chain = (chainId: number) => ({ chainId, name: 'chain', namespace: 'evm' });
const account = (address: string, chainId: number) => ({ address, chain: chain(chainId) });
// The API answers with lowercase addresses.
const token = (address: string, chainId: number) => ({
  kind: address === NATIVE ? 'native' : 'token',
  chainId,
  address: address.toLowerCase(),
});

/** The documented answer to a quote paid for by an approval. */
const answer = () => ({
  orderId: ORDER_ID as string,
  amountType: 'exact_input',
  expiresAt: '2026-10-15T23:44:04.020Z',
  originValidUntil: '2026-10-15T23:59:05.000Z',
  expectedFillTimeMs: 1252,
  refundTo: [
    { token: token(USDC_ETHEREUM, 1), refundAddress: account(USER, 1) },
    { token: token(USDC_ARBITRUM, 42161), refundAddress: account(USER, 42161) },
  ],
  origin: {
    token: token(USDC_ETHEREUM, 1),
    amount: '100000000',
    maxAmount: '100000000',
    depositor: account(USER, 1),
  },
  destination: {
    token: token(USDC_ARBITRUM, 42161),
    grossAmount: '100000000',
    amount: '99840000',
    minAmount: '99700000',
    recipient: account(USER, 42161),
  },
  fee: { totalFee: { amount: '160000', amountUsd: '0.159937280000000008' } },
  nextActions: [
    {
      kind: 'approve_token',
      id: 'approval',
      chainId: 1,
      tokenAddress: USDC_ETHEREUM.toLowerCase(),
      spender: DEPOSIT_CONTRACT,
      amount: '100000000',
    },
    {
      kind: 'send_transaction',
      id: 'prefunded-store',
      chainId: 1,
      to: DEPOSIT_CONTRACT,
      data: store() as string,
      value: '0',
    },
  ] as Record<string, unknown>[],
});
type Answer = ReturnType<typeof answer>;

const fetchMock = vi.fn();
const respond = (body: unknown, status = 200) =>
  fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status }));

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('ACROSS_API_KEY', 'test-key');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  resetServerEnvWarnings();
});
afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const hang = () =>
  fetchMock.mockImplementation(
    (_url: string, { signal }: { signal: AbortSignal }) =>
      new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('gone')))),
  );

describe('an Across quote', () => {
  it('asks the current API for a transfer paid for by an exact approval', async () => {
    respond(answer());
    await acrossBridgePlugin.getQuote(PARAMS);

    const [url, init] = fetchMock.mock.lastCall ?? [];
    expect(url).toBe('https://api.across.to/v1/quotes');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer test-key');
    expect(JSON.parse(init.body)).toEqual({
      origin: {
        token: { chainId: 1, address: USDC_ETHEREUM },
        amount: '100000000',
        depositor: USER,
      },
      destination: { token: { chainId: 42161, address: USDC_ARBITRUM }, recipient: USER },
      amountType: 'exact_input',
      capabilities: {
        operations: [
          { kind: 'approve_token', ecosystem: 'evm' },
          { kind: 'send_transaction', ecosystem: 'evm' },
        ],
      },
      authorizationPolicy: { allowedTypes: ['approval'], approvalAmount: 'exact' },
      maxFee: { bps: 50, fixedUsd: '10' },
    });
  });

  it('gives the cost, the time, the expiry and the least that arrives', async () => {
    respond(answer());
    const quote = await acrossBridgePlugin.getQuote(PARAMS);
    expect(quote).toMatchObject({
      bridgeId: 'across',
      expectedOutputAmount: '99840000',
      minOutputAmount: '99700000',
      estimatedTimeSeconds: 2,
      slippagePercent: 0.5,
      expiresAt: new Date('2026-10-15T23:44:04.020Z'),
      rawQuote: { orderId: ORDER_ID, originChainId: 1, recipientAddress: USER },
    });
    expect(quote?.feeUsd).toBeCloseTo(0.16, 3);
  });

  it('is not offered without a key, and the log names the key to set', async () => {
    vi.stubEnv('ACROSS_API_KEY', '');
    expect(await acrossBridgePlugin.getQuote(PARAMS)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(vi.mocked(console.warn).mock.lastCall?.[0]).toContain('ACROSS_API_KEY');
  });

  it.each<[string, Partial<BridgeQuoteParams>]>([
    ['a token it does not know', { token: 'INVALID' }],
    ['a token it does not carry', { token: 'weETH' }],
    ['a network it does not reach', { toChain: 'solana' }],
  ])('is not asked for %s', async (_, params) => {
    expect(await acrossBridgePlugin.getQuote({ ...PARAMS, ...params })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('is not offered when the API refuses, breaks or takes too long', async () => {
    respond({ code: 'unauthenticated', message: 'no' }, 401);
    expect(await acrossBridgePlugin.getQuote(PARAMS)).toBeNull();
    fetchMock.mockRejectedValue(new Error('Network error'));
    expect(await acrossBridgePlugin.getQuote(PARAMS)).toBeNull();
    vi.useFakeTimers();
    hang();
    const quote = acrossBridgePlugin.getQuote(PARAMS);
    await vi.advanceTimersByTimeAsync(8001);
    expect(await quote).toBeNull();
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('test-key');
  });

  const action = (i: number, fields: Record<string, unknown>) => (a: Answer) => {
    Object.assign(a.nextActions[i], fields);
  };
  it.each<[string, (a: Answer) => void]>([
    ['another recipient', (a) => (a.destination.recipient.address = STRANGER)],
    ['the recipient on another network', (a) => (a.destination.recipient.chain.chainId = 8453)],
    ['another token arriving', (a) => (a.destination.token.address = STRANGER)],
    ['another destination network', (a) => (a.destination.token.chainId = 8453)],
    ['another token leaving', (a) => (a.origin.token.address = STRANGER)],
    ['another origin network', (a) => (a.origin.token.chainId = 8453)],
    ['another amount', (a) => (a.origin.amount = '100000001')],
    ['a higher possible charge', (a) => (a.origin.maxAmount = '100000001')],
    ['another payer', (a) => (a.origin.depositor.address = STRANGER)],
    ['a refund to someone else', (a) => (a.refundTo[1].refundAddress.address = STRANGER)],
    ['nothing guaranteed', (a) => (a.destination.minAmount = '0')],
    ['a guarantee above the estimate', (a) => (a.destination.minAmount = '99840001')],
    ['no cost', (a) => Object.assign(a.fee.totalFee, { amountUsd: undefined })],
    ['an order id of another shape', (a) => (a.orderId = '../transfers')],
    ['an unknown deposit contract', action(1, { to: STRANGER })],
    ['an approval for another contract', action(0, { spender: STRANGER })],
    ['ETH on top of a token', action(1, { value: '1' })],
    ['a deposit on another network', action(1, { chainId: 8453 })],
    ['a deposit for another order', action(1, { data: store(`0x${'cd'.repeat(32)}`) })],
    ['a deposit of another token', action(1, { data: store(ORDER_ID, STRANGER) })],
    ['a deposit of another amount', action(1, { data: store(ORDER_ID, USDC_ETHEREUM, 1n) })],
    ['calldata with more at the end', action(1, { data: `${store()}00` })],
    [
      'a deposit of everything approved',
      action(1, {
        data: encodeFunctionData({
          abi,
          functionName: 'storeApproved',
          args: [ORDER_ID, USDC_ETHEREUM, 100_000_000n, 1n],
        }),
      }),
    ],
    ['a different kind of transaction', action(1, { id: 'swap-execute' })],
    ['a signature to collect', (a) => a.nextActions.push({ kind: 'sign_typed_data' })],
    ['a second deposit', (a) => a.nextActions.push({ ...a.nextActions[1] })],
    ['no deposit', (a) => a.nextActions.pop()],
  ])('is refused when it comes back with %s', async (_, change) => {
    const body = answer();
    change(body);
    respond(body);
    expect(await acrossBridgePlugin.getQuote(PARAMS)).toBeNull();
    expect(console.error).toHaveBeenCalled();
  });
});

describe('the transactions to sign', () => {
  const build = async (params = PARAMS) => {
    const quote = await acrossBridgePlugin.getQuote(params);
    if (!quote) throw new Error('no quote');
    // As the cache and the client return it
    return acrossBridgePlugin.buildBridgeTx({
      ...quote,
      rawQuote: JSON.parse(JSON.stringify(quote.rawQuote)),
    });
  };

  it('approve exactly the amount, then deposit it', async () => {
    const body = answer();
    // What is asked of the wallet does not follow the API's allowance.
    body.nextActions[0].amount = (2n ** 256n - 1n).toString();
    respond(body);
    const [approval, deposit, ...rest] = await build();

    expect(rest).toEqual([]);
    expect(approval.to).toBe(USDC_ETHEREUM);
    expect(decodeFunctionData({ abi: erc20Abi, data: approval.data as Hex })).toEqual({
      functionName: 'approve',
      args: [DEPOSIT_CONTRACT, 100_000_000n],
    });
    expect(approval.description).toBe('Approve Across to spend 100 USDC');
    expect(deposit).toEqual({
      chainId: 1,
      to: DEPOSIT_CONTRACT,
      data: store(),
      value: 0n,
      description: 'Bridge 100 USDC via Across',
    });
  });

  it('are the same when an approval is already in place', async () => {
    const body = answer();
    body.nextActions.shift();
    respond(body);
    expect(await build()).toHaveLength(2);
  });

  const eth = (value = '1000000000000000000') => {
    const body = answer();
    const amount = '1000000000000000000';
    body.origin = { ...body.origin, token: token(NATIVE, 1), amount, maxAmount: amount };
    body.destination.token = token(NATIVE, 42161);
    body.destination.amount = body.destination.minAmount = '990000000000000000';
    body.nextActions = [{ ...body.nextActions[1], value, data: store(ORDER_ID, NATIVE, 0n) }];
    return body;
  };
  const ETH_PARAMS = { ...PARAMS, token: 'ETH', amount: '1000000000000000000' };

  it('send ETH as value, with no approval', async () => {
    respond(eth());
    const txs = await build(ETH_PARAMS);
    expect(txs).toHaveLength(1);
    expect(txs[0].value).toBe(10n ** 18n);
  });

  it('never send more ETH than asked', async () => {
    respond(eth('1000000000000000001'));
    expect(await acrossBridgePlugin.getQuote(ETH_PARAMS)).toBeNull();
  });

  it('are refused when the quote was changed since', async () => {
    respond(answer());
    const quote = await acrossBridgePlugin.getQuote(PARAMS);
    if (!quote) throw new Error('no quote');
    const rawQuote = { ...(quote.rawQuote as object), inputAmount: '200000000' };
    await expect(acrossBridgePlugin.buildBridgeTx({ ...quote, rawQuote })).rejects.toThrow();
  });
});

describe('the delivery', () => {
  const poll = (orderId: string | undefined = ORDER_ID) =>
    acrossBridgePlugin.pollStatus('0x123', 'ethereum', { orderId });
  const transfer = (state: string, reason: string, more = {}) => ({
    orderId: ORDER_ID,
    status: { state, reason, isTerminal: state !== 'pending' },
    transactions: [],
    ...more,
  });

  it('is looked up by order id and links to the arrival', async () => {
    respond(
      transfer('completed', 'filled', {
        transactions: [
          { type: 'deposit', transaction: { txnRef: '0x123', chainId: 1 } },
          { type: 'fill', transaction: { txnRef: '0xabc', chainId: 42161 } },
        ],
      }),
    );
    expect(await poll()).toEqual({
      status: 'complete',
      destinationTxHash: '0xabc',
      trackingUrl: 'https://arbiscan.io/tx/0xabc',
    });
    const [url, init] = fetchMock.mock.lastCall ?? [];
    expect(url).toBe(`https://api.across.to/v1/transfers/${ORDER_ID}`);
    expect(init.headers.Authorization).toBe('Bearer test-key');
  });

  it('is pending while it runs, before Across lists it, and when a check fails', async () => {
    respond(transfer('pending', 'finding_relayer'));
    expect(await poll()).toEqual({ status: 'pending' });
    respond({ error: { code: 'not_found.transfer' } }, 404);
    expect(await poll()).toEqual({ status: 'pending' });
    respond({ surprise: true });
    expect(await poll()).toEqual({ status: 'pending' });
    vi.useFakeTimers();
    hang();
    const late = poll();
    await vi.advanceTimersByTimeAsync(8001);
    expect(await late).toEqual({ status: 'pending' });
  });

  it('says on which network a refund arrived', async () => {
    respond(
      transfer('refunded', 'refund_confirmed', {
        transactions: [{ type: 'refund', transaction: { txnRef: '0xdef', chainId: 42161 } }],
      }),
    );
    const status = await poll();
    expect(status.status).toBe('failed');
    expect(status.errorMessage).toContain('returned the funds to your wallet on Arbitrum');
    expect(status.trackingUrl).toBe('https://arbiscan.io/tx/0xdef');
  });

  it('does not promise a refund for a transfer that never took the funds', async () => {
    respond(transfer('failed', 'expired'));
    const status = await poll();
    expect(status.status).toBe('failed');
    expect(status.errorMessage).toContain('did not take the funds');
  });

  it('asks nothing without an order id it can trust, or without a key', async () => {
    expect(await poll('../quotes')).toEqual({ status: 'pending' });
    expect(await acrossBridgePlugin.pollStatus('0x123', 'ethereum')).toEqual({ status: 'pending' });
    vi.stubEnv('ACROSS_API_KEY', '');
    expect(await poll()).toEqual({ status: 'pending' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
