/**
 * @vitest-environment jsdom
 */

import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useDestinations } from '../useDestinations';

const answers: ((response: Response) => void)[] = [];
const fetchMock = vi.fn<typeof fetch>(() => new Promise((resolve) => answers.push(resolve)));
const listOf = (id: string) => Response.json({ destinations: [{ id }] });

beforeEach(() => {
  answers.length = 0;
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  fetchMock.mockClear();
  vi.unstubAllGlobals();
});

const show = (token = 'USDC') =>
  renderHook(({ t }) => useDestinations(t, 'base'), { initialProps: { t: token } });

it('is loading until the list for this token arrives', async () => {
  const { result, rerender } = show();
  expect(result.current).toMatchObject({ isLoading: true, destinations: [], error: null });
  expect(fetchMock).toHaveBeenCalledWith('/api/destinations?token=USDC&chain=base');
  rerender({ t: 'ETH' });
  await act(async () => answers[1](listOf('eth')));
  await act(async () => answers[0](listOf('usdc')));
  expect(result.current).toMatchObject({ isLoading: false, destinations: [{ id: 'eth' }] });
});

it('says when the list did not load, and asks again', async () => {
  const { result } = show();
  await act(async () => answers[0](new Response('', { status: 500 })));
  expect(result.current).toMatchObject({ isLoading: false, error: 'HTTP 500' });
  act(() => result.current.refetch());
  expect(result.current).toMatchObject({ isLoading: true, error: null });
  await act(async () => answers[1](listOf('usdc')));
  await waitFor(() => expect(result.current.destinations).toHaveLength(1));
  expect(result.current.error).toBeNull();
});

it('asks for nothing without a token', () => {
  expect(show('').result.current).toMatchObject({ isLoading: true, destinations: [] });
  expect(fetchMock).not.toHaveBeenCalled();
});
