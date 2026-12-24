import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

vi.mock('@/lib/server/rpc', () => ({
  getPublicClient: vi.fn(),
}));

vi.mock('@/lib/data/prices', () => ({
  fetchTokenPrices: vi.fn().mockResolvedValue({
    'coingecko:usd-coin': 1.0,
    'coingecko:ethereum': 3000.0,
  }),
}));

vi.mock('@/lib/data/merkl', () => ({
  fetchMerklClaims: vi.fn(),
  MERKL_DISTRIBUTOR_ADDRESS: '0x3Ef3D8bA38EBe18DB133cEc108f4D14CE00Dd9Ae',
}));

vi.mock('@/lib/data/aaveSubgraph', () => ({
  fetchAaveUserData: vi.fn(),
}));

vi.mock('@/lib/data/morphoApi', () => ({
  fetchMorphoVaultPositions: vi.fn().mockResolvedValue([]),
  fetchListedMorphoVaults: async () => [
    {
      address: '0x1111111111111111111111111111111111111111',
      name: 'Vault',
      symbol: 'V',
      asset: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
    },
  ],
}));

global.fetch = vi.fn();

import { fetchMerklClaims } from '@/lib/data/merkl';
import { fetchTokenPrices } from '@/lib/data/prices';
import { getPublicClient } from '@/lib/server/rpc';
import { aavePlugin, healthFactorAfter, MIN_HEALTH_FACTOR } from '../aave';
import { EULER_CURATED_VAULTS, eulerPlugin } from '../euler';
import { morphoPlugin } from '../morpho';
import { pendlePlugin } from '../pendle';

const RAY = 10n ** 27n;

/** A `getReserveData` answer: 5% to supply, 6% to borrow. */
const reserveData = (aToken: string) => [
  ...[0n, 0n, 0n, 0n],
  (RAY * 5n) / 100n,
  (RAY * 6n) / 100n,
  ...[0n, 0n, 0n],
  aToken,
  '0xStableDebtTokenAddress',
  '0xVariableDebtTokenAddress',
  '0xStrategyAddress',
];

