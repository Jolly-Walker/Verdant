import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { LISTED_VAULTS } from '@/constants/vaults';
import { checkDeposit } from '@/lib/server/listedVaults';
import { type DefillamaPool, fetchPoolApys } from '../defillama';
import { fetchDepositDestinations } from '../destinationsFetcher';
import { fetchListedMorphoV2Vaults, fetchListedMorphoVaults } from '../morphoApi';

vi.mock('../morphoApi', () => ({
  fetchListedMorphoVaults: vi.fn(),
  fetchListedMorphoV2Vaults: vi.fn(),
}));
vi.mock('@/lib/server/listedVaults', () => ({ checkDeposit: vi.fn() }));

vi.mock('../defillama', () => ({ fetchPoolApys: vi.fn() }));

/** A pool with only the fields DefiLlama's public feed returns: no `category`. */
const feedPool: DefillamaPool = {
  pool: 'pool-1',
  project: 'aave-v3',
  chain: 'Ethereum',
  symbol: 'USDC',
  apy: 5,
  apyBase: 5,
  apyReward: null,
  apyMean30d: null,
  tvlUsd: 2_000_000,
  totalSupplyUsd: null,
  totalBorrowUsd: null,
  exposure: 'single',
  poolMeta: null,
  underlyingTokens: null,
  rewardTokens: null,
  category: null,
};

function given(pools: Partial<DefillamaPool>[]) {
  vi.mocked(fetchPoolApys).mockResolvedValue(pools.map((pool) => ({ ...feedPool, ...pool })));
}

describe('fetchDepositDestinations', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(checkDeposit).mockResolvedValue({ ok: false, problem: 'not under test' });
    vi.mocked(fetchListedMorphoV2Vaults).mockResolvedValue([]);
  });

  const offered = async () =>
    (await fetchDepositDestinations('USDC', 'ethereum')).map((destination) => destination.id);

  it('filters by TVL floor ($1,000,000)', async () => {
    given([{ pool: 'large' }, { pool: 'small', tvlUsd: 500_000 }]);
    expect(await offered()).toEqual(['large']);
  });

  it('filters out LP exposure and LP categories', async () => {
    given([
      { pool: 'single' },
      { pool: 'pair', exposure: 'multi' },
      { pool: 'pair-by-category', category: 'Liquidity Pool' },
      { pool: 'lending', category: 'Lending' },
      { pool: 'unknown-category', category: 'Insurance' },
    ]);
    expect(await offered()).toEqual(['single', 'lending']);
  });

  it('filters out protocols that do not support supply/deposit (like Pendle)', async () => {
    given([{ pool: 'pendle', project: 'pendle-v2' }, { pool: 'aave' }]);
    expect(await offered()).toEqual(['aave']);
  });

  it('orders by rate, and pools with the same rate as the feed does', async () => {
    given([
      { pool: 'low', apy: 1 },
      { pool: 'first', apy: 4 },
      { pool: 'second', apy: 4 },
      { pool: 'high', apy: 9 },
    ]);
    expect(await offered()).toEqual(['high', 'first', 'second', 'low']);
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
      [
        'a pool too small to offer shares its symbol',
        [pool, { ...pool, pool: 'other', tvlUsd: 1 }],
        [vault],
      ],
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

    it('leaves a pool out when a V2 vault shares the symbol, since the rate may be its own', async () => {
      given([pool]);
      vi.mocked(fetchListedMorphoVaults).mockResolvedValue([vault]);
      vi.mocked(fetchListedMorphoV2Vaults).mockResolvedValue([{ ...vault, address: '0x2' }]);
      expect(await fetchDepositDestinations('USDC', 'ethereum')).toEqual([]);
    });

    it('does not offer a V2 vault', async () => {
      given([pool]);
      vi.mocked(fetchListedMorphoVaults).mockResolvedValue([]);
      vi.mocked(fetchListedMorphoV2Vaults).mockResolvedValue([vault]);
      expect(await fetchDepositDestinations('USDC', 'ethereum')).toEqual([]);
    });
  });

  describe('listed vaults', () => {
    const onEthereum = LISTED_VAULTS.filter((v) => v.chain === 'ethereum');
    const ratesAgainstNameOrder = (i: number) => 3 + i;
    const pools = onEthereum.map((v, i) => ({
      pool: v.poolId,
      project: 'any',
      apy: ratesAgainstNameOrder(i),
    }));
    const passed = { ok: true } as const;

    it('offers those that take deposits, by name and after the other markets', async () => {
      given([...pools, { apy: 1 }]);
      vi.mocked(checkDeposit).mockResolvedValue(passed);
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
        vaultAddress: onEthereum[0].address,
      });
    });

    it('leaves out a vault that takes no deposits or has no rate', async () => {
      given(pools.slice(0, 2));
      vi.mocked(checkDeposit).mockImplementation(async (v) =>
        v.name === onEthereum[0].name ? { ok: false, problem: 'It is full.' } : passed,
      );
      const found = await fetchDepositDestinations('USDC', 'ethereum');
      expect(found.map((d) => d.displayName)).toEqual([onEthereum[1].name]);
    });

    it('leaves out a vault that is closed to new deposits', async () => {
      given(pools);
      vi.mocked(checkDeposit).mockResolvedValue(passed);
      onEthereum[0].closed = true;
      try {
        const found = await fetchDepositDestinations('USDC', 'ethereum');
        expect(found.map((d) => d.vaultAddress)).not.toContain(onEthereum[0].address);
      } finally {
        delete onEthereum[0].closed;
      }
    });

    it('tries only the vaults that were asked for', async () => {
      given(pools);
      await fetchDepositDestinations('WETH', 'ethereum');
      await fetchDepositDestinations('USDC', 'arbitrum');
      expect(checkDeposit).not.toHaveBeenCalled();
    });
  });
});
