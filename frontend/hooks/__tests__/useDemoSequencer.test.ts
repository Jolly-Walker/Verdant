/**
 * @vitest-environment jsdom
 */

import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { loadDemoPlan } from '@/lib/demo/sequencer';
import { useDemoSequencer } from '../useDemoSequencer';

beforeEach(() => {
  vi.useFakeTimers();
  sessionStorage.clear();
});
afterEach(() => vi.useRealTimers());

async function finish<T>(start: () => Promise<T>): Promise<T> {
  let done: Promise<T> | undefined;
  await act(async () => {
    done = start();
    await vi.runAllTimersAsync();
  });
  if (!done) throw new Error('Not started');
  return done;
}

it('runs a plan step by step, and keeps what is on screen in the session', async () => {
  const { result } = renderHook(() => useDemoSequencer());
  const { id } = await finish(() =>
    result.current.createPlan('bridgeAndDeposit', {
      asset: 'USDC',
      amount: '1000000000',
      fromChain: 'arbitrum',
      toChain: 'base',
      fromProtocol: 'wallet',
      toProtocol: 'aave',
    }),
  );
  const stored = () => loadDemoPlan(id)?.steps.map((s) => s.status);
  const [bridge, deposit] = result.current.plan?.steps ?? [];
  expect(result.current.currentStep?.id).toBe(bridge.id);

  await expect(result.current.executeStep(bridge.id)).rejects.toThrow('Step not ready');
  await finish(() => result.current.simulateStep(bridge.id));
  expect(stored()).toEqual(['ready', 'pending']);
  expect(result.current.plan?.steps[0].route).toBeDefined();

  await finish(() => result.current.executeStep(bridge.id));
  expect(result.current.busyStepId).toBeNull();
  expect(stored()).toEqual(['bridging', 'pending']);

  await finish(() => result.current.completeBridge(bridge.id));
  expect(stored()).toEqual(['confirmed', 'pending']);
  expect(result.current.currentStep?.id).toBe(deposit.id);
  await expect(result.current.simulateStep('nothing')).rejects.toThrow('No active plan');
  expect(result.current.plan?.status).toBe('in-progress');

  const restored = loadDemoPlan(id);
  act(() => result.current.setPlan(null));
  expect(result.current.plan).toBeNull();
  act(() => result.current.setPlan(restored));
  expect(result.current.plan).toEqual(restored);
});