describe('Aave V3 Protocol Plugin', () => {
  const mockPublicClient = {
    readContract: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getPublicClient, { partial: true }).mockReturnValue(mockPublicClient);
  });

  describe('fetchPositions', () => {
    it('should return empty if user has no positions (getUserAccountData returns zeros)', async () => {
      mockPublicClient.readContract.mockResolvedValueOnce([0n, 0n, 0n, 0n, 0n, 0n]);

      const positions = await aavePlugin.fetcher.fetchPositions(
        '0x1234567890123456789012345678901234567890',
        'ethereum',
      );
      expect(positions).toEqual([]);
    });

    it('should return enriched positions when subgraph data exists', async () => {
      const { fetchAaveUserData } = await import('@/lib/data/aaveSubgraph');
      vi.mocked(fetchAaveUserData).mockResolvedValueOnce({
        user: {
          id: '0x123',
          totalCollateralBase: '1000',
          totalDebtBase: '500',
          healthFactor: '1500000000000000000', // 1.5
          userReserves: [
            {
              reserve: {
                underlyingAsset: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831', // USDC on Arbitrum
                symbol: 'USDC',
                decimals: 6,
              },
              currentATokenBalance: '1000000000', // 1000 USDC
              currentVariableDebt: '0',
              usageAsCollateralEnabledOnUser: true,
            },
          ],
        },
      });

      mockPublicClient.readContract.mockResolvedValue(reserveData('0xATokenAddress'));

      const positions = await aavePlugin.fetcher.fetchPositions(
        '0x1234567890123456789012345678901234567890',
        'arbitrum',
      );

      expect(positions.length).toBe(1);
      expect(positions[0].amount).toBe(1000);
      expect(positions[0].metadata.healthFactor).toBe(1.5);
      expect(positions[0].metadata.isCollateral).toBe(true);
    });

    it('should return positions when balances exist', async () => {
      mockPublicClient.readContract.mockResolvedValueOnce([1000000n, 500000n, 0n, 0n, 0n, 0n]);

      mockPublicClient.readContract.mockImplementation(
        async ({ functionName, address }: { functionName: string; address?: string }) => {
          if (functionName === 'getReserveData') {
            return reserveData('0xATokenAddress');
          }
          if (functionName === 'balanceOf') {
            if (address === '0xATokenAddress') return 1000000000n;
            if (address === '0xVariableDebtTokenAddress') return 500000000n;
          }
          return 0n;
        },
      );

      const positions = await aavePlugin.fetcher.fetchPositions(
        '0x1234567890123456789012345678901234567890',
        'ethereum',
      );

      expect(positions.length).toBeGreaterThan(0);
      const supplyPos = positions.find((p) => p.positionType === 'supply');
      expect(supplyPos).toBeDefined();
      expect(supplyPos?.asset).toBe('USDC');
    });
  });

  describe('buildTx', () => {
    it('should build supply transactions', async () => {
      const txs = await aavePlugin.builder.buildTx({
        action: 'supply',
        protocol: 'aave',
        chain: 'ethereum',
        asset: 'USDC',
        amount: '100',
        userAddress: '0x1234567890123456789012345678901234567890',
      });
      expect(txs.length).toBe(2);
      expect(txs[0].description).toContain('Approve Aave V3 Pool');
      expect(txs[1].description).toContain('Supply 100 USDC');
    });

    it('should build withdraw transactions', async () => {
      const txs = await aavePlugin.builder.buildTx({
        action: 'withdraw',
        protocol: 'aave',
        chain: 'ethereum',
        asset: 'USDC',
        amount: '50',
        userAddress: '0x1234567890123456789012345678901234567890',
      });
      expect(txs.length).toBe(1);
      expect(txs[0].description).toContain('Withdraw 50 USDC');
    });

    it('should build borrow transactions', async () => {
      const txs = await aavePlugin.builder.buildTx({
        action: 'borrow',
        protocol: 'aave',
        chain: 'ethereum',
        asset: 'USDC',
        amount: '50',
        userAddress: '0x1234567890123456789012345678901234567890',
      });
      expect(txs.length).toBe(1);
      expect(txs[0].description).toContain('Borrow 50 USDC');
    });

    it('should build repay transactions', async () => {
      const txs = await aavePlugin.builder.buildTx({
        action: 'repay',
        protocol: 'aave',
        chain: 'ethereum',
        asset: 'USDC',
        amount: '100',
        userAddress: '0x1234567890123456789012345678901234567890',
      });
      expect(txs.length).toBe(2);
      expect(txs[0].description).toContain('Approve Aave V3 Pool');
      expect(txs[1].description).toContain('Repay 100 USDC');
    });
  });

  describe('buildTx health-factor guard', () => {
    const USER = '0x1234567890123456789012345678901234567890';

    // $10,000 collateral, $5,000 debt, 80% liquidation threshold, USDC @ $1 (8-dec base).
    function mockAccount(collateralBase: bigint, debtBase: bigint, ltBps: bigint) {
      mockPublicClient.readContract.mockImplementation(
        async ({ functionName }: { functionName: string }) => {
          if (functionName === 'getUserAccountData') {
            return [collateralBase, debtBase, 0n, ltBps, 0n, 0n];
          }
          if (functionName === 'getAssetPrice') return 100000000n; // $1.00, 8 decimals
          return 0n;
        },
      );
    }

    it('allows a borrow that keeps HF above 1.05', async () => {
      // Borrowing $1,000 more against $10k collateral / $5k debt @ 80% LT → HF ≈ 1.33
      mockAccount(1_000_000_000_000n, 500_000_000_000n, 8000n);
      const txs = await aavePlugin.builder.buildTx({
        action: 'borrow',
        protocol: 'aave',
        chain: 'ethereum',
        asset: 'USDC',
        amount: '1000',
        userAddress: USER,
      });
      expect(txs[0].description).toContain('Borrow 1000 USDC');
    });

    it('refuses a borrow that would drop HF below 1.05', async () => {
      // $10k collateral, $5k debt, 80% LT. Borrowing another $3k → debt $8k → HF = 0.8*10000/8000 = 1.0
      mockAccount(1_000_000_000_000n, 500_000_000_000n, 8000n);
      await expect(
        aavePlugin.builder.buildTx({
          action: 'borrow',
          protocol: 'aave',
          chain: 'ethereum',
          asset: 'USDC',
          amount: '3000',
          userAddress: USER,
        }),
      ).rejects.toThrow(/health factor/i);
    });

    it('refuses a withdraw that would drop HF below 1.05', async () => {
      // Withdrawing $7k of $10k collateral leaves $3k against $5k debt → HF = 0.8*3000/5000 = 0.48
      mockAccount(1_000_000_000_000n, 500_000_000_000n, 8000n);
      await expect(
        aavePlugin.builder.buildTx({
          action: 'withdraw',
          protocol: 'aave',
          chain: 'ethereum',
          asset: 'USDC',
          amount: '7000',
          userAddress: USER,
        }),
      ).rejects.toThrow(/health factor/i);
    });

    it('refuses a max withdraw while debt is open', async () => {
      mockAccount(1_000_000_000_000n, 500_000_000_000n, 8000n);
      await expect(
        aavePlugin.builder.buildTx({
          action: 'withdraw',
          protocol: 'aave',
          chain: 'ethereum',
          asset: 'USDC',
          amount: 'max',
          userAddress: USER,
        }),
      ).rejects.toThrow(/max withdraw/i);
    });

    it('refuses a max borrow while debt is open', async () => {
      mockAccount(1_000_000_000_000n, 500_000_000_000n, 8000n);
      await expect(
        aavePlugin.builder.buildTx({
          action: 'borrow',
          protocol: 'aave',
          chain: 'ethereum',
          asset: 'USDC',
          amount: 'max',
          userAddress: USER,
        }),
      ).rejects.toThrow(/max borrow/i);
    });

    it('allows a withdraw when the user has no debt', async () => {
      mockAccount(1_000_000_000_000n, 0n, 8000n);
      const txs = await aavePlugin.builder.buildTx({
        action: 'withdraw',
        protocol: 'aave',
        chain: 'ethereum',
        asset: 'USDC',
        amount: '9000',
        userAddress: USER,
      });
      expect(txs[0].description).toContain('Withdraw 9000 USDC');
    });

    it('fails open (allows build) when account data cannot be read', async () => {
      mockPublicClient.readContract.mockRejectedValue(new Error('rpc down'));
      const txs = await aavePlugin.builder.buildTx({
        action: 'borrow',
        protocol: 'aave',
        chain: 'ethereum',
        asset: 'USDC',
        amount: '1000',
        userAddress: USER,
      });
      expect(txs[0].description).toContain('Borrow 1000 USDC');
    });
  });

  describe('healthFactorAfter', () => {
    const TEN_THOUSAND_USD = 10n ** 12n;
    const account = {
      collateral: TEN_THOUSAND_USD,
      debt: TEN_THOUSAND_USD / 2n,
      liquidationThresholdBps: 8000n,
    };

    it('is infinite without debt', () => {
      expect(healthFactorAfter('withdraw', 1n, { ...account, debt: 0n })).toBe(Infinity);
    });

    it('computes the HF a withdraw would leave', () => {
      // 0.8 * 8,000 / 5,000
      expect(healthFactorAfter('withdraw', TEN_THOUSAND_USD / 5n, account)).toBe(1.28);
    });

    it('computes the HF a borrow would leave', () => {
      // 0.8 * 10,000 / 8,000
      expect(healthFactorAfter('borrow', (TEN_THOUSAND_USD * 3n) / 10n, account)).toBe(1);
    });

    it('computes a correct HF for positions whose base values exceed 2^53', () => {
      const billion = 10n ** 17n;
      const hf = healthFactorAfter('borrow', 0n, {
        collateral: 2n * billion,
        debt: (3n * billion) / 2n,
        liquidationThresholdBps: 8000n,
      });
      expect(hf).toBe(1.066666);
    });

    it('exposes the 1.05 floor constant', () => {
      expect(MIN_HEALTH_FACTOR).toBe(1.05);
    });
  });

  describe('rewards.fetchRewards', () => {
    it('should return empty array when user holds no aTokens', async () => {
      mockPublicClient.readContract.mockImplementation(
        async ({ functionName }: { functionName: string }) => {
          if (functionName === 'getReserveData') {
            return reserveData('0xAToken');
          }
          if (functionName === 'balanceOf') return 0n;
          return [];
        },
      );

      const rewards = await aavePlugin.rewards!.fetchRewards(
        '0x1234567890123456789012345678901234567890',
        'ethereum',
      );
      expect(rewards).toEqual([]);
    });

    it('should return reward entries when user has aToken balance and claimable rewards', async () => {
      const USER = '0x1234567890123456789012345678901234567890';
      const ATOKEN = '0x1111111111111111111111111111111111111111';
      const REWARD_TOKEN = '0x2222222222222222222222222222222222222222';

      mockPublicClient.readContract.mockImplementation(
        async ({ functionName, address }: { functionName: string; address: string }) => {
          if (functionName === 'getReserveData') {
            return reserveData(ATOKEN);
          }
          if (functionName === 'balanceOf') {
            if (address === ATOKEN) return 1000000000n; // user holds aTokens
            return 0n;
          }
          if (functionName === 'getRewardsByAsset') return [REWARD_TOKEN];
          if (functionName === 'getUserRewards') return 5000000000000000000n; // 5 tokens (18 dec)
          return 0n;
        },
      );

      vi.mocked(fetchTokenPrices).mockResolvedValue({ 'coingecko:usd-coin': 1.0 });

      const rewards = await aavePlugin.rewards!.fetchRewards(USER, 'ethereum');
      expect(rewards.length).toBeGreaterThan(0);
      expect(Number(rewards[0].amount)).toBeGreaterThan(0);
    });
  });

  describe('rewards.buildClaimTx', () => {
    it('should build a claimAllRewards transaction targeting the RewardsController', async () => {
      const USER = '0x1234567890123456789012345678901234567890';
      const ATOKEN = '0x1111111111111111111111111111111111111111';

      mockPublicClient.readContract.mockImplementation(
        async ({ functionName, address }: { functionName: string; address: string }) => {
          if (functionName === 'getReserveData') {
            return reserveData(ATOKEN);
          }
          if (functionName === 'balanceOf') {
            return address === ATOKEN ? 1000000n : 0n;
          }
          return 0n;
        },
      );

      const txs = await aavePlugin.rewards!.buildClaimTx({ address: USER, chain: 'ethereum' });
      expect(txs.length).toBe(1);
      expect(txs[0].to).toBe('0x8164Cc65827dcFe994AB23944CBC90e0aa80bFcb');
      expect(txs[0].description).toContain('Claim all Aave V3 rewards');
    });

    it('still builds a claim when the user holds no aTokens', async () => {
      mockPublicClient.readContract.mockImplementation(
        async ({ functionName }: { functionName: string }) => {
          if (functionName === 'getReserveData') {
            return reserveData('0x1111111111111111111111111111111111111111');
          }
          return 0n;
        },
      );

      const txs = await aavePlugin.rewards!.buildClaimTx({
        address: '0x1234567890123456789012345678901234567890',
        chain: 'ethereum',
      });
      expect(txs.length).toBe(1);
      expect(txs[0].to.toLowerCase()).toContain('0x8164');
    });

    it('should throw for unsupported chain (solana)', async () => {
      await expect(
        aavePlugin.rewards!.buildClaimTx({ address: '0x123', chain: 'solana' }),
      ).rejects.toThrow('not available on solana');
    });
  });
});

