/**
 * @vitest-environment jsdom
 */

import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SequencePlan } from '@/types/sequencer';
import { useSequenceCost } from '../useSequenceCost';

const START = new Date('2026-01-01T00:00:00Z');
const planOf = (id: string, status: SequencePlan['status'] = 'draft'): SequencePlan => ({
  id,
  walletAddress: '0x1',
  createdAt: START,
  steps: [
    {
      id: 'bridge',
      label: 'Bridge',
      chain: 'base',
      status: 'pending',
      dependsOn: [],
      pluginId: 'across',
      buildParams: {
        fromChain: 'base',
        toChain: 'arbitrum',
        token: 'USDC',
        amount: '1',
        recipientAddress: '0x1',
        slippagePercent: 0.5,
      },
    },
  ],
  status,
  totalCostUsd: 0,
  description: '',
});
const cost = (totalCostUsd: number, quoteFetchedAt = new Date().toISOString()) =>
  Response.json({
    totalCostUsd,
    quoteFetchedAt,
    steps: [
      {
        stepId: 'bridge',
        stepLabel: 'Bridge',
        chain: 'base',
        gasCostUsd: 1,
        quoteExpiresAt: '2099-01-01T00:00:00Z',
      },
    ],
  });

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.useFakeTimers({ now: START });
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  fetchMock.mockReset();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

async function show(first = planOf('one')) {
  const view = renderHook(({ plan }) => useSequenceCost({ plan, walletAddress: '0x1' }), {
    initialProps: { plan: first },
  });
  await pass(0);
  return view;
}

it('ages the bridge quote until it blocks signing, and starts over on a refresh', async () => {
  fetchMock.mockImplementation(async () => cost(1));
  const { result } = await show();
  expect(result.current.staleStepIds.size).toBe(0);
  await pass(36_000);
  expect([...result.current.staleStepIds]).toEqual(['bridge']);
  expect(result.current.expiredStepIds.size).toBe(0);
  await pass(30_000);
  expect([...result.current.expiredStepIds]).toEqual(['bridge']);

  act(() => {
    result.current.refetch();
  });
  await pass(0);
  expect(result.current.staleStepIds.size).toBe(0);
  expect(result.current.expiredStepIds.size).toBe(0);
});

it('neither fetches again nor unblocks an expired quote when a step of the plan moves', async () => {
  fetchMock.mockImplementation(async () => cost(1));
  const { result, rerender } = await show();
  await pass(66_000);
  rerender({ plan: planOf('one', 'in-progress') });
  await pass(0);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect([...result.current.expiredStepIds]).toEqual(['bridge']);
});

it('refuses a cost whose quote time it cannot read', async () => {
  fetchMock.mockResolvedValue(cost(1, 'not a time'));
  const { result } = await show();
  expect(result.current.result).toBeNull();
  expect(result.current.error).toContain('invalid quote timestamp');
  expect(result.current.isLoading).toBe(false);
});

it('shows the answer to the last request, whichever comes first', async () => {
  const answers: ((response: Response) => void)[] = [];
  fetchMock.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
  const { result, rerender } = await show();
  rerender({ plan: planOf('two') });
  answers[1](cost(2));
  await pass(0);
  answers[0](cost(1));
  await pass(0);
  expect(result.current.result?.totalCostUsd).toBe(2);
  expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toEqual({
    planId: 'two',
    walletAddress: '0x1',
  });
});

it('says why a cost did not load, and keeps the last one', async () => {
  fetchMock.mockResolvedValueOnce(cost(1));
  const { result } = await show();
  fetchMock.mockResolvedValueOnce(Response.json({ error: 'Plan not found' }, { status: 404 }));
  act(() => {
    result.current.refetch();
  });
  await pass(0);
  expect(result.current.error).toBe('Plan not found');
  expect(result.current.result?.totalCostUsd).toBe(1);
  fetchMock.mockRejectedValueOnce(new Error('offline'));
  act(() => {
    result.current.refetch();
  });
  await pass(0);
  expect(result.current.error).toBe('Could not load cost preview. Please retry.');
});
