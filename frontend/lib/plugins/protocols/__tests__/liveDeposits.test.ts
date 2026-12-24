import { decodeFunctionData, erc20Abi, getAddress, type Hex, isAddress } from 'viem';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SUPPORTED_TOKENS } from '@/constants/tokens';
import { fetchListedMorphoVaults } from '@/lib/data/morphoApi';
import { getPublicClient } from '@/lib/server/rpc';
import type { TxBuildParams } from '@/types/shared';
import { PROTOCOL_REGISTRY } from '..';
import { previewPendleRedemption } from '../pendle';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/server/rpc', () => ({ getPublicClient: vi.fn() }));
vi.mock('@/lib/data/morphoApi', () => ({
  fetchMorphoVaultPositions: vi.fn(),
  fetchListedMorphoVaults: vi.fn(),
}));

const fetchMock = vi.fn();
vi.stubGlobal('fetch', fetchMock);

const USER = '0x1234567890123456789012345678901234567890';
const VAULT = '0x1111111111111111111111111111111111111111';
const ROUTER = '0x888888888889758F76e7103c6CbF23ABbF58F946';
const PT = '0x2222222222222222222222222222222222222222';
const USDC = SUPPORTED_TOKENS.USDC.addresses.ethereum!;

const build = (protocol: string, fields: Partial<TxBuildParams>) =>
  PROTOCOL_REGISTRY[protocol].builder.buildTx({
    action: 'supply',
    protocol,
    chain: 'ethereum',
    asset: 'USDC',
    amount: '1000000',
    userAddress: USER,
    ...fields,
    extraParams: { isWei: true, ...fields.extraParams },
  });

beforeEach(() => vi.resetAllMocks());

describe('Morpho deposits', () => {
  const listed = { address: VAULT, name: 'Steakhouse USDC', symbol: 'steakUSDC', asset: USDC };

  it('deposits into a vault Morpho lists for that token', async () => {
    vi.mocked(fetchListedMorphoVaults).mockResolvedValue([listed]);
    const [approve, deposit] = await build('morpho', { extraParams: { vaultAddress: VAULT } });
    expect(approve.to).toBe(USDC);
    expect(deposit.to).toBe(VAULT);
  });

  // A call to an address without code succeeds, so simulation would not catch these.
  it.each([
    ['is not listed', []],
    ['takes another token', [{ ...listed, asset: SUPPORTED_TOKENS.WETH.addresses.ethereum! }]],
  ])('refuses a vault that %s', async (_, vaults) => {
    vi.mocked(fetchListedMorphoVaults).mockResolvedValue(vaults);
    await expect(build('morpho', { extraParams: { vaultAddress: VAULT } })).rejects.toThrow(
      /does not list/,
    );
  });

  it('refuses when the list cannot be read', async () => {
    vi.mocked(fetchListedMorphoVaults).mockRejectedValue(new Error('down'));
    await expect(build('morpho', { extraParams: { vaultAddress: VAULT } })).rejects.toThrow(
      /could not check/,
    );
  });

  it('can always withdraw, listed or not', async () => {
    const txs = await build('morpho', {
      action: 'withdraw',
      extraParams: { vaultAddress: VAULT },
    });
    expect(txs[0].to).toBe(VAULT);
    expect(fetchListedMorphoVaults).not.toHaveBeenCalled();
  });
});

describe('Euler', () => {
  it('is withheld, and never falls back to a made-up vault', async () => {
    expect(PROTOCOL_REGISTRY.euler.unavailableReason).toBeTruthy();
    await expect(build('euler', {})).rejects.toThrow(/vault/i);
  });
});

describe('Aave rewards', () => {
  it.each([
    'ethereum',
    'arbitrum',
    'base',
  ] as const)('claims from a valid address on %s', async (chain) => {
    const aToken = '0x1111111111111111111111111111111111111111';
    const readContract = async ({ functionName }: { functionName: string }) =>
      functionName === 'getReserveData' ? { aTokenAddress: aToken } : 1n;
    vi.mocked(getPublicClient).mockReturnValue({ readContract } as unknown as ReturnType<
      typeof getPublicClient
    >);
    const [claim] = await PROTOCOL_REGISTRY.aave.rewards!.buildClaimTx({ address: USER, chain });
    expect(isAddress(claim.to)).toBe(true);
  });
});

describe('Pendle redemption', () => {
  const answer = (tx: Record<string, string> = {}) =>
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        action: 'redeem-py',
        inputs: [{ token: PT, amount: '1000000' }],
        requiredApprovals: [{ token: PT, amount: '1000000' }],
        routes: [
          {
            tx: { to: ROUTER, data: `0xdeadbeef${USER.slice(2).padStart(64, '0')}`, ...tx },
            outputs: [{ token: USDC, amount: '990000' }],
          },
        ],
      }),
    });
  const redeem = () =>
    build('pendle', {
      action: 'withdraw',
      asset: 'PT-USDC',
      extraParams: { ptAddress: PT, underlyingAsset: 'USDC' },
    });

  it('approves the exact PT amount to the router, then redeems', async () => {
    answer();
    const txs = await redeem();
    expect(txs).toHaveLength(2);
    expect(txs[0].to).toBe(PT);
    const { functionName, args } = decodeFunctionData({ abi: erc20Abi, data: txs[0].data as Hex });
    expect([functionName, ...(args ?? [])]).toEqual(['approve', getAddress(ROUTER), 1_000_000n]);
    expect(txs[1].to).toBe(ROUTER);
  });

  it('refuses a transaction that does not pay the user', async () => {
    answer({ data: `0xdeadbeef${VAULT.slice(2).padStart(64, '0')}` });
    await expect(redeem()).rejects.toThrow(/your wallet/);
  });

  it('refuses a transaction that also sends ETH', async () => {
    answer({ value: '5' });
    await expect(redeem()).rejects.toThrow(/ETH/);
  });

  it('previews the output the API documents', async () => {
    answer();
    const output = await previewPendleRedemption({
      chain: 'ethereum',
      receiver: USER,
      ptAddress: PT,
      amountIn: '1000000',
      underlyingAddress: USDC,
      slippagePercent: 0.5,
    });
    expect(output).toBe('990000');
  });

  it('has no built-in PT addresses, since those were made up', () => {
    for (const token of Object.values(SUPPORTED_TOKENS)) {
      if (token.symbol.startsWith('PT-')) expect(token.addresses).toEqual({});
    }
  });
});
