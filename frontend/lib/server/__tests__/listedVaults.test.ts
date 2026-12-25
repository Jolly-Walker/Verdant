import { encodeAbiParameters, encodeEventTopics, erc20Abi, type Hex } from 'viem';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SUPPORTED_TOKENS } from '@/constants/tokens';
import { LISTED_VAULTS } from '@/constants/vaults';
import { checkDeposit, readListedVaultFacts, resetListedVaults } from '../listedVaults';
import { getPublicClient } from '../rpc';

vi.mock('server-only', () => ({}));
vi.mock('../rpc', () => ({ getPublicClient: vi.fn() }));

const DAY = 86_400;
const vault = LISTED_VAULTS[0];
const USDC = SUPPORTED_TOKENS.USDC.addresses.ethereum!;

interface Call {
  address: string;
  functionName: string;
  args?: unknown[];
}

interface World {
  asset: string;
  depositsUsd: (daysAgo: number) => number;
  share: (daysAgo: number, address?: string) => number;
  daysOffAsked: number;
  depositWorks: boolean;
  exit: (holder: number) => { works: boolean; paidShare: number };
  holdings: number;
}

let world: World;
const multicall = vi.fn();
const simulateBlocks = vi.fn();
const fetchMock = vi.fn();
vi.stubGlobal('fetch', fetchMock);

afterEach(() => {
  vi.useRealTimers();
});

beforeEach(() => {
  vi.setSystemTime('2026-01-01T00:00:00Z');
  resetListedVaults();
  vi.clearAllMocks();
  world = {
    asset: USDC,
    depositsUsd: () => 50_000_000,
    share: (daysAgo) => 1.1 - daysAgo * 0.0001,
    daysOffAsked: 0,
    depositWorks: true,
    exit: () => ({ works: true, paidShare: 1 }),
    holdings: 1_000_000,
  };

  fetchMock.mockImplementation(async (url: string) => {
    const timestamp = Number(url.split('/').at(-1));
    return { ok: true, json: async () => ({ height: timestamp, timestamp }) };
  });

  multicall.mockImplementation(async ({ contracts, blockNumber, allowFailure = true }) => {
    const nowS = Math.floor(Date.now() / 1000);
    const at = blockNumber === undefined ? nowS : Number(blockNumber) + world.daysOffAsked * DAY;
    const daysAgo = Math.floor((nowS - at) / DAY);
    const answer = ({ address, functionName, args }: Call) => {
      switch (functionName) {
        case 'getCurrentBlockTimestamp':
          return BigInt(at);
        case 'totalAssets':
          return BigInt(Math.round(world.depositsUsd(daysAgo) * 1e6));
        case 'convertToAssets':
          return BigInt(Math.round(Number(args?.[0]) * world.share(daysAgo, address)));
        case 'balanceOf':
          return BigInt(Math.round((world.holdings * 1e6) / world.share(0)));
        case 'convertToShares':
          return BigInt(Math.round(Number(args?.[0]) / world.share(0)));
        default:
          throw new Error(`unexpected read ${functionName}`);
      }
    };
    return contracts.map((c: Call) =>
      allowFailure ? { status: 'success', result: answer(c) } : answer(c),
    );
  });

  simulateBlocks.mockImplementation(async ({ blocks }) => {
    const { calls } = blocks[0];
    const isExit = vault.holders.includes(calls[0].account);
    if (!isExit) {
      return [
        {
          calls: calls.map(() => ({
            status: world.depositWorks ? 'success' : 'failure',
            data: '0x',
            logs: [],
          })),
        },
      ];
    }
    return [
      {
        calls: calls.map((c: { account: Hex }) => {
          const { works, paidShare } = world.exit(vault.holders.indexOf(c.account));
          const paid = BigInt(Math.round(100_000 * 1e6 * paidShare));
          return {
            status: works ? 'success' : 'failure',
            data: '0x',
            logs: works
              ? [
                  {
                    address: USDC.toLowerCase(),
                    topics: encodeEventTopics({
                      abi: erc20Abi,
                      eventName: 'Transfer',
                      args: { from: vault.address as Hex, to: c.account },
                    }),
                    data: encodeAbiParameters([{ type: 'uint256' }], [paid]),
                  },
                ]
              : [],
          };
        }),
      },
    ];
  });

  vi.mocked(getPublicClient).mockReturnValue({
    multicall,
    simulateBlocks,
    readContract: async () => world.asset,
  } as unknown as ReturnType<typeof getPublicClient>);
});

const problemOf = async (...args: Parameters<typeof checkDeposit>) => {
  const result = await checkDeposit(...args);
  return result.ok ? null : result.problem;
};