describe('Euler V2 Protocol Plugin', () => {
  beforeAll(() => {
    EULER_CURATED_VAULTS.USDC = '0x3333333333333333333333333333333333333333';
  });
  afterAll(() => {
    delete EULER_CURATED_VAULTS.USDC;
  });

  const mockPublicClient = { readContract: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getPublicClient, { partial: true }).mockReturnValue(mockPublicClient);
    vi.mocked(fetchMerklClaims).mockResolvedValue([]);
    vi.mocked(global.fetch).mockImplementation(async () => Response.json({ coins: {} }));
  });

  describe('fetchPositions', () => {
    it('should fetch supply and borrow positions correctly', async () => {
      mockPublicClient.readContract.mockImplementation(
        async ({ functionName, address }: { functionName: string; address: string }) => {
          if (functionName === 'balanceOf' && address === EULER_CURATED_VAULTS.USDC)
            return 1000000000n;
          if (functionName === 'convertToAssets') return 1000000000n;
          if (functionName === 'debtOf' && address === EULER_CURATED_VAULTS.USDC) return 500000000n;
          return 0n;
        },
      );

      const positions = await eulerPlugin.fetcher.fetchPositions(
        '0x1234567890123456789012345678901234567890',
        'ethereum',
      );
      const supplyPos = positions.find((p) => p.positionType === 'supply');
      const borrowPos = positions.find((p) => p.positionType === 'borrow');

      expect(supplyPos).toBeDefined();
      expect(supplyPos?.asset).toBe('USDC');
      expect(supplyPos?.amount).toBe(1000);

      expect(borrowPos).toBeDefined();
      expect(borrowPos?.asset).toBe('USDC');
      expect(borrowPos?.amount).toBe(500);
    });
  });

  describe('buildTx', () => {
    it('should build supply transactions', async () => {
      const txs = await eulerPlugin.builder.buildTx({
        action: 'supply',
        protocol: 'euler',
        chain: 'ethereum',
        asset: 'USDC',
        amount: '100',
        userAddress: '0x1234567890123456789012345678901234567890',
      });
      expect(txs.length).toBe(2);
      expect(txs[0].description).toContain('Approve Euler EVault');
      expect(txs[1].description).toContain('Supply 100 USDC');
    });

    it('should build withdraw transactions', async () => {
      const txs = await eulerPlugin.builder.buildTx({
        action: 'withdraw',
        protocol: 'euler',
        chain: 'ethereum',
        asset: 'USDC',
        amount: '50',
        userAddress: '0x1234567890123456789012345678901234567890',
      });
      expect(txs.length).toBe(1);
      expect(txs[0].description).toContain('Withdraw 50 USDC');
    });

    it('should build borrow transactions', async () => {
      const txs = await eulerPlugin.builder.buildTx({
        action: 'borrow',
        protocol: 'euler',
        chain: 'ethereum',
        asset: 'USDC',
        amount: '50',
        userAddress: '0x1234567890123456789012345678901234567890',
      });
      expect(txs.length).toBe(1);
      expect(txs[0].description).toContain('Borrow 50 USDC');
    });

    it('should build repay transactions', async () => {
      const txs = await eulerPlugin.builder.buildTx({
        action: 'repay',
        protocol: 'euler',
        chain: 'ethereum',
        asset: 'USDC',
        amount: '100',
        userAddress: '0x1234567890123456789012345678901234567890',
      });
      expect(txs.length).toBe(2);
      expect(txs[0].description).toContain('Approve Euler EVault');
      expect(txs[1].description).toContain('Repay 100 USDC');
    });
  });

  describe('rewards.fetchRewards', () => {
    it('should return empty when no Merkl claims', async () => {
      vi.mocked(fetchMerklClaims).mockResolvedValue([]);
      const rewards = await eulerPlugin.rewards!.fetchRewards(
        '0x1234567890123456789012345678901234567890',
        'ethereum',
      );
      expect(rewards).toEqual([]);
    });

    it('should return rewards mapped from Merkl claims', async () => {
      vi.mocked(fetchMerklClaims).mockResolvedValue([
        {
          token: '0x3333333333333333333333333333333333333333',
          symbol: 'EUL',
          decimals: 18,
          cumulativeAmount: '10000000000000000000',
          claimableAmount: '10000000000000000000',
          proof: ['0xabcd000000000000000000000000000000000000000000000000000000000000'],
        },
      ]);
      vi.mocked(global.fetch).mockImplementation(async () =>
        Response.json({
          coins: { 'ethereum:0x3333333333333333333333333333333333333333': { price: 5.0 } },
        }),
      );

      const rewards = await eulerPlugin.rewards!.fetchRewards(
        '0x1234567890123456789012345678901234567890',
        'ethereum',
      );
      expect(rewards.length).toBe(1);
      expect(rewards[0].token).toBe('EUL');
      expect(rewards[0].amountUsd).toBeCloseTo(50, 0); // 10 EUL * $5
    });
  });

  describe('rewards.buildClaimTx', () => {
    it('should return empty array when no Merkl claims exist', async () => {
      vi.mocked(fetchMerklClaims).mockResolvedValue([]);
      const txs = await eulerPlugin.rewards!.buildClaimTx({
        address: '0x1234567890123456789012345678901234567890',
        chain: 'ethereum',
      });
      expect(txs).toEqual([]);
    });

    it('should build a Merkl Distributor claim transaction', async () => {
      vi.mocked(fetchMerklClaims).mockResolvedValue([
        {
          token: '0x4444444444444444444444444444444444444444',
          symbol: 'EUL',
          decimals: 18,
          cumulativeAmount: '5000000000000000000',
          claimableAmount: '5000000000000000000',
          proof: ['0xabcd000000000000000000000000000000000000000000000000000000000000'],
        },
      ]);

      const txs = await eulerPlugin.rewards!.buildClaimTx({
        address: '0x1234567890123456789012345678901234567890',
        chain: 'ethereum',
      });
      expect(txs.length).toBe(1);
      expect(txs[0].to).toBe('0x3Ef3D8bA38EBe18DB133cEc108f4D14CE00Dd9Ae');
      expect(txs[0].description).toContain('Claim Euler rewards');
    });

    it('should throw for unsupported chain', async () => {
      await expect(
        eulerPlugin.rewards!.buildClaimTx({ address: '0x123', chain: 'solana' }),
      ).rejects.toThrow('not supported on solana');
    });
  });
});

