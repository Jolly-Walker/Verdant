import { decodeFunctionData, erc20Abi, erc4626Abi, type Hex } from 'viem';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SUPPORTED_TOKENS } from '@/constants/tokens';
import { LISTED_VAULTS } from '@/constants/vaults';
import { fetchPoolApys } from '@/lib/data/defillama';
import { fetchTokenPrices } from '@/lib/data/prices';
import { getPublicClient } from '@/lib/server/rpc';
import { checkVault } from '@/lib/server/vaultChecks';
import type { TxBuildParams } from '@/types/shared';
import { PROTOCOL_REGISTRY } from '..';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/server/rpc', () => ({ getPublicClient: vi.fn() }));
vi.mock('@/lib/server/vaultChecks', () => ({ checkVault: vi.fn() }));
vi.mock('@/lib/data/prices', () => ({ fetchTokenPrices: vi.fn() }));
vi.mock('@/lib/data/defillama', async (original) => ({
  ...(await original<typeof import('@/lib/data/defillama')>()),
  fetchPoolApys: vi.fn(),
}));

const USER = '0x1234567890123456789012345678901234567890';
const USDC = SUPPORTED_TOKENS.USDC.addresses.ethereum!;
const [vault] = LISTED_VAULTS;
const healthy = {
  ok: true,
  depositsUsd: 1,
  shareValueChange30d: 0.004,
  depositsChange90d: 0,
} as const;

const multicall = vi.fn();
const plugin = PROTOCOL_REGISTRY.erc4626;

const build = (fields: Partial<TxBuildParams> = {}) =>
  plugin.builder.buildTx({
    action: 'supply',
    protocol: 'erc4626',
    chain: 'ethereum',
    asset: 'USDC',
    amount: '1000000000',
    userAddress: USER,
    ...fields,
    extraParams: { isWei: true, vaultAddress: vault.address, ...fields.extraParams },
  });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getPublicClient).mockReturnValue({ multicall } as unknown as ReturnType<
    typeof getPublicClient
  >);
  vi.mocked(checkVault).mockResolvedValue(healthy);
});

