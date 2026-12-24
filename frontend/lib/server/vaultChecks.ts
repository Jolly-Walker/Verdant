import 'server-only';
import {
  type ContractFunctionParameters,
  encodeFunctionData,
  erc20Abi,
  erc4626Abi,
  type Hex,
  isAddressEqual,
  multicall3Abi,
  type PublicClient,
  parseEventLogs,
} from 'viem';
import { mainnet } from 'viem/chains';
import { SUPPORTED_TOKENS } from '@/constants/tokens';
import { LISTED_VAULTS, type ListedVault } from '@/constants/vaults';
import { fetchWithTimeout } from '@/lib/utils/fetch';
import type { ChainId } from '@/types/shared';
import { getPublicClient } from './rpc';

const MIN_DEPOSITS_USD = 5_000_000;
/** The most deposits may fall in 30 days: `-0.25` is a quarter. */
const MAX_DEPOSIT_FALL = -0.25;
const DAY_S = 86_400;
/** How the past year is sampled. A fall that is made good between two samples is not seen. */
const SAMPLE_DAYS = [30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330, 360];

/** Enough shares that rounding hides nothing, whether a share has 6 decimals or 18. */
const SAMPLE_SHARES = 10n ** 24n;

const TRIAL_DEPOSIT_USD = 10_000;
/** The withdrawal tried for each holder: all they have, up to the larger amount. */
const TRIAL_EXIT_USD = { min: 10_000, max: 100_000 };
/** The share of a holding's worth that must arrive, which leaves room for rounding only. */
const MIN_PAID = 0.999;

/** Holds USDC on every chain it is on, so a deposit can be tried from it. This is Morpho's core contract. */
const TRIAL_DEPOSITOR: Hex = '0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb';
/** The same contract on every chain. */
const MULTICALL = mainnet.contracts.multicall3.address;

/** The list of markets waits for these checks, so a slow node must not hold it up for long. */
const TIME_LIMIT_MS = 15_000;
const CACHE_TTL_MS = 5 * 60 * 1000;

export type VaultCheck =
  | {
      ok: true;
      depositsUsd: number;
      /** Decimals: 0.004 is up 0.4%. */
      shareValueChange30d: number;
      depositsChange90d: number;
    }
  | { ok: false; problem: string };

interface Sample {
  /** What a fixed number of shares is worth, in the token's base units. */
  shareValue: bigint;
  deposits: bigint;
}

const checks = new Map<string, { check: Promise<VaultCheck>; startedAt: number }>();
/** By chain and day: for each date, one sample per listed vault. */
const histories = new Map<string, Promise<(Sample | null)[][]>>();
const blocks = new Map<string, Promise<bigint>>();

/** Clears everything remembered, for tests. */
export function resetVaultChecks(): void {
  checks.clear();
  histories.clear();
  blocks.clear();
}

/** Remembers what `load` gives, unless it fails: then the next caller tries again. */
function remember<T>(cache: Map<string, Promise<T>>, key: string, load: () => Promise<T>) {
  const known = cache.get(key);
  if (known) return known;
  const loading = load();
  cache.set(key, loading);
  loading.catch(() => cache.delete(key));
  return loading;
}

/**
 * Whether a vault may be offered for deposits right now. It never throws: what
 * could not be checked has not passed. `fresh` reads today's state again, for use
 * just before a deposit is signed.
 */
export async function checkVault(vault: ListedVault, { fresh = false } = {}): Promise<VaultCheck> {
  const key = `${vault.chain}:${vault.address}`;
  const known = checks.get(key);
  if (!fresh && known && Date.now() - known.startedAt < CACHE_TTL_MS) return known.check;

  const check = withinTime(runChecks(vault)).catch((err): VaultCheck => {
    console.error(`[vaults] could not check ${vault.name} on ${vault.chain}:`, err);
    if (checks.get(key)?.check === check) checks.delete(key);
    return {
      ok: false,
      problem: `Verdant could not check ${vault.name}, so it will not deposit there now. Nothing was sent. Please try again.`,
    };
  });
  checks.set(key, { check, startedAt: Date.now() });
  return check;
}

function withinTime<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('The checks took too long')), TIME_LIMIT_MS);
  });
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}

