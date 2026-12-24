/**
 * @vitest-environment jsdom
 */

import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { usePositions } from '@/hooks/usePositions';
import { useWallet } from '@/hooks/useWallet';
import { PositionsProvider } from '../PositionsProvider';

vi.mock('@/hooks/useWallet', () => ({ useWallet: vi.fn() }));
vi.mock('@/hooks/useDemoPositions', () => ({ useDemoPositions: vi.fn() }));

/** Requests by wallet, answered when the test says so. */
const answers = new Map<string, (ok: boolean) => void>();

const connect = (evmAddress: string) =>
  vi.mocked(useWallet).mockReturnValue({
    evmAddress,
    solanaAddress: undefined,
    isConnected: true,
    isMounted: true,
  } as unknown as ReturnType<typeof useWallet>);

beforeEach(() => {
  answers.clear();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal('fetch', (url: string) => {
    const wallet = new URL(url).searchParams.get('address') ?? '';
    return new Promise((resolve) => {
      answers.set(wallet, (ok) =>
        resolve({
          ok,
          status: ok ? 200 : 500,
          json: async () => ({
            positions: [
              { id: wallet, amountUsd: 100, positionType: 'supply', claimableRewards: [] },
            ],
          }),
        }),
      );
    });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const answer = (wallet: string, ok = true) => act(async () => answers.get(wallet)?.(ok));

async function switchedFromAToB() {
  connect('A');
  const view = renderHook(() => usePositions(), { wrapper: PositionsProvider });
  await answer('A');
  await waitFor(() => expect(view.result.current.positions.map((p) => p.id)).toEqual(['A']));
  connect('B');
  view.rerender();
  return view.result;
}

it('drops one wallet’s positions as soon as another connects', async () => {
  const result = await switchedFromAToB();
  expect(result.current.positions).toEqual([]);
  expect(result.current.totals.netUsd).toBe(0);
  expect(result.current.isLoading).toBe(true);

  await answer('B');
  expect(result.current.positions.map((p) => p.id)).toEqual(['B']);
  expect(result.current.isLoading).toBe(false);
});

it('shows nothing of the old wallet when the new one fails to load', async () => {
  const result = await switchedFromAToB();
  await answer('B', false);
  expect(result.current.positions).toEqual([]);
  expect(result.current.isLoading).toBe(false);
  expect(result.current.error).not.toBeNull();
});

it('ignores an answer that arrives after the wallet changed', async () => {
  connect('A');
  const { result, rerender } = renderHook(() => usePositions(), { wrapper: PositionsProvider });
  connect('B');
  rerender();
  await answer('B');
  await answer('A');
  expect(result.current.positions.map((p) => p.id)).toEqual(['B']);
});

it('keeps what is shown when a refresh of the same wallet fails', async () => {
  connect('A');
  const { result } = renderHook(() => usePositions(), { wrapper: PositionsProvider });
  await answer('A');
  act(() => {
    result.current.refetch();
  });
  await answer('A', false);
  expect(result.current.positions.map((p) => p.id)).toEqual(['A']);
  expect(result.current.error).not.toBeNull();
});

it('says which venues were not read, and still shows the rest', async () => {
  vi.stubGlobal('fetch', async () => ({
    ok: true,
    json: async () => ({
      positions: [{ id: 'A', amountUsd: 100, positionType: 'supply', claimableRewards: [] }],
      unread: ['Morpho on Base', 'Aave on Ethereum'],
    }),
  }));
  connect('A');
  const { result } = renderHook(() => usePositions(), { wrapper: PositionsProvider });
  await waitFor(() =>
    expect(result.current.error).toBe(
      'Verdant could not read Morpho on Base and Aave on Ethereum. Anything you hold there is missing here.',
    ),
  );
  expect(result.current.positions.map((p) => p.id)).toEqual(['A']);
});
