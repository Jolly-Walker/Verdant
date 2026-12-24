import { decodeFunctionData, erc20Abi, erc4626Abi, type Hex, maxUint256, parseAbi } from 'viem';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SUPPORTED_TOKENS } from '@/constants/tokens';
import { fetchListedMorphoVaults } from '@/lib/data/morphoApi';
import { getPublicClient } from '@/lib/server/rpc';
import type { TxBuildParams, UnsignedTx } from '@/types/shared';
import { PROTOCOL_REGISTRY } from '..';
import { EULER_CURATED_VAULTS } from '../euler';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/server/rpc', () => ({ getPublicClient: vi.fn() }));
vi.mock('@/lib/data/morphoApi', () => ({
  fetchMorphoVaultPositions: vi.fn(),
  fetchListedMorphoVaults: vi.fn(),
}));

const abi = [
  ...erc20Abi,
  ...erc4626Abi,
  ...parseAbi([
    'function supply(address asset, uint256 amount, address onBehalfOf, uint16 referralCode)',
    'function withdraw(address asset, uint256 amount, address to) returns (uint256)',
    'function borrow(address asset, uint256 amount, uint256 interestRateMode, uint16 referralCode, address onBehalfOf)',
    'function repay(address asset, uint256 amount, uint256 interestRateMode, address onBehalfOf) returns (uint256)',
    'function borrow(uint256 amount, address receiver) returns (uint256)',
    'function repay(uint256 amount, address receiver) returns (uint256)',
  ]),
];

const USER = '0x1234567890123456789012345678901234567890';
const VAULT = '0x1111111111111111111111111111111111111111';
const POOL = '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2';
const USDC = SUPPORTED_TOKENS.USDC.addresses.ethereum!;
const MAX = maxUint256;
const VARIABLE_RATE = 2n;

const noDebt = [10n ** 12n, 0n, 0n, 8000n, 0n, 0n];

const build = (protocol: string, action: TxBuildParams['action'], amount: string, isWei: boolean) =>
  PROTOCOL_REGISTRY[protocol].builder.buildTx({
    action,
    protocol,
    chain: 'ethereum',
    asset: 'USDC',
    amount,
    userAddress: USER,
    extraParams: { isWei, ...(protocol === 'morpho' && { vaultAddress: VAULT }) },
  });

const call = (tx: UnsignedTx) => {
  const { functionName, args = [] } = decodeFunctionData({ abi, data: tx.data as Hex });
  return [tx.to, functionName, ...args];
};

beforeEach(() => {
  EULER_CURATED_VAULTS.USDC = VAULT;
  vi.mocked(fetchListedMorphoVaults).mockResolvedValue([
    { address: VAULT, name: 'Vault', symbol: 'V', asset: USDC },
  ]);
  vi.mocked(getPublicClient, { partial: true }).mockReturnValue({
    readContract: vi.fn().mockResolvedValue(noDebt),
  });
});
afterEach(() => {
  delete EULER_CURATED_VAULTS.USDC;
});

describe('what each build asks the wallet to sign', () => {
  it.each<[string, TxBuildParams['action'], (n: bigint) => unknown[][]]>([
    [
      'aave',
      'supply',
      (n) => [
        [USDC, 'approve', POOL, n],
        [POOL, 'supply', USDC, n, USER, 0],
      ],
    ],
    ['aave', 'withdraw', (n) => [[POOL, 'withdraw', USDC, n, USER]]],
    ['aave', 'borrow', (n) => [[POOL, 'borrow', USDC, n, VARIABLE_RATE, 0, USER]]],
    [
      'aave',
      'repay',
      (n) => [
        [USDC, 'approve', POOL, n],
        [POOL, 'repay', USDC, n, VARIABLE_RATE, USER],
      ],
    ],
    [
      'morpho',
      'supply',
      (n) => [
        [USDC, 'approve', VAULT, n],
        [VAULT, 'deposit', n, USER],
      ],
    ],
    [
      'morpho',
      'withdraw',
      (n) => [n === MAX ? [VAULT, 'redeem', n, USER, USER] : [VAULT, 'withdraw', n, USER, USER]],
    ],
    [
      'euler',
      'supply',
      (n) => [
        [USDC, 'approve', VAULT, n],
        [VAULT, 'deposit', n, USER],
      ],
    ],
    [
      'euler',
      'withdraw',
      (n) => [n === MAX ? [VAULT, 'redeem', n, USER, USER] : [VAULT, 'withdraw', n, USER, USER]],
    ],
    ['euler', 'borrow', (n) => [[VAULT, 'borrow', n, USER]]],
    [
      'euler',
      'repay',
      (n) => [
        [USDC, 'approve', VAULT, n],
        [VAULT, 'repay', n, USER],
      ],
    ],
  ])('%s %s', async (protocol, action, expected) => {
    for (const [amount, isWei, units] of [
      ['1.5', false, 1_500_000n],
      ['1500000', true, 1_500_000n],
      ['max', false, MAX],
    ] as const) {
      const txs = await build(protocol, action, amount, isWei);
      expect(txs.map(call)).toEqual(expected(units));
      expect(txs.every((tx) => tx.chainId === 1 && tx.value === 0n)).toBe(true);
    }
  });
});

describe('the Aave health factor floor', () => {
  /** Borrowing $1 against `collateral`, all of it counted, with $99 already owed. */
  const borrowAgainst = (collateral: bigint) => {
    vi.mocked(getPublicClient, { partial: true }).mockReturnValue({
      readContract: vi
        .fn()
        .mockImplementation(async ({ functionName }) =>
          functionName === 'getAssetPrice' ? 10n ** 8n : [collateral, 99n * 10n ** 8n, 0n, 10_000n],
        ),
    });
    return build('aave', 'borrow', '1', false);
  };

  it('allows exactly 1.05 and refuses anything under it', async () => {
    expect(await borrowAgainst(105n * 10n ** 8n)).toHaveLength(1);
    await expect(borrowAgainst(105n * 10n ** 8n - 1n)).rejects.toThrow(/health factor/);
  });

  it('is not tested against an asset the oracle has no price for', async () => {
    vi.mocked(getPublicClient, { partial: true }).mockReturnValue({
      readContract: vi
        .fn()
        .mockImplementation(async ({ functionName }) =>
          functionName === 'getAssetPrice' ? 0n : [1n, 99n, 0n, 10_000n],
        ),
    });
    expect(await build('aave', 'borrow', 'max', false)).toHaveLength(1);
  });
});