async function runChecks(vault: ListedVault): Promise<VaultCheck> {
  if (vault.closed) return { ok: false, problem: `${vault.name} no longer takes deposits here.` };
  const client = getPublicClient(vault.chain);
  const token = SUPPORTED_TOKENS[vault.asset];
  const tokenAddress = token.addresses[vault.chain] as Hex;
  const contract = { address: vault.address as Hex, abi: erc4626Abi } as const;
  const units = (usd: number) => BigInt(usd) * 10n ** BigInt(token.decimals);
  const fail = (problem: string): VaultCheck => ({ ok: false, problem });

  const asset = await client.readContract({ ...contract, functionName: 'asset' });
  if (!isAddressEqual(asset, tokenAddress)) {
    return fail(`${vault.name} takes a different token than Verdant expects.`);
  }

  const [now, history, canDeposit, canWithdraw] = await Promise.all([
    readSamples(client, [vault]).then(only),
    readHistory(client, vault),
    tryDeposit(client, vault, tokenAddress, units(TRIAL_DEPOSIT_USD)),
    tryWithdrawal(client, vault, tokenAddress, {
      min: units(TRIAL_EXIT_USD.min),
      max: units(TRIAL_EXIT_USD.max),
    }),
  ]);

  if (!canDeposit) return fail(`${vault.name} does not accept deposits right now.`);
  if (!canWithdraw) {
    return fail(`Verdant could not confirm that ${vault.name} is paying withdrawals right now.`);
  }
  if (now.deposits < units(MIN_DEPOSITS_USD)) {
    return fail(`${vault.name} holds less than $5M, which is the least Verdant accepts.`);
  }
  if (history.some((s) => s.deposits === 0n || s.shareValue === 0n)) {
    return fail(`${vault.name} has not been running for a full year.`);
  }
  const change30d = change(history[0].deposits, now.deposits);
  if (change30d < MAX_DEPOSIT_FALL) {
    return fail(`More than a quarter of the deposits in ${vault.name} left in the past 30 days.`);
  }
  const newestFirst = [now, ...history];
  if (newestFirst.some((s, i) => i > 0 && newestFirst[i - 1].shareValue < s.shareValue)) {
    return fail(`Shares in ${vault.name} became worth less at some point in the past year.`);
  }

  return {
    ok: true,
    depositsUsd: Number(now.deposits) / 10 ** token.decimals,
    shareValueChange30d: change(history[0].shareValue, now.shareValue),
    depositsChange90d: change(history[SAMPLE_DAYS.indexOf(90)].deposits, now.deposits),
  };
}

const change = (from: bigint, to: bigint) => Number(to) / Number(from) - 1;

/**
 * The past does not change, so it is read once a day, and for every listed vault on
 * the chain together: one call per date however many vaults there are.
 */
async function readHistory(client: PublicClient, vault: ListedVault): Promise<Sample[]> {
  const today = Math.floor(Date.now() / 1000 / DAY_S) * DAY_S;
  const vaults = LISTED_VAULTS.filter((v) => v.chain === vault.chain);
  const dates = await remember(histories, `${vault.chain}:${today}`, () =>
    Promise.all(SAMPLE_DAYS.map((days) => readSamples(client, vaults, today - days * DAY_S))),
  );
  const index = vaults.findIndex((v) => v.address === vault.address);
  return dates.map((samples) => found(samples[index]));
}

const only = ([sample]: (Sample | null)[]) => found(sample);

function found(sample: Sample | null | undefined): Sample {
  if (!sample) throw new Error('The vault did not answer');
  return sample;
}

/** One sample per vault, or `null` where the vault itself did not answer. */
async function readSamples(
  client: PublicClient,
  vaults: ListedVault[],
  timestamp?: number,
): Promise<(Sample | null)[]> {
  const blockNumber =
    timestamp === undefined ? undefined : await blockAt(vaults[0].chain, timestamp);
  const contracts: ContractFunctionParameters[] = [
    { address: MULTICALL, abi: multicall3Abi, functionName: 'getCurrentBlockTimestamp' },
    ...vaults.flatMap(({ address }) => {
      const contract = { address: address as Hex, abi: erc4626Abi };
      return [
        { ...contract, functionName: 'convertToAssets', args: [SAMPLE_SHARES] },
        { ...contract, functionName: 'totalAssets' },
      ];
    }),
  ];
  // All in one request, so that the date read belongs to every answer.
  const [readAt, ...answers] = await client.multicall({ blockNumber, batchSize: 0, contracts });
  // Some nodes ignore the block asked for and answer with today's state.
  const asked = timestamp ?? Date.now() / 1000;
  if (readAt.status !== 'success' || Math.abs(Number(readAt.result) - asked) > DAY_S) {
    throw new Error(`Asked for the state at ${asked}, got ${readAt.result}`);
  }
  return vaults.map((_, i) => {
    const [shareValue, deposits] = [answers[i * 2], answers[i * 2 + 1]];
    if (shareValue.status !== 'success' || deposits.status !== 'success') return null;
    return { shareValue: shareValue.result as bigint, deposits: deposits.result as bigint };
  });
}

