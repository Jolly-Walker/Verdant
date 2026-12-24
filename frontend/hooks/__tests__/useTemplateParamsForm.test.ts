/**
 * @vitest-environment jsdom
 */

import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { usePositions } from '@/hooks/usePositions';
import type { Position } from '@/types/position';
import { useTemplateParams } from '../useTemplateParams';

vi.mock('@/hooks/usePositions', () => ({ usePositions: vi.fn() }));

const position = (fields: Partial<Position>): Position => ({
  id: 'p',
  protocol: 'aave',
  chain: 'ethereum',
  asset: 'USDC',
  assetAddress: '0x1',
  amount: 1,
  amountUsd: 1,
  currentApy: 0.05,
  positionType: 'supply',
  priceUsd: 1,
  claimableRewards: [],
  metadata: {},
  ...fields,
});
const hold = (...positions: Position[]) =>
  vi.mocked(usePositions).mockReturnValue({
    positions,
    isLoading: false,
    error: null,
    refetch: () => {},
    totals: { assetsUsd: 0, debtUsd: 0, netUsd: 0, rewardsUsd: 0 },
  });

const vault = (token: string, chain: string) => ({
  id: `${token}-${chain}`,
  protocol: 'morpho',
  token,
  chain,
  vaultAddress: `0x${token}${chain}`,
  displayName: `Morpho — Steakhouse ${token}`,
});
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  hold();
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockImplementation(async (url) => {
    const query = new URLSearchParams(String(url).split('?')[1]);
    return Response.json({
      destinations: [vault(query.get('token') ?? '', query.get('chain') ?? '')],
    });
  });
});
afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

it('fills the form from a link, and leaves the rest at its defaults', () => {
  const { result } = renderHook(() => useTemplateParams());
  act(() =>
    result.current.hydrate(
      { asset: 'ETH', chain: 'base', protocol: 'morpho', amount: '', cycles: '4', other: 'x' },
      'crossChainRebalance',
    ),
  );
  expect(result.current.values).toEqual({
    asset: 'ETH',
    borrowAsset: 'USDC',
    collateralAsset: 'WETH',
    amount: '100',
    collateralAmount: '1',
    cycles: 4,
    fromChain: 'base',
    toChain: 'base',
    fromProtocol: 'morpho',
    toProtocol: 'aave',
    ptAddress: '',
    fromVault: '',
    toVault: '',
  });
});

it('sizes the unwind cycles from the loan a link names', () => {
  const { result } = renderHook(() => useTemplateParams());
  const loan = { totalDebtUsd: '42000', totalCollateralUsd: '60000', healthFactor: '1.1' };
  const cyclesFor = (...args: Parameters<typeof result.current.hydrate>) => {
    act(() => result.current.hydrate(...args));
    return result.current.values.cycles;
  };
  const sized = cyclesFor(loan, 'deleverageAave');
  expect(sized).toBe(1);
  expect(cyclesFor(loan, null)).toBe(sized);
  expect(cyclesFor(loan, 'bridgeAndDeposit')).toBe(2);
  expect(cyclesFor({ ...loan, cycles: '7' }, 'deleverageAave')).toBe(7);
  expect(cyclesFor({ ...loan, cycles: 'many' }, 'deleverageAave')).toBe(2);
  expect(cyclesFor({ ...loan, totalDebtUsd: '0' }, 'deleverageAave')).toBe(2);
});

it('sends each template what it needs, in base units', () => {
  hold(
    position({ positionType: 'borrow', amount: 100, amountUsd: 100, healthFactor: 2 }),
    position({ asset: 'WETH', amount: 1, amountUsd: 400 }),
  );
  const { result } = renderHook(() => useTemplateParams());
  expect(result.current.buildParams('bridgeAndDeposit')).toEqual({
    asset: 'USDC',
    amount: '100000000',
    fromChain: 'ethereum',
    toChain: 'arbitrum',
    fromProtocol: 'wallet',
    toProtocol: 'aave',
    toVaultAddress: undefined,
  });
  const debt = {
    borrowAsset: 'USDC',
    collateralAsset: 'WETH',
    protocol: 'aave',
    chain: 'ethereum',
  };
  expect(result.current.buildParams('repayAndWithdraw')).toEqual({
    ...debt,
    borrowAmount: '100000000',
    collateralAmount: '1000000000000000000',
  });
  expect(result.current.buildParams('deleverageAave')).toEqual({
    ...debt,
    totalDebt: '100000000',
    totalCollateral: '1000000000000000000',
    initialHealthFactor: 2,
    cycles: 2,
  });
  expect(result.current.buildParams('crossChainRebalance')).toEqual({
    asset: 'USDC',
    amount: '100000000',
    fromProtocol: 'aave',
    fromVaultAddress: undefined,
    fromChain: 'ethereum',
    toProtocol: 'aave',
    toVaultAddress: undefined,
    toChain: 'arbitrum',
  });
  expect(result.current.buildParams('custom')).toEqual({});
});

it.each([
  ['PT-eETH', 'PT-eETH', 'eETH', '100000000000000000000'],
  ['ETH', 'PT-eETH', 'ETH', '100000000000000000000'],
  ['USDC', 'PT-USDC', 'USDC', '100000000'],
])('exits a Pendle position linked as %s', (asset, ptAsset, underlyingAsset, amount) => {
  const { result } = renderHook(() => useTemplateParams());
  act(() => result.current.hydrate({ asset, ptAddress: '0xpt' }, 'exitPendle'));
  expect(result.current.buildParams('exitPendle')).toEqual({
    ptAsset,
    ptAddress: '0xpt',
    amount,
    underlyingAsset,
    fromChain: 'ethereum',
    toChain: 'arbitrum',
    toProtocol: 'aave',
  });
});

it('offers only the vaults that take the chosen token on the chosen chain', async () => {
  const held = { vaultAddress: '0xheld', vaultName: 'Held USDC' };
  hold(
    position({ protocol: 'morpho', metadata: held }),
    position({ protocol: 'morpho', chain: 'base', metadata: held }),
    position({ metadata: held }),
  );
  const offered: unknown[] = [];
  const { result } = renderHook(() => {
    const form = useTemplateParams();
    for (const v of form.vaults?.to ?? [])
      offered.push([form.values.asset, form.values.toChain, v.address]);
    return form;
  });
  expect(result.current.vaults?.from).toEqual([{ address: '0xheld', name: 'Held USDC' }]);
  expect(result.current.vaults?.to).toBeNull();
  expect(fetchMock).not.toHaveBeenCalled();

  act(() => result.current.setValue('toProtocol', 'morpho'));
  await waitFor(() =>
    expect(result.current.vaults?.to).toEqual([
      { address: '0xUSDCarbitrum', name: 'Steakhouse USDC' },
    ]),
  );
  expect(result.current.buildParams('bridgeAndDeposit')).toMatchObject({
    toVaultAddress: '0xUSDCarbitrum',
  });

  act(() => result.current.setValue('toChain', 'base'));
  expect(result.current.vaults?.to).toBeNull();
  await waitFor(() => expect(result.current.vaults?.to?.[0].address).toBe('0xUSDCbase'));
  act(() => result.current.setValue('asset', 'ETH'));
  await waitFor(() => expect(result.current.vaults?.to?.[0].address).toBe('0xETHbase'));
  for (const [asset, chain, address] of offered as string[][])
    expect(address).toBe(`0x${asset}${chain}`);

  fetchMock.mockResolvedValue(new Response('', { status: 500 }));
  act(() => result.current.setValue('asset', 'USDC'));
  await waitFor(() => expect(result.current.vaults?.toFailed).toBe(true));
});