describe('checkDeposit', () => {
  it.each<[string, () => void]>([
    ['is small', () => (world.depositsUsd = () => 10_000)],
    ['is new', () => (world.depositsUsd = (d) => (d > 20 ? 0 : 50_000_000))],
    ['is losing deposits', () => (world.depositsUsd = (d) => (d >= 30 ? 90_000_000 : 50_000_000))],
    ['lost share value', () => (world.share = (d) => (d >= 30 ? 1.1 : 0.8))],
  ])('leaves it to the user whether to deposit in a vault that %s', async (_, change) => {
    change();
    expect(await problemOf(vault)).toBeNull();
  });

  it.each<[string, () => void, RegExp]>([
    ['takes another token', () => (world.asset = vault.address), /takes a different token/],
    ['refuses a deposit', () => (world.depositWorks = false), /does not accept deposits/],
    [
      'cannot be reached',
      () => simulateBlocks.mockRejectedValue(new Error('down')),
      /could not test a deposit/,
    ],
  ])('refuses a deposit that would not go through, when a vault %s', async (_, change, reason) => {
    change();
    expect(await problemOf(vault)).toMatch(reason);
  });

  it('refuses a vault that is closed to new deposits', async () => {
    expect(await problemOf({ ...vault, closed: true })).toMatch(/no longer takes deposits/);
  });

  it('keeps an answer for a while, but tries again when asked to', async () => {
    await checkDeposit(vault);
    await checkDeposit(vault);
    expect(simulateBlocks).toHaveBeenCalledTimes(1);

    world.depositWorks = false;
    expect(await problemOf(vault, { fresh: true })).toMatch(/does not accept deposits/);
  });

  it('gives up on a node that does not answer, so the other markets still load', async () => {
    vi.useFakeTimers();
    simulateBlocks.mockReturnValue(new Promise(() => {}));
    const problem = problemOf(vault);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await problem).toMatch(/could not test/);
  });

  it('tries again after a deposit that could not be tried', async () => {
    simulateBlocks.mockRejectedValueOnce(new Error('down'));
    expect(await problemOf(vault)).not.toBeNull();
    expect(await problemOf(vault)).toBeNull();
  });
});

describe('readListedVaultFacts', () => {
  it('tells what the vault holds and how it has moved, losses included', async () => {
    world.depositsUsd = (d) => (d >= 90 ? 200_000_000 : 50_000_000);
    world.share = (d) => (d > 180 ? 1 : 0.8);
    const facts = await readListedVaultFacts(vault);
    expect(facts).toMatchObject({ token: 'USDC', deposits: 50_000_000 });
    expect(facts.history).toMatchObject({ days: 360, depositsChange90d: -0.75 });
    expect(facts.history?.worstFall).toBeCloseTo(0.2);
    expect(facts.history?.shareValueChange30d).toBeCloseTo(0);
  });

  it.each<[string, () => void, boolean]>([
    ['pays', () => {}, true],
    [
      'pays one holder, since another may be locked for its own reasons',
      () => (world.exit = (i) => ({ works: i === 2, paidShare: 1 })),
      true,
    ],
    ['pays nobody', () => (world.exit = () => ({ works: false, paidShare: 0 })), false],
    ['only queues a withdrawal', () => (world.exit = () => ({ works: true, paidShare: 0 })), false],
    ['pays short', () => (world.exit = () => ({ works: true, paidShare: 0.99 })), false],
    ['has no large holder left to try', () => (world.holdings = 5), false],
  ])('says whether a withdrawal works, when a vault %s', async (_, change, worked) => {
    change();
    expect((await readListedVaultFacts(vault)).withdrawals).toEqual({ kind: 'trial', worked });
  });

  it("gives each vault its own past, although a chain's vaults are read together", async () => {
    const [first, second] = LISTED_VAULTS.filter((v) => v.chain === 'ethereum');
    world.share = (d, address) => (address === second.address && d === 180 ? 2 : 1);
    expect((await readListedVaultFacts(first)).history?.worstFall).toBe(0);
    const facts = await readListedVaultFacts({ ...second, holders: first.holders });
    expect(facts.history?.worstFall).toBeCloseTo(0.5);
  });

  it.each<[string, () => void]>([
    ['a node answers for another date', () => (world.daysOffAsked = 5)],
    ['a read fails', () => multicall.mockRejectedValue(new Error('429'))],
    ['a past block cannot be found', () => fetchMock.mockResolvedValue({ ok: false, status: 500 })],
  ])('gives no facts rather than wrong ones when %s', async (_, change) => {
    change();
    await expect(readListedVaultFacts(vault)).rejects.toThrow();
  });
});