describe('Morpho Protocol Plugin', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchMerklClaims).mockResolvedValue([]);
    vi.mocked(global.fetch).mockImplementation(async () => Response.json({ coins: {} }));
  });

  describe('fetchPositions', () => {
    it('maps MetaMorpho vault positions into supply positions', async () => {
      const { fetchMorphoVaultPositions } = await import('@/lib/data/morphoApi');
      vi.mocked(fetchMorphoVaultPositions).mockResolvedValueOnce([
        {
          vaultAddress: '0xVault1',
          vaultName: 'Gauntlet USDC Core',
          assetAddress: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
          assetSymbol: 'USDC',
          assetDecimals: 6,
          assets: '5000000000', // 5,000 USDC
          assetPriceUsd: 1,
          shares: '4999000000',
          apy: 0.068,
        },
      ]);

      const positions = await morphoPlugin.fetcher.fetchPositions(
        '0x1234567890123456789012345678901234567890',
        'ethereum',
      );
      expect(positions.length).toBe(1);
      expect(positions[0].positionType).toBe('supply');
      expect(positions[0].asset).toBe('USDC');
      expect(positions[0].amount).toBe(5000);
      expect(positions[0].amountUsd).toBe(5000);
      expect(positions[0].currentApy).toBe(0.068);
      expect(positions[0].metadata).toMatchObject({
        vaultAddress: '0xVault1',
        vaultName: 'Gauntlet USDC Core',
      });
    });

    it.each([null, 0])('passes on a rate of %s as it is', async (apy) => {
      const { fetchMorphoVaultPositions } = await import('@/lib/data/morphoApi');
      vi.mocked(fetchMorphoVaultPositions).mockResolvedValueOnce([
        {
          vaultAddress: '0xVault1',
          vaultName: 'V',
          assetAddress: '0xA',
          assetSymbol: 'USDC',
          assetDecimals: 6,
          assets: '5000000',
          assetPriceUsd: 1,
          shares: '5',
          apy,
        },
      ]);
      const positions = await morphoPlugin.fetcher.fetchPositions('0x123', 'ethereum');
      expect(positions[0].currentApy).toBe(apy);
    });

    it('values a position at the spot price (never the token count)', async () => {
      const { fetchMorphoVaultPositions } = await import('@/lib/data/morphoApi');
      vi.mocked(fetchMorphoVaultPositions).mockResolvedValueOnce([
        {
          vaultAddress: '0xVaultWBTC',
          vaultName: 'WBTC Vault',
          assetAddress: '0xBtc',
          assetSymbol: 'WBTC',
          assetDecimals: 8,
          assets: '50000000', // 0.5 WBTC
          assetPriceUsd: 60000,
          shares: '50000000',
          apy: 0.01,
        },
      ]);

      const positions = await morphoPlugin.fetcher.fetchPositions('0x123', 'ethereum');
      expect(positions[0].amount).toBe(0.5);
      expect(positions[0].amountUsd).toBe(30000);
    });

    it('reports $0 (not the token count) when no USD valuation is available', async () => {
      const { fetchMorphoVaultPositions } = await import('@/lib/data/morphoApi');
      vi.mocked(fetchMorphoVaultPositions).mockResolvedValueOnce([
        {
          vaultAddress: '0xVaultWBTC',
          vaultName: 'WBTC Vault',
          assetAddress: '0xBtc',
          assetSymbol: 'WBTC',
          assetDecimals: 8,
          assets: '50000000', // 0.5 WBTC
          assetPriceUsd: null,
          shares: '50000000',
          apy: 0.01,
        },
      ]);

      const positions = await morphoPlugin.fetcher.fetchPositions('0x123', 'ethereum');
      expect(positions[0].amountUsd).toBe(0);
    });

    it('skips zero-balance vault positions', async () => {
      const { fetchMorphoVaultPositions } = await import('@/lib/data/morphoApi');
      vi.mocked(fetchMorphoVaultPositions).mockResolvedValueOnce([
        {
          vaultAddress: '0xVault1',
          vaultName: 'V',
          assetAddress: '0xA',
          assetSymbol: 'USDC',
          assetDecimals: 6,
          assets: '0',
          assetPriceUsd: 1,
          shares: '0',
          apy: 0.05,
        },
      ]);
      const positions = await morphoPlugin.fetcher.fetchPositions('0x123', 'ethereum');
      expect(positions).toEqual([]);
    });
  });

  describe('buildTx', () => {
    const USER = '0x1234567890123456789012345678901234567890';
    const VAULT = '0x1111111111111111111111111111111111111111';

    it('builds approve + deposit for supply', async () => {
      const txs = await morphoPlugin.builder.buildTx({
        action: 'supply',
        protocol: 'morpho',
        chain: 'ethereum',
        asset: 'USDC',
        amount: '100',
        userAddress: USER,
        extraParams: { vaultAddress: VAULT },
      });
      expect(txs.length).toBe(2);
      expect(txs[0].description).toContain('Approve Morpho vault');
      expect(txs[1].description).toContain('Supply 100 USDC');
      expect(txs[1].to).toBe(VAULT);
    });

    it('builds a withdraw', async () => {
      const txs = await morphoPlugin.builder.buildTx({
        action: 'withdraw',
        protocol: 'morpho',
        chain: 'ethereum',
        asset: 'USDC',
        amount: '50',
        userAddress: USER,
        extraParams: { vaultAddress: VAULT },
      });
      expect(txs.length).toBe(1);
      expect(txs[0].description).toContain('Withdraw 50 USDC');
    });

    it('throws when no vault address is provided', async () => {
      await expect(
        morphoPlugin.builder.buildTx({
          action: 'supply',
          protocol: 'morpho',
          chain: 'ethereum',
          asset: 'USDC',
          amount: '100',
          userAddress: USER,
        }),
      ).rejects.toThrow(/vaultAddress/);
    });
  });

  describe('rewards.fetchRewards', () => {
    it('should return empty when no Merkl claims', async () => {
      const rewards = await morphoPlugin.rewards!.fetchRewards(
        '0x1234567890123456789012345678901234567890',
        'ethereum',
      );
      expect(rewards).toEqual([]);
    });

    it('should map Merkl claims to Reward objects', async () => {
      vi.mocked(fetchMerklClaims).mockResolvedValue([
        {
          token: '0x5555555555555555555555555555555555555555',
          symbol: 'MORPHO',
          decimals: 18,
          cumulativeAmount: '2000000000000000000',
          claimableAmount: '2000000000000000000',
          proof: ['0xaabb000000000000000000000000000000000000000000000000000000000000'],
        },
      ]);
      vi.mocked(global.fetch).mockImplementation(async () =>
        Response.json({
          coins: { 'ethereum:0x5555555555555555555555555555555555555555': { price: 1.5 } },
        }),
      );

      const rewards = await morphoPlugin.rewards!.fetchRewards(
        '0x1234567890123456789012345678901234567890',
        'ethereum',
      );
      expect(rewards.length).toBe(1);
      expect(rewards[0].token).toBe('MORPHO');
      expect(rewards[0].amountUsd).toBeCloseTo(3.0, 1);
    });
  });

  describe('rewards.buildClaimTx', () => {
    it('should build a Merkl claim tx for Morpho rewards', async () => {
      vi.mocked(fetchMerklClaims).mockResolvedValue([
        {
          token: '0x6666666666666666666666666666666666666666',
          symbol: 'MORPHO',
          decimals: 18,
          cumulativeAmount: '1000000000000000000',
          claimableAmount: '1000000000000000000',
          proof: ['0xaabb000000000000000000000000000000000000000000000000000000000000'],
        },
      ]);

      const txs = await morphoPlugin.rewards!.buildClaimTx({
        address: '0x1234567890123456789012345678901234567890',
        chain: 'ethereum',
      });
      expect(txs.length).toBe(1);
      expect(txs[0].to).toBe('0x3Ef3D8bA38EBe18DB133cEc108f4D14CE00Dd9Ae');
      expect(txs[0].description).toContain('Morpho');
      expect(txs[0].chainId).toBe(1);
    });

    it('should return empty array when no claims exist', async () => {
      vi.mocked(fetchMerklClaims).mockResolvedValue([]);
      const txs = await morphoPlugin.rewards!.buildClaimTx({
        address: '0x1234567890123456789012345678901234567890',
        chain: 'base',
      });
      expect(txs).toEqual([]);
    });
  });
});

