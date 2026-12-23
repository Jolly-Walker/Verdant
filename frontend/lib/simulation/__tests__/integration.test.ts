import {
  createPublicClient,
  custom,
  encodeAbiParameters,
  encodeErrorResult,
  encodeEventTopics,
  erc20Abi,
  type Hex,
  numberToHex,
  parseAbi,
} from 'viem';
import { mainnet } from 'viem/chains';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getPublicClient } from '@/lib/server/rpc';
import { getSolanaConnection } from '@/lib/server/solana';
import { simulateTransaction, simulateTransactions } from '../simulate';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/server/rpc', () => ({ getPublicClient: vi.fn() }));
vi.mock('@/lib/server/solana', () => ({ getSolanaConnection: vi.fn() }));

const WALLET = '0x1234567890123456789012345678901234567890';
const POOL = '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2';
const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const NATIVE = '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';

const transfer = (token: string, from: string, to: string, value: bigint) => ({
  address: token,
  topics: encodeEventTopics({
    abi: erc20Abi,
    eventName: 'Transfer',
    args: { from: from as Hex, to: to as Hex },
  }),
  data: encodeAbiParameters([{ type: 'uint256' }], [value]),
  blockNumber: '0x1',
  logIndex: '0x0',
  transactionIndex: '0x0',
});
const ok = (logs: unknown[] = [], gas = 21000) => ({
  status: '0x1',
  returnData: '0x',
  gasUsed: numberToHex(gas),
  logs,
});
const reverted = (returnData: Hex) => ({
  status: '0x0',
  returnData,
  gasUsed: '0x5208',
  logs: [],
  error: { code: 3, message: 'execution reverted' },
});

/** What the node answers. The viem client in between is the real one. */
let calls: unknown[] | Error;
let code: Hex;
const request = vi.fn(async ({ method }: { method: string; params?: unknown }) => {
  if (method === 'eth_getCode') return code;
  if (method !== 'eth_simulateV1') throw new Error(`unexpected ${method}`);
  if (calls instanceof Error) throw calls;
  return [{ number: '0x1', timestamp: '0x1', gasLimit: '0x1', gasUsed: '0x1', calls }];
});

