import { encodeAbiParameters, encodeEventTopics, erc20Abi, type Hex } from 'viem';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SUPPORTED_TOKENS } from '@/constants/tokens';
import { LISTED_VAULTS } from '@/constants/vaults';
import { getPublicClient } from '../rpc';
import { checkVault, resetVaultChecks } from '../vaultChecks';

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
  /** Deposits in dollars, and what 1 share is worth, by days ago. */
  deposits: (daysAgo: number) => number;
  share: (daysAgo: number, address?: string) => number;
  /** How far off the asked date the node's answer is, in days. */
  drift: number;
  depositWorks: boolean;
  /** What a holder's withdrawal does, by position in the list. */
  exit: (holder: number) => { works: boolean; paidShare: number };
  holdings: number;
}

let world: World;
const multicall = vi.fn();
const simulateBlocks = vi.fn();
const fetchMock = vi.fn();
vi.stubGlobal('fetch', fetchMock);

beforeEach(() => {
  resetVaultChecks();
  vi.clearAllMocks();
  world = {
    asset: USDC,
    deposits: () => 50_000_000,
    share: (daysAgo) => 1.1 - daysAgo * 0.0001,
    drift: 0,
    depositWorks: true,
    exit: () => ({ works: true, paidShare: 1 }),
    holdings: 1_000_000,
  };

  // The block number doubles as its timestamp, so the fake chain can date any read.
  fetchMock.mockImplementation(async (url: string) => {
    const timestamp = Number(url.split('/').at(-1));
    return { ok: true, json: async () => ({ height: timestamp, timestamp }) };
  });

  multicall.mockImplementation(async ({ contracts, blockNumber, allowFailure = true }) => {
    const nowS = Math.floor(Date.now() / 1000);
    const at = blockNumber === undefined ? nowS : Number(blockNumber) + world.drift * DAY;
    const daysAgo = Math.round((nowS - at) / DAY);
    const answer = ({ address, functionName, args }: Call) => {
      switch (functionName) {
        case 'getCurrentBlockTimestamp':
          return BigInt(at);
        case 'totalAssets':
          return BigInt(Math.round(world.deposits(daysAgo) * 1e6));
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

describe('checkVault', () => {
  it('passes a healthy vault and says how its share value and deposits moved', async () => {
    world.deposits = (daysAgo) => (daysAgo >= 90 ? 200_000_000 : 50_000_000);
    const result = await checkVault(vault);
    expect(result).toMatchObject({ ok: true, depositsUsd: 50_000_000, depositsChange90d: -0.75 });
    expect(result.ok && result.shareValueChange30d).toBeCloseTo(0.0027, 3);
  });

  it.each<[string, () => void, RegExp]>([
    ['takes another token', () => (world.asset = vault.address), /takes a different token/],
    ['refuses a deposit', () => (world.depositWorks = false), /does not accept deposits/],
    ['pays nobody', () => (world.exit = () => ({ works: false, paidShare: 0 })), /withdrawals/],
    [
      // Some vaults queue the request: the call succeeds and no money moves.
      'accepts a withdrawal but sends nothing',
      () => (world.exit = () => ({ works: true, paidShare: 0 })),
      /withdrawals/,
    ],
    [
      'pays a withdrawal short',
      () => (world.exit = () => ({ works: true, paidShare: 0.99 })),
      /withdrawals/,
    ],
    ['has no large holder left to try', () => (world.holdings = 5), /withdrawals/],
    ['is small', () => (world.deposits = () => 4_900_000), /\$5M/],
    [
      'was not there a year ago',
      () => (world.deposits = (d) => (d > 200 ? 0 : 50_000_000)),
      /full year/,
    ],
    [
      'lost over a quarter of its deposits in 30 days',
      () => (world.deposits = (d) => (d >= 30 ? 70_000_000 : 50_000_000)),
      /deposits/,
    ],
    [
      'lost share value months ago, even if it has recovered since',
      () => (world.share = (d) => (d === 180 ? 0.9 : 1.1 - d * 0.0001)),
      /worth less/,
    ],
  ])('fails a vault that %s', async (_, change, reason) => {
    change();
    const result = await checkVault(vault);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.problem).toMatch(reason);
  });

  it("judges each vault on its own past, although a chain's vaults are read together", async () => {
    const [first, second] = LISTED_VAULTS.filter((v) => v.chain === 'ethereum');
    world.share = (d, address) => (address === second.address && d === 180 ? 2 : 1.1 - d * 0.0001);
    world.exit = () => ({ works: true, paidShare: 1 });
    expect((await checkVault(first)).ok).toBe(true);
    const result = await checkVault({ ...second, holders: first.holders });
    expect(!result.ok && result.problem).toMatch(/Spark Savings USDC became worth less/);
  });

  it('fails a vault that is closed to new deposits', async () => {
    const result = await checkVault({ ...vault, closed: true });
    expect(!result.ok && result.problem).toMatch(/no longer takes deposits/);
  });

  it('is satisfied by one holder who is paid, since another may be locked for its own reasons', async () => {
    world.exit = (i) => ({ works: i === 2, paidShare: 1 });
    expect((await checkVault(vault)).ok).toBe(true);
  });

  it('allows a fall in deposits of up to a quarter', async () => {
    world.deposits = (d) => (d >= 30 ? 60_000_000 : 50_000_000);
    expect((await checkVault(vault)).ok).toBe(true);
  });

  it.each<[string, () => void]>([
    // Some nodes ignore the block asked for and answer with today, which hides every fall.
    ['a node answers for another date', () => (world.drift = 5)],
    ['a read fails', () => multicall.mockRejectedValue(new Error('429'))],
    ['the simulation fails', () => simulateBlocks.mockRejectedValue(new Error('down'))],
    ['a past block cannot be found', () => fetchMock.mockResolvedValue({ ok: false, status: 500 })],
  ])('does not pass a vault when %s', async (_, change) => {
    change();
    const result = await checkVault(vault);
    expect(!result.ok && result.problem).toMatch(/could not check/);
  });

  it('keeps an answer for a while, but checks again when asked to', async () => {
    await checkVault(vault);
    const [reads, simulations] = [multicall.mock.calls.length, simulateBlocks.mock.calls.length];
    await checkVault(vault);
    expect(simulateBlocks).toHaveBeenCalledTimes(simulations);

    world.depositWorks = false;
    expect((await checkVault(vault, { fresh: true })).ok).toBe(false);
    // The past does not change, so only today is read again.
    expect(multicall.mock.calls.length - reads).toBeLessThan(5);
  });

  it('gives up on a node that does not answer, so the other markets still load', async () => {
    vi.useFakeTimers();
    try {
      simulateBlocks.mockReturnValue(new Promise(() => {}));
      const result = checkVault(vault);
      await vi.advanceTimersByTimeAsync(20_000);
      expect(await result).toMatchObject({ ok: false });
    } finally {
      vi.useRealTimers();
    }
  });

  it('tries again after a check that could not run', async () => {
    simulateBlocks.mockRejectedValueOnce(new Error('down'));
    expect((await checkVault(vault)).ok).toBe(false);
    expect((await checkVault(vault)).ok).toBe(true);
  });
});
