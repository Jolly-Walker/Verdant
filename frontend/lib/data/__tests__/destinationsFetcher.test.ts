import { beforeEach, describe, expect, it, vi } from 'vitest';

// Mock server-only before other imports
vi.mock('server-only', () => ({}));

import { LISTED_VAULTS } from '@/constants/vaults';
import { checkVault } from '@/lib/server/vaultChecks';
import * as defillama from '../defillama';
import { fetchDepositDestinations } from '../destinationsFetcher';
import { fetchListedMorphoVaults } from '../morphoApi';

vi.mock('../morphoApi', () => ({ fetchListedMorphoVaults: vi.fn() }));
vi.mock('@/lib/server/vaultChecks', () => ({ checkVault: vi.fn() }));

vi.mock('../defillama', () => {
  return {
    fetchPoolApys: vi.fn(),
  };
});

/** Pools with only the fields DefiLlama's public feed returns: no `audits`, no `category`. */
function given(pools: Partial<defillama.DefillamaPool>[]) {
  vi.spyOn(defillama, 'fetchPoolApys').mockResolvedValue(
    pools.map((p, i) => ({
      pool: `pool-${i}`,
      project: 'aave-v3',
      chain: 'Ethereum',
      symbol: 'USDC',
      apy: 5,
      tvlUsd: 2_000_000,
      exposure: 'single',
      poolMeta: null,
      ...p,
    })) as defillama.DefillamaPool[],
  );
}

