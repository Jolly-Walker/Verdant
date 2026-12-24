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
const LOWEST_30_DAY_DEPOSIT_CHANGE = -0.25;
const DAY_S = 86_400;
const SAMPLE_DAYS = [30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330, 360];

const MOST_SHARE_DECIMALS = 18n;
const SAMPLE_SHARES = 1_000_000n * 10n ** MOST_SHARE_DECIMALS;

const TRIAL_DEPOSIT_USD = 10_000;
const TRIAL_EXIT_USD = { min: 10_000, max: 100_000 };
const PAID_IN_FULL_WITHIN_ROUNDING = 0.999;

/** Morpho's core contract, which holds USDC on every chain it is on. */
const TRIAL_DEPOSITOR: Hex = '0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb';
const MULTICALL_ON_EVERY_CHAIN = mainnet.contracts.multicall3.address;

const TIME_LIMIT_MS = 15_000;
const CACHE_TTL_MS = 5 * 60 * 1000;

type VaultCheck =
  | {
      ok: true;
      depositsUsd: number;
      /** As a fraction: 0.004 is up 0.4%. */
      shareValueChange30d: number;
      depositsChange90d: number;
    }
  | { ok: false; problem: string };

interface Sample {
  /** What `SAMPLE_SHARES` are worth, in the token's base units. */
  shareValue: bigint;
  deposits: bigint;
}

const checks = new Map<string, { check: Promise<VaultCheck>; startedAt: number }>();
type SamplesByVault = (Sample | null)[];
const historiesByChainAndDay = new Map<string, Promise<SamplesByVault[]>>();
const blocksByChainAndTime = new Map<string, Promise<bigint>>();

export function resetVaultChecks(): void {
  checks.clear();
  historiesByChainAndDay.clear();
  blocksByChainAndTime.clear();
}

function rememberSuccess<T>(cache: Map<string, Promise<T>>, key: string, load: () => Promise<T>) {
  const known = cache.get(key);
  if (known) return known;
  const loading = load();
  cache.set(key, loading);
  loading.catch(() => cache.delete(key));
  return loading;
}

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
    tryWithdrawalByExistingHolders(client, vault, tokenAddress, {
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
  if (change30d < LOWEST_30_DAY_DEPOSIT_CHANGE) {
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

async function readHistory(client: PublicClient, vault: ListedVault): Promise<Sample[]> {
  const today = Math.floor(Date.now() / 1000 / DAY_S) * DAY_S;
  const vaults = LISTED_VAULTS.filter((v) => v.chain === vault.chain);
  const dates = await rememberSuccess(historiesByChainAndDay, `${vault.chain}:${today}`, () =>
    Promise.all(SAMPLE_DAYS.map((days) => readSamples(client, vaults, today - days * DAY_S))),
  );
  const index = vaults.findIndex((v) => v.address === vault.address);
  return dates.map((samples) => found(samples[index]));
}

const only = ([sample]: SamplesByVault) => found(sample);

function found(sample: Sample | null | undefined): Sample {
  if (!sample) throw new Error('The vault did not answer');
  return sample;
}

async function readSamples(
  client: PublicClient,
  vaults: ListedVault[],
  timestamp?: number,
): Promise<SamplesByVault> {
  const blockNumber =
    timestamp === undefined ? undefined : await blockAt(vaults[0].chain, timestamp);
  const contracts: ContractFunctionParameters[] = [
    {
      address: MULTICALL_ON_EVERY_CHAIN,
      abi: multicall3Abi,
      functionName: 'getCurrentBlockTimestamp',
    },
    ...vaults.flatMap(({ address }) => {
      const contract = { address: address as Hex, abi: erc4626Abi };
      return [
        { ...contract, functionName: 'convertToAssets', args: [SAMPLE_SHARES] },
        { ...contract, functionName: 'totalAssets' },
      ];
    }),
  ];
  const inOneRequest = { batchSize: 0 };
  const [readAt, ...answers] = await client.multicall({ blockNumber, contracts, ...inOneRequest });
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

function blockAt(chain: ChainId, timestamp: number): Promise<bigint> {
  return rememberSuccess(blocksByChainAndTime, `${chain}:${timestamp}`, async () => {
    const res = await fetchWithTimeout(`https://coins.llama.fi/block/${chain}/${timestamp}`, {
      timeout: 10_000,
    });
    if (!res.ok) throw new Error(`DefiLlama block lookup error: ${res.status}`);
    const { height }: { height?: number } = await res.json();
    if (!height) throw new Error('DefiLlama block lookup has no height');
    return BigInt(height);
  });
}

/** Vaults do not report every limit, such as a deposit cap, so a deposit is tried. */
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

async function tryWithdrawalByExistingHolders(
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
    // Some vaults accept a call and only queue the withdrawal, so count what arrived.
    const paid = parseEventLogs({ abi: erc20Abi, eventName: 'Transfer', logs: call.logs ?? [] })
      .filter((log) => isAddressEqual(log.address, token) && isAddressEqual(log.args.to, holder))
      .reduce((sum, log) => sum + log.args.value, 0n);
    const owed = (Number(shares) / Number(maxShares)) * Number(max);
    return Number(paid) >= owed * PAID_IN_FULL_WITHIN_ROUNDING;
  });
}