/** Found by date, because the time between blocks changes over a chain's life. */
function blockAt(chain: ChainId, timestamp: number): Promise<bigint> {
  return remember(blocks, `${chain}:${timestamp}`, async () => {
    const res = await fetchWithTimeout(`https://coins.llama.fi/block/${chain}/${timestamp}`, {
      timeout: 10_000,
    });
    if (!res.ok) throw new Error(`DefiLlama block lookup error: ${res.status}`);
    const { height }: { height?: number } = await res.json();
    if (!height) throw new Error('DefiLlama block lookup has no height');
    return BigInt(height);
  });
}

/** Limits such as a deposit cap are not all reported by the vault, so a deposit is tried. */
async function tryDeposit(
  client: PublicClient,
  vault: ListedVault,
  token: Hex,
  amount: bigint,
): Promise<boolean> {
  const spender = vault.address as Hex;
  const [block] = await client.simulateBlocks({
    blocks: [
      {
        calls: [
          {
            account: TRIAL_DEPOSITOR,
            to: token,
            data: encodeFunctionData({
              abi: erc20Abi,
              functionName: 'approve',
              args: [spender, amount],
            }),
          },
          {
            account: TRIAL_DEPOSITOR,
            to: spender,
            data: encodeFunctionData({
              abi: erc4626Abi,
              functionName: 'deposit',
              args: [amount, TRIAL_DEPOSITOR],
            }),
          },
        ],
      },
    ],
  });
  return block.calls.length === 2 && block.calls.every((call) => call.status === 'success');
}

/**
 * Whether someone already in the vault can take money out and receive it. Trying it
 * right after a deposit would prove nothing, because that deposit would pay for it.
 */
async function tryWithdrawal(
  client: PublicClient,
  vault: ListedVault,
  token: Hex,
  { min, max }: { min: bigint; max: bigint },
): Promise<boolean> {
  const contract = { address: vault.address as Hex, abi: erc4626Abi } as const;
  const holders = vault.holders as Hex[];
  const [[minShares, maxShares], balances] = await Promise.all([
    client.multicall({
      allowFailure: false,
      contracts: [
        { ...contract, functionName: 'convertToShares', args: [min] },
        { ...contract, functionName: 'convertToShares', args: [max] },
      ],
    }),
    client.multicall({
      allowFailure: false,
      contracts: holders.map(
        (holder) => ({ ...contract, functionName: 'balanceOf', args: [holder] }) as const,
      ),
    }),
  ]);
  const exits = holders
    .map((holder, i) => ({
      holder,
      shares: balances[i] < maxShares ? balances[i] : maxShares,
    }))
    .filter(({ shares }) => shares >= minShares);
  if (exits.length === 0) return false;

  const [block] = await client.simulateBlocks({
    blocks: [
      {
        calls: exits.map(({ holder, shares }) => ({
          account: holder,
          to: vault.address as Hex,
          data: encodeFunctionData({
            abi: erc4626Abi,
            functionName: 'redeem',
            args: [shares, holder, holder],
          }),
        })),
      },
    ],
  });
  return exits.some(({ holder, shares }, i) => {
    const call = block.calls[i];
    if (call?.status !== 'success') return false;
    // A call can succeed and only queue the request, so count what arrived.
    const paid = parseEventLogs({ abi: erc20Abi, eventName: 'Transfer', logs: call.logs ?? [] })
      .filter((log) => isAddressEqual(log.address, token) && isAddressEqual(log.args.to, holder))
      .reduce((sum, log) => sum + log.args.value, 0n);
    const owed = (Number(shares) / Number(maxShares)) * Number(max);
    return Number(paid) >= owed * MIN_PAID;
  });
}