describe('fetchDepositDestinations', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(checkVault).mockResolvedValue({ ok: false, problem: 'not under test' });
  });

  it('filters by TVL floor ($1,000,000)', async () => {
    const mockPools: Partial<defillama.DefillamaPool>[] = [
      {
        pool: 'pool-1',
        project: 'aave-v3',
        chain: 'Ethereum',
        symbol: 'USDC',
        apy: 5.0,
        apyBase: 5.0,
        apyReward: null,
        apyMean30d: null,
        tvlUsd: 2_000_000,
        stablecoin: true,
        exposure: 'single',
        poolMeta: null,
        underlyingTokens: ['0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48'],
        rewardTokens: null,
        ilRisk: 'no',
        category: 'Lending',
      },
      {
        pool: 'pool-2',
        project: 'aave-v3',
        chain: 'Ethereum',
        symbol: 'USDC',
        apy: 5.0,
        apyBase: 5.0,
        apyReward: null,
        apyMean30d: null,
        tvlUsd: 500_000, // below floor
        stablecoin: true,
        exposure: 'single',
        poolMeta: null,
        underlyingTokens: ['0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48'],
        rewardTokens: null,
        ilRisk: 'no',
        category: 'Lending',
      },
    ];

    vi.spyOn(defillama, 'fetchPoolApys').mockResolvedValue(mockPools as defillama.DefillamaPool[]);

    const result = await fetchDepositDestinations('USDC', 'ethereum');
    expect(result.length).toBe(1);
    expect(result[0].id).toBe('pool-1');
  });

  it('filters out LP exposure and LP categories', async () => {
    const mockPools: Partial<defillama.DefillamaPool>[] = [
      {
        pool: 'pool-1',
        project: 'aave-v3',
        chain: 'Ethereum',
        symbol: 'USDC',
        apy: 5.0,
        tvlUsd: 2_000_000,
        exposure: 'single',
        poolMeta: null,
      },
      {
        pool: 'pool-2',
        project: 'aave-v3',
        chain: 'Ethereum',
        symbol: 'USDC',
        apy: 5.0,
        tvlUsd: 2_000_000,
        exposure: 'multi', // LP exposure
        poolMeta: null,
      },
      {
        pool: 'pool-3',
        project: 'aave-v3',
        chain: 'Ethereum',
        symbol: 'USDC',
        apy: 5.0,
        tvlUsd: 2_000_000,
        exposure: 'single',
        category: 'Liquidity Pool', // LP category
        poolMeta: null,
      },
    ];

    vi.spyOn(defillama, 'fetchPoolApys').mockResolvedValue(mockPools as defillama.DefillamaPool[]);

    const result = await fetchDepositDestinations('USDC', 'ethereum');
    expect(result.length).toBe(1);
    expect(result[0].id).toBe('pool-1');
  });

  it('filters out protocols that do not support supply/deposit (like Pendle)', async () => {
    const mockPools: Partial<defillama.DefillamaPool>[] = [
      {
        pool: 'pool-1',
        project: 'pendle-v2', // Pendle is registered but doesn't support 'supply'
        chain: 'Ethereum',
        symbol: 'USDC',
        apy: 5.0,
        tvlUsd: 2_000_000,
        exposure: 'single',
        poolMeta: null,
      },
      {
        pool: 'pool-2',
        project: 'aave-v3', // Aave supports 'supply'
        chain: 'Ethereum',
        symbol: 'USDC',
        apy: 5.0,
        tvlUsd: 2_000_000,
        exposure: 'single',
        poolMeta: null,
      },
    ];

    vi.spyOn(defillama, 'fetchPoolApys').mockResolvedValue(mockPools as defillama.DefillamaPool[]);

    const result = await fetchDepositDestinations('USDC', 'ethereum');
    expect(result.length).toBe(1);
    expect(result[0].id).toBe('pool-2');
  });

  it('names the receipt token of an Aave deposit', async () => {
    given([{}]);
    expect((await fetchDepositDestinations())[0].outputTokenSymbol).toBe('aUSDC');
  });

  it('withholds Euler, whose vaults cannot be verified', async () => {
    given([{ project: 'euler-v2' }]);
    expect(await fetchDepositDestinations()).toEqual([]);
  });

  it('correctly parses lock period days from poolMeta', async () => {
    const asset = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
    const pool = { project: 'morpho-blue', underlyingTokens: [asset] };
    given([
      { ...pool, pool: 'pool-1', symbol: 'AUSDC', poolMeta: '90-day lock period' },
      { ...pool, pool: 'pool-2', symbol: 'BUSDC', poolMeta: 'Vested / Locked duration' },
    ]);
    vi.mocked(fetchListedMorphoVaults).mockResolvedValue([
      { address: '0x1', name: 'A', symbol: 'aUSDC', asset },
      { address: '0x2', name: 'B', symbol: 'bUSDC', asset },
    ]);

    const result = await fetchDepositDestinations('USDC', 'ethereum');
    expect(result.length).toBe(2);

    const lock90 = result.find((r) => r.id === 'pool-1');
    expect(lock90?.lockPeriodDays).toBe(90);
    expect(lock90?.lockDescription).toBe('90-day lock period');

    const lockUnknown = result.find((r) => r.id === 'pool-2');
    expect(lockUnknown?.lockPeriodDays).toBeNull();
    expect(lockUnknown?.lockDescription).toBe('Vested / Locked duration');
  });

  describe('Morpho vaults', () => {
    const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
    const VAULT = '0x1111111111111111111111111111111111111111';
    // DefiLlama upper-cases the vault's symbol and strips its spaces.
    const pool = { project: 'morpho-blue', symbol: 'STEAKUSDC', underlyingTokens: [USDC] };
    const vault = { address: VAULT, name: 'Steakhouse USDC', symbol: 'steak USDC', asset: USDC };

    it('names the vault to deposit into', async () => {
      given([pool]);
      vi.mocked(fetchListedMorphoVaults).mockResolvedValue([vault]);
      const [found] = await fetchDepositDestinations('USDC', 'ethereum');
      expect(found).toMatchObject({
        token: 'USDC',
        vaultAddress: VAULT,
        displayName: 'Morpho — Steakhouse USDC',
      });
    });

    it.each([
      ['two listed vaults share its symbol', [pool], [vault, { ...vault, address: '0x2' }]],
      ['two pools share its symbol', [pool, { ...pool, pool: 'other' }], [vault]],
      ['no listed vault matches', [pool], []],
      ['the vault takes another token', [pool], [{ ...vault, asset: '0x3' }]],
    ])('leaves a pool out when %s', async (_, pools, vaults) => {
      given(pools);
      vi.mocked(fetchListedMorphoVaults).mockResolvedValue(vaults);
      expect(await fetchDepositDestinations('USDC', 'ethereum')).toEqual([]);
    });

    it('still offers other markets when Morpho is down', async () => {
      given([pool, {}]);
      vi.mocked(fetchListedMorphoVaults).mockRejectedValue(new Error('down'));
      const found = await fetchDepositDestinations('USDC', 'ethereum');
      expect(found.map((d) => d.protocol)).toEqual(['aave']);
    });
  });

  describe('checked vaults', () => {
    const onEthereum = LISTED_VAULTS.filter((v) => v.chain === 'ethereum');
    // The feed gives the last by name the best rate, so sorting by rate would show.
    const pools = onEthereum.map((v, i) => ({ pool: v.poolId, project: 'any', apy: 3 + i }));
    const passed = {
      ok: true,
      depositsUsd: 132_000_000,
      shareValueChange30d: 0.004,
      depositsChange90d: -0.72,
    } as const;

    it('offers those that pass, by name and after the other markets', async () => {
      given([...pools, { apy: 1 }]);
      vi.mocked(checkVault).mockResolvedValue(passed);
      const found = await fetchDepositDestinations('USDC', 'ethereum');
      expect(found.map((d) => d.displayName)).toEqual([
        'Aave V3 — USDC',
        ...onEthereum.map((v) => v.name).sort(),
      ]);
      expect(found[1]).toMatchObject({
        id: onEthereum[0].poolId,
        protocol: 'erc4626',
        token: 'USDC',
        apy: 0.03,
        tvlUsd: 132_000_000,
        vaultAddress: onEthereum[0].address,
        vaultHistory: { shareValueChange30d: 0.004, depositsChange90d: -0.72 },
      });
    });

    it('leaves out a vault that fails its checks or has no rate', async () => {
      given(pools.slice(0, 2));
      vi.mocked(checkVault).mockImplementation(async (v) =>
        v.name === onEthereum[0].name ? { ok: false, problem: 'It shrank.' } : passed,
      );
      const found = await fetchDepositDestinations('USDC', 'ethereum');
      expect(found.map((d) => d.displayName)).toEqual([onEthereum[1].name]);
    });

    it('leaves out a vault that is closed to new deposits', async () => {
      given(pools);
      vi.mocked(checkVault).mockResolvedValue(passed);
      onEthereum[0].closed = true;
      try {
        const found = await fetchDepositDestinations('USDC', 'ethereum');
        expect(found.map((d) => d.vaultAddress)).not.toContain(onEthereum[0].address);
      } finally {
        delete onEthereum[0].closed;
      }
    });

    it('checks only the vaults that were asked for', async () => {
      given(pools);
      await fetchDepositDestinations('WETH', 'ethereum');
      await fetchDepositDestinations('USDC', 'arbitrum');
      expect(checkVault).not.toHaveBeenCalled();
    });
  });
});