beforeEach(() => {
  calls = [ok()];
  code = '0x60';
  request.mockClear();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.mocked(getPublicClient).mockReturnValue(
    createPublicClient({ chain: mainnet, transport: custom({ request }, { retryCount: 0 }) }),
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const approve = { to: USDC, data: '0x095ea7b3', value: 0n };
const supply = { to: POOL, data: '0x617ba037', value: 0n };
const both = { chain: 'ethereum' as const, from: WALLET, transactions: [approve, supply] };
const one = { chain: 'ethereum' as const, from: WALLET, to: POOL, data: '0x617ba037', value: '0' };

describe('simulateTransactions', () => {
  it('runs an approval and the deposit that needs it in one block, in order', async () => {
    calls = [ok([], 46000), ok([transfer(USDC, WALLET, POOL, 100_000_000n)], 210000)];
    const result = await simulateTransactions(both);
    expect(result).toMatchObject({ success: true, gasEstimate: 256000n });
    // Base units: only the screen divides by the decimals.
    expect(result.stateChanges).toEqual([
      {
        asset: 'USDC',
        assetAddress: USDC.toLowerCase(),
        change: '-100000000',
        type: 'balance',
        decimals: 6,
        chainId: 'ethereum',
      },
    ]);

    const sent = request.mock.calls.find(([c]) => c.method === 'eth_simulateV1')?.[0].params;
    expect(sent).toMatchObject([
      {
        blockStateCalls: [
          {
            calls: [
              { from: WALLET, to: USDC, data: '0x095ea7b3' },
              { from: WALLET, to: POOL, data: '0x617ba037' },
            ],
          },
        ],
      },
      'latest',
    ]);
  });

  it('fails when any of them reverts, with the reason', async () => {
    const data = encodeErrorResult({
      abi: parseAbi(['error Error(string)']),
      args: ['ERC20: transfer amount exceeds balance'],
    });
    calls = [ok(), reverted(data)];
    expect(await simulateTransactions(both)).toMatchObject({
      success: false,
      revertReason: 'ERC20: transfer amount exceeds balance',
      revertData: data,
    });
  });

  it('adds up what a token does across the calls, and counts native ETH', async () => {
    calls = [
      ok([transfer(USDC, WALLET, POOL, 100n), transfer(USDC, POOL, WALLET, 30n)]),
      ok([transfer(NATIVE, WALLET, POOL, 5n), transfer(USDC, POOL, POOL, 9n)]),
    ];
    const { stateChanges } = await simulateTransactions(both);
    expect(stateChanges?.map((c) => [c.asset, c.change, c.decimals])).toEqual([
      ['USDC', '-70', 6],
      ['ETH', '-5', 18],
    ]);
  });

  it('says a token it cannot read moved, without guessing how much', async () => {
    calls = [ok([transfer(POOL, POOL, WALLET, 7n)])];
    const { stateChanges } = await simulateTransaction(one);
    expect(stateChanges?.[0]).toMatchObject({ asset: '0x8787...a4e2', change: 'Some' });
  });

  it('refuses calldata for an address that is not a contract', async () => {
    code = '0x';
    const result = await simulateTransaction(one);
    expect(result.success).toBe(false);
    expect(result.revertReason).toContain('not a contract');
    expect(request.mock.calls.some(([c]) => c.method === 'eth_simulateV1')).toBe(false);
  });

  it('fails when the node cannot simulate, or answers for too few calls', async () => {
    calls = new Error('Network timeout');
    expect((await simulateTransaction(one)).success).toBe(false);
    calls = [ok()];
    expect((await simulateTransactions(both)).success).toBe(false);
    expect((await simulateTransactions({ ...both, transactions: [] })).success).toBe(false);
  });

  it('decodes a known custom error', async () => {
    calls = [reverted('0x13be252b')];
    expect((await simulateTransaction(one)).revertReason).toContain('allowance');
  });
});

describe('the Tenderly fallback', () => {
  const answer = (simulation_results: unknown[]) => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) =>
      Response.json({ simulation_results }),
    );
    vi.stubGlobal('fetch', fetch);
    return fetch;
  };
  beforeEach(() => {
    vi.stubEnv('TENDERLY_ACCESS_KEY', 'test-key');
    vi.stubEnv('TENDERLY_ACCOUNT_SLUG', 'test-acc');
    vi.stubEnv('TENDERLY_PROJECT_SLUG', 'test-proj');
    calls = new Error('method not supported');
  });

  it('simulates the same transactions as one bundle', async () => {
    const fetch = answer([
      { transaction: { status: true, gas_used: 46000 } },
      { transaction: { status: true, gas_used: 50000 } },
    ]);
    expect(await simulateTransactions(both)).toMatchObject({ success: true, gasEstimate: 96000n });
    expect(fetch.mock.calls[0][0]).toContain('/simulate-bundle');
    expect(JSON.parse(String(fetch.mock.calls[0][1].body)).simulations).toHaveLength(2);
  });

  it('fails when the bundle stopped early', async () => {
    answer([{ transaction: { status: true, gas_used: 46000 } }]);
    expect((await simulateTransactions(both)).success).toBe(false);
    answer([{ transaction: { status: false, error_message: 'out of funds' } }]);
    expect((await simulateTransactions(both)).revertReason).toBe('out of funds');
  });
});

it('returns success: false for a failed Solana simulation', async () => {
  vi.mocked(getSolanaConnection).mockReturnValue({
    simulateTransaction: vi.fn(),
  } as unknown as ReturnType<typeof getSolanaConnection>);
  const result = await simulateTransaction({ ...one, chain: 'solana', data: 'base64tx==' });
  expect(result.success).toBe(false);
  expect(result.revertReason).toBeDefined();
});
