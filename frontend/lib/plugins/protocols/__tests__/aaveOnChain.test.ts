import {
  createPublicClient,
  custom,
  decodeFunctionData,
  encodeAbiParameters,
  type Hex,
  parseAbi,
} from 'viem';
import { mainnet } from 'viem/chains';
import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/server/rpc', () => ({ getPublicClient: vi.fn() }));
vi.mock('@/lib/data/prices', () => ({
  fetchTokenPrices: async () => ({ 'coingecko:usd-coin': 1 }),
}));

import { SUPPORTED_TOKENS } from '@/constants/tokens';
import { getPublicClient } from '@/lib/server/rpc';
import { aavePlugin } from '../aave';

const USER = '0x1234567890123456789012345678901234567890';
const USDC = SUPPORTED_TOKENS.USDC.addresses.ethereum;
const A_USDC = '0x98c23e9d8f34fefb1b7bd6a91b7ff122f4e16f5c';
const DEBT_USDC = '0x72e95b8931767c79ba4eee721354d6e99a61d004';

/** The Pool's own answer to `getReserveData(USDC)` on Ethereum, recorded on 2026-12-24. */
const USDC_RESERVE = [
  '100000000000000000000007d00ee6b280008c0395aa03e8850628d21e780000',
  '000000000000000000000000000000000000000003df36bfcd421e15d3c44914',
  '0000000000000000000000000000000000000000001d32d5d34d5661883349be',
  '00000000000000000000000000000000000000000416a2dd213f8eedc129b6a5',
  '000000000000000000000000000000000000000000259b98b990d3b55a5fd0c1',
  '0000000000000000000000000000000000000000000000000000000000000000',
  '000000000000000000000000000000000000000000000000000000006b2d0183',
  '0000000000000000000000000000000000000000000000000000000000000003',
  '00000000000000000000000098c23e9d8f34fefb1b7bd6a91b7ff122f4e16f5c',
  '000000000000000000000000102633152313c81cd80419b6ecf66d14ad68949a',
  '00000000000000000000000072e95b8931767c79ba4eee721354d6e99a61d004',
  '0000000000000000000000009ec6f08190dea04a54f8afc53db96134e5e3fdfb',
  '000000000000000000000000000000000000000000000000000000013d6711a0',
  '0000000000000000000000000000000000000000000000000000000000000000',
  '0000000000000000000000000000000000000000000000000000000000000000',
];
const USDC_RESERVE_ID = 3n;
const UNLISTED_RESERVE = USDC_RESERVE.map(() => '0'.repeat(64));

const CALLS = parseAbi([
  'function getReserveData(address asset)',
  'function getUserAccountData(address user)',
  'function getUserConfiguration(address user)',
  'function balanceOf(address owner)',
]);

const uints = (...values: bigint[]) =>
  encodeAbiParameters(
    values.map(() => ({ type: 'uint256' })),
    values,
  );

let userConfiguration: bigint;

function answer(to: string, data: Hex): Hex {
  const { functionName, args } = decodeFunctionData({ abi: CALLS, data });
  switch (functionName) {
    case 'getReserveData':
      return `0x${(args[0] === USDC ? USDC_RESERVE : UNLISTED_RESERVE).join('')}`;
    case 'getUserAccountData':
      return uints(2_000n, 500n, 0n, 7_800n, 7_500n, 15n * 10n ** 17n);
    case 'getUserConfiguration':
      return uints(userConfiguration);
    case 'balanceOf':
      return uints({ [A_USDC]: 2_000_000_000n, [DEBT_USDC]: 500_000_000n }[to] ?? 0n);
  }
}

beforeEach(() => {
  userConfiguration = 0b11n << (2n * USDC_RESERVE_ID);
  const client = createPublicClient({
    chain: mainnet,
    transport: custom({
      request: async ({ params: [{ to, data }] }) => answer(to.toLowerCase(), data),
    }),
  });
  vi.mocked(getPublicClient, { partial: true }).mockReturnValue(client);
});

it('finds what a wallet has supplied and owes, at the rates Aave gives', async () => {
  const positions = await aavePlugin.fetcher.fetchPositions(USER, 'ethereum');
  expect(positions).toEqual([
    expect.objectContaining({
      id: 'aave-supply-ethereum-USDC',
      amount: 2000,
      amountUsd: 2000,
      currentApy: expect.closeTo(0.0353, 4),
      metadata: expect.objectContaining({ healthFactor: 1.5, isCollateral: true }),
    }),
    expect.objectContaining({
      id: 'aave-borrow-ethereum-USDC',
      amount: 500,
      currentApy: expect.closeTo(0.0455, 4),
      metadata: expect.objectContaining({ healthFactor: 1.5 }),
    }),
  ]);
});

it('says when a supplied asset is not backing the debt', async () => {
  userConfiguration = 0b01n << (2n * USDC_RESERVE_ID);
  const [supply] = await aavePlugin.fetcher.fetchPositions(USER, 'ethereum');
  expect(supply.metadata.isCollateral).toBe(false);
});
