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
import { fetchWithTimeout, withTimeout } from '@/lib/utils/fetch';
import { summarizeHistory, type VaultSample } from '@/lib/vaults/history';
import type { ChainId } from '@/types/shared';
import type { VaultFacts } from '@/types/vaultFacts';
import { getPublicClient } from './rpc';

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

type DepositCheck = { ok: true } | { ok: false; problem: string };

const checks = new Map<string, { check: Promise<DepositCheck>; startedAt: number }>();
type SamplesByVault = (VaultSample | null)[];
const historiesByChainAndDay = new Map<string, Promise<SamplesByVault[]>>();
const blocksByChainAndTime = new Map<string, Promise<bigint>>();

export function resetListedVaults(): void {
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

/** Whether a deposit would go through now. It says nothing about how the vault is doing. */
export async function checkDeposit(
  vault: ListedVault,
  { fresh = false } = {},
): Promise<DepositCheck> {
  const key = `${vault.chain}:${vault.address}`;
  const known = checks.get(key);
  if (!fresh && known && Date.now() - known.startedAt < CACHE_TTL_MS) return known.check;

  const check = withTimeout(tryDeposit(vault), TIME_LIMIT_MS).catch((err): DepositCheck => {
    console.error(`[vaults] could not try a deposit to ${vault.name} on ${vault.chain}:`, err);
    if (checks.get(key)?.check === check) checks.delete(key);
    return {
      ok: false,
      problem: `Verdant could not test a deposit to ${vault.name}. Nothing was sent. Please try again.`,
    };
  });
  checks.set(key, { check, startedAt: Date.now() });
  return check;
}

function tokenOf(vault: ListedVault) {
  const { addresses, decimals } = SUPPORTED_TOKENS[vault.asset];
  return {
    address: addresses[vault.chain] as Hex,
    decimals,
    units: (amount: number) => BigInt(amount) * 10n ** BigInt(decimals),
  };
}

export async function readListedVaultFacts(vault: ListedVault): Promise<VaultFacts> {
  const client = getPublicClient(vault.chain);
  const token = tokenOf(vault);
  const [now, past, worked] = await withTimeout(
    Promise.all([
      readSamples(client, [vault]).then(([sample]) => sample),
      readHistory(client, vault),
      tryWithdrawalByExistingHolders(client, vault, token.address, {
        min: token.units(TRIAL_EXIT_USD.min),
        max: token.units(TRIAL_EXIT_USD.max),
      }),
    ]),
    TIME_LIMIT_MS,
  );
  if (!now) throw new Error(`${vault.name} did not answer`);
  return {
    source: 'the blockchain',
    token: vault.asset,
    deposits: now.deposits / 10 ** token.decimals,
    history: summarizeHistory([...past, now]),
    withdrawals: { kind: 'trial', worked },
  };
}

async function readHistory(client: PublicClient, vault: ListedVault): Promise<VaultSample[]> {
  const today = Math.floor(Date.now() / 1000 / DAY_S) * DAY_S;
  const vaults = LISTED_VAULTS.filter((v) => v.chain === vault.chain);
  const dates = await rememberSuccess(historiesByChainAndDay, `${vault.chain}:${today}`, () =>
    Promise.all(SAMPLE_DAYS.map((days) => readSamples(client, vaults, today - days * DAY_S))),
  );
  const index = vaults.findIndex((v) => v.address === vault.address);
  return dates.flatMap((samples) => samples[index] ?? []);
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
    return {
      at: Number(readAt.result),
      shareValue: Number(shareValue.result),
      deposits: Number(deposits.result),
    };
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
async function tryDeposit(vault: ListedVault): Promise<DepositCheck> {
  const fail = (problem: string): DepositCheck => ({ ok: false, problem });
  if (vault.closed) return fail(`${vault.name} no longer takes deposits here.`);
  const client = getPublicClient(vault.chain);
  const token = tokenOf(vault);
  const spender = vault.address as Hex;
  const amount = token.units(TRIAL_DEPOSIT_USD);

  const asset = await client.readContract({
    address: spender,
    abi: erc4626Abi,
    functionName: 'asset',
  });
  if (!isAddressEqual(asset, token.address)) {
    return fail(`${vault.name} takes a different token than Verdant expects.`);
  }

  const [block] = await client.simulateBlocks({
    blocks: [
      {
        calls: [
          {
            account: TRIAL_DEPOSITOR,
            to: token.address,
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
  const worked = block.calls.length === 2 && block.calls.every((c) => c.status === 'success');
  return worked ? { ok: true } : fail(`${vault.name} does not accept deposits right now.`);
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