describe('Pendle Protocol Plugin', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('fetchPositions', () => {
    it('returns empty when chain unsupported (base)', async () => {
      const positions = await pendlePlugin.fetcher.fetchPositions('0x123', 'base');
      expect(positions).toEqual([]);
    });

    it('maps YT balances into pendle-yt positions', async () => {
      vi.mocked(global.fetch).mockImplementation(async () =>
        Response.json({
          balances: [
            {
              ytBalance: 2.5,
              marketAddress: '0xMarket',
              ytAddress: '0xYT',
              underlyingAsset: 'eETH',
              pendingYield: { amountUsd: 12.5 },
            },
          ],
        }),
      );

      const positions = await pendlePlugin.fetcher.fetchPositions(
        '0x1234567890123456789012345678901234567890',
        'ethereum',
      );
      expect(positions.length).toBe(1);
      expect(positions[0].positionType).toBe('pendle-yt');
      expect(positions[0].amount).toBe(2.5);
      expect(positions[0].metadata.marketAddress).toBe('0xMarket');
    });
  });

  describe('buildTx', () => {
    const USER = '0x1234567890123456789012345678901234567890';
    const PT = '0x2222222222222222222222222222222222222222';

    it('scales a non-wei amount by the INPUT token decimals, not the output', async () => {
      const fetchMock = vi.mocked(global.fetch).mockImplementation(async () =>
        Response.json({
          routes: [{ tx: { to: PT, data: `0xdeadbeef${USER.slice(2)}` }, outputs: [] }],
        }),
      );

      await pendlePlugin.builder.buildTx({
        action: 'withdraw',
        protocol: 'pendle',
        chain: 'ethereum',
        asset: 'USDC',
        amount: '1',
        userAddress: USER,
        extraParams: { ptAddress: PT, underlyingAsset: 'WETH', isWei: false },
      });

      const calledUrl = String(fetchMock.mock.calls[0]?.[0]);
      expect(calledUrl).toContain('amountsIn=1000000');
    });

    it('refuses a non-wei amount when input-token decimals are indeterminate', async () => {
      await expect(
        pendlePlugin.builder.buildTx({
          action: 'withdraw',
          protocol: 'pendle',
          chain: 'ethereum',
          asset: 'PT-UNKNOWN',
          amount: '1',
          userAddress: USER,
          extraParams: { ptAddress: PT, underlyingAsset: 'WETH', isWei: false },
        }),
      ).rejects.toThrow(/input-token decimals/i);
    });

    it('throws when the PT address is missing', async () => {
      await expect(
        pendlePlugin.builder.buildTx({
          action: 'withdraw',
          protocol: 'pendle',
          chain: 'ethereum',
          asset: 'USDC',
          amount: '1000000',
          userAddress: USER,
          extraParams: { isWei: true },
        }),
      ).rejects.toThrow(/tokenIn/);
    });

    it('throws for an unsupported chain', async () => {
      await expect(
        pendlePlugin.builder.buildTx({
          action: 'withdraw',
          protocol: 'pendle',
          chain: 'base',
          asset: 'USDC',
          amount: '100',
          userAddress: USER,
          extraParams: { ptAddress: PT },
        }),
      ).rejects.toThrow(/not supported/);
    });
  });

  describe('rewards.fetchRewards', () => {
    it('should return empty when chain not supported (base)', async () => {
      const rewards = await pendlePlugin.rewards!.fetchRewards(
        '0x1234567890123456789012345678901234567890',
        'base',
      );
      expect(rewards).toEqual([]);
    });

    it('should return empty when Pendle API returns no positions with pending yield', async () => {
      vi.mocked(global.fetch).mockImplementation(async () => Response.json({ balances: [] }));

      const rewards = await pendlePlugin.rewards!.fetchRewards(
        '0x1234567890123456789012345678901234567890',
        'ethereum',
      );
      expect(rewards).toEqual([]);
    });

    it('should return rewards when Pendle API reports pending yields', async () => {
      vi.mocked(global.fetch).mockImplementation(async () =>
        Response.json({
          balances: [
            {
              ytBalance: '1000000000000000000',
              marketAddress: '0xMarket1',
              ytAddress: '0xYT1',
              pendingYield: {
                token: { symbol: 'eETH' },
                amount: 0.05,
                amountUsd: 150.0,
              },
            },
          ],
        }),
      );

      const rewards = await pendlePlugin.rewards!.fetchRewards(
        '0x1234567890123456789012345678901234567890',
        'ethereum',
      );
      expect(rewards.length).toBe(1);
      expect(rewards[0].token).toBe('eETH');
      expect(rewards[0].amountUsd).toBe(150.0);
    });
  });

  describe('rewards.buildClaimTx', () => {
    it('should return empty when chain not supported', async () => {
      await expect(
        pendlePlugin.rewards!.buildClaimTx({ address: '0x123', chain: 'base' }),
      ).rejects.toThrow('not supported on base');
    });

    it('should build redeemDueInterestAndRewards transactions for each YT market', async () => {
      vi.mocked(global.fetch).mockImplementation(async () =>
        Response.json({
          balances: [
            {
              ytBalance: '1000000000000000000',
              marketAddress: '0xMarket1',
              ytAddress: '0xYTAddress1',
              pendingYield: { token: { symbol: 'eETH' }, amount: 0.05, amountUsd: 150.0 },
            },
          ],
        }),
      );

      const txs = await pendlePlugin.rewards!.buildClaimTx({
        address: '0x1234567890123456789012345678901234567890',
        chain: 'ethereum',
      });
      expect(txs.length).toBe(1);
      expect(txs[0].to).toBe('0xYTAddress1');
      expect(txs[0].description).toContain('Claim Pendle YT');
      expect(txs[0].chainId).toBe(1);
    });
  });
});