describe('deposit', () => {
  it('approves the exact amount, then deposits it for the user', async () => {
    const [approve, deposit, ...rest] = await build();
    expect(rest).toEqual([]);
    expect(approve.to).toBe(USDC);
    expect(decodeFunctionData({ abi: erc20Abi, data: approve.data as Hex })).toEqual({
      functionName: 'approve',
      args: [vault.address, 1_000_000_000n],
    });
    expect(deposit.to).toBe(vault.address);
    expect(decodeFunctionData({ abi: erc4626Abi, data: deposit.data as Hex })).toEqual({
      functionName: 'deposit',
      args: [1_000_000_000n, USER],
    });
    expect(deposit.description).toContain('Fluid USDC');
  });

  it('checks the vault again, not from memory', async () => {
    await build();
    expect(checkVault).toHaveBeenCalledWith(vault, { fresh: true });
  });

  it('refuses when a check fails, and says which', async () => {
    vi.mocked(checkVault).mockResolvedValue({ ok: false, problem: 'It shrank.' });
    await expect(build()).rejects.toThrow('It shrank.');
  });

  it.each<[string, Partial<TxBuildParams>]>([
    ['a vault that is not listed', { extraParams: { vaultAddress: USER } }],
    ['a listed vault on another chain', { chain: 'base' }],
    ['a token the vault does not take', { asset: 'USDT' }],
    ['no vault at all', { extraParams: { vaultAddress: undefined } }],
  ])('refuses %s', async (_, fields) => {
    await expect(build(fields)).rejects.toThrow(/not on Verdant's list/);
    expect(checkVault).not.toHaveBeenCalled();
  });

  it('refuses an open-ended amount', async () => {
    await expect(build({ amount: 'max' })).rejects.toThrow(/amount/);
  });
});

describe('withdraw', () => {
  /** 1,000 shares worth 1.2 USDC each. */
  const holds = (shares: bigint, assets: bigint) =>
    multicall.mockResolvedValueOnce([shares]).mockResolvedValueOnce([assets]);
  const decode = (data: string) => decodeFunctionData({ abi: erc4626Abi, data: data as Hex });

  it('takes out exactly what was asked for', async () => {
    holds(1_000_000_000n, 1_200_000_000n);
    const [tx, ...rest] = await build({ action: 'withdraw', amount: '500000000' });
    expect(rest).toEqual([]);
    expect(tx.to).toBe(vault.address);
    expect(decode(tx.data)).toEqual({
      functionName: 'withdraw',
      args: [500_000_000n, USER, USER],
    });
  });

  it.each([
    ['everything is asked for', '1200000000'],
    ['only interest earned since would be left behind', '1199900000'],
    ['the amount is "max"', 'max'],
  ])('redeems every share when %s', async (_, amount) => {
    holds(1_000_000_000n, 1_200_000_000n);
    const [tx] = await build({ action: 'withdraw', amount });
    expect(decode(tx.data)).toEqual({
      functionName: 'redeem',
      args: [1_000_000_000n, USER, USER],
    });
  });

  it('is never held up by the checks that guard deposits', async () => {
    holds(1_000_000_000n, 1_200_000_000n);
    vi.mocked(checkVault).mockResolvedValue({ ok: false, problem: 'It shrank.' });
    expect(await build({ action: 'withdraw' })).toHaveLength(1);
    expect(checkVault).not.toHaveBeenCalled();
  });

  it('refuses more than is held, since later steps would count on it arriving', async () => {
    holds(1_000_000_000n, 1_200_000_000n);
    await expect(build({ action: 'withdraw', amount: '5000000000' })).rejects.toThrow(
      /You have 1,200 USDC in Fluid USDC/,
    );
  });

  it('refuses when nothing is held there', async () => {
    holds(0n, 0n);
    await expect(build({ action: 'withdraw' })).rejects.toThrow(/nothing in/);
  });

  it('refuses a vault that is not listed', async () => {
    await expect(
      build({ action: 'withdraw', extraParams: { vaultAddress: USER } }),
    ).rejects.toThrow(/not on Verdant's list/);
  });
});

describe('positions', () => {
  const ethVaults = LISTED_VAULTS.filter((v) => v.chain === 'ethereum');

  it('reads each vault the user holds, at its own rate', async () => {
    multicall
      .mockResolvedValueOnce(ethVaults.map((_, i) => (i === 1 ? 0n : 1_000_000_000n)))
      .mockResolvedValueOnce(ethVaults.filter((_, i) => i !== 1).map(() => 1_200_000_000n));
    vi.mocked(fetchTokenPrices).mockResolvedValue({ 'coingecko:usd-coin': 0.999 });
    vi.mocked(fetchPoolApys).mockResolvedValue([{ pool: vault.poolId, apy: 4.8 }] as Awaited<
      ReturnType<typeof fetchPoolApys>
    >);

    const positions = await plugin.fetcher.fetchPositions(USER, 'ethereum');
    expect(positions).toHaveLength(ethVaults.length - 1);
    expect(positions[0]).toMatchObject({
      protocol: 'erc4626',
      chain: 'ethereum',
      asset: 'USDC',
      assetAddress: USDC,
      amount: 1200,
      positionType: 'supply',
      metadata: { vaultAddress: vault.address, vaultName: 'Fluid USDC' },
    });
    expect(positions[0].amountUsd).toBeCloseTo(1198.8);
    expect(positions[0].currentApy).toBeCloseTo(0.048);
    expect(new Set(positions.map((p) => p.id)).size).toBe(positions.length);
    // Unknown is 0 across the app, and callers read it that way.
    expect(positions[1].currentApy).toBe(0);
  });

  it('still shows what is held when the rate feed is down', async () => {
    multicall
      .mockResolvedValueOnce(ethVaults.map(() => 1_000_000_000n))
      .mockResolvedValueOnce(ethVaults.map(() => 1_200_000_000n));
    vi.mocked(fetchTokenPrices).mockResolvedValue({ 'coingecko:usd-coin': 1 });
    vi.mocked(fetchPoolApys).mockRejectedValue(new Error('down'));
    expect(await plugin.fetcher.fetchPositions(USER, 'ethereum')).toHaveLength(ethVaults.length);
  });

  it('still shows what is held when prices are down', async () => {
    multicall
      .mockResolvedValueOnce(ethVaults.map(() => 1_000_000_000n))
      .mockResolvedValueOnce(ethVaults.map(() => 1_200_000_000n));
    vi.mocked(fetchTokenPrices).mockRejectedValue(new Error('down'));
    vi.mocked(fetchPoolApys).mockResolvedValue([]);
    const positions = await plugin.fetcher.fetchPositions(USER, 'ethereum');
    expect(positions[0]).toMatchObject({ amount: 1200, amountUsd: 0 });
  });

  it('asks for nothing more when nothing is held', async () => {
    multicall.mockResolvedValueOnce(ethVaults.map(() => 0n));
    expect(await plugin.fetcher.fetchPositions(USER, 'ethereum')).toEqual([]);
    expect(fetchTokenPrices).not.toHaveBeenCalled();
  });
});

it('lets people leave a vault that is closed to new deposits', async () => {
  vault.closed = true;
  try {
    multicall.mockResolvedValueOnce([1_000_000_000n]).mockResolvedValueOnce([1_200_000_000n]);
    expect(await build({ action: 'withdraw', amount: 'max' })).toHaveLength(1);
  } finally {
    delete vault.closed;
  }
});

it('lists each vault once, with real addresses', () => {
  expect(new Set(LISTED_VAULTS.map((v) => `${v.chain}:${v.address.toLowerCase()}`)).size).toBe(
    LISTED_VAULTS.length,
  );
  for (const v of LISTED_VAULTS) {
    expect(v.address).toMatch(/^0x[0-9a-fA-F]{40}$/);
    expect(SUPPORTED_TOKENS[v.asset].addresses[v.chain]).toBeTruthy();
    expect(plugin.supportedChains).toContain(v.chain);
  }
});
