/**
 * @vitest-environment jsdom
 */

import { act, cleanup, render } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SequencePlanView } from '@/components/sequence/SequencePlanView';
import { useSequencer } from '@/hooks/useSequencer';
import { getActiveStep } from '@/lib/sequencer/engine';
import { fetchWithTimeout } from '@/lib/utils/fetch';
import type { SequencePlan, SequenceStep } from '@/types/sequencer';
import SequenceExecutionPage from '../page';

vi.mock('@/hooks/useSequencer', () => ({ useSequencer: vi.fn() }));
vi.mock('@/hooks/useWallet', () => ({ useWallet: () => ({ address: '0x1' }) }));
vi.mock('@/hooks/useSequenceCost', () => ({
  useSequenceCost: () => ({ staleStepIds: new Set(), expiredStepIds: new Set() }),
}));
vi.mock('@/components/layout/Page', () => ({
  Page: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('@/components/sequence/SequencePlanView', () => ({
  SequencePlanView: (props: ComponentProps<typeof SequencePlanView>) => {
    shown = props;
    return null;
  },
}));
vi.mock('@/lib/utils/fetch', () => ({ fetchWithTimeout: vi.fn() }));

let shown: ComponentProps<typeof SequencePlanView>;

const hook = {
  createPlan: vi.fn(),
  simulateStep: vi.fn(),
  executeStep: vi.fn(),
  resumeStep: vi.fn(),
  recoverStep: vi.fn(),
  completeBridge: vi.fn(),
  setPlan: vi.fn(),
  busyStepId: null,
};

const supply = (fields: Partial<SequenceStep>): SequenceStep => ({
  id: 's',
  label: 'Supply',
  chain: 'base',
  status: 'pending',
  dependsOn: [],
  pluginId: 'aave',
  buildParams: {
    action: 'supply',
    protocol: 'aave',
    chain: 'base',
    asset: 'USDC',
    amount: '1',
    userAddress: '0x1',
  },
  ...fields,
});

/** Renders the page on a plan with this one step, as a fresh object each time. */
async function open(step: SequenceStep, view?: ReturnType<typeof render>) {
  const plan: SequencePlan = {
    id: 'p',
    walletAddress: '0x1',
    createdAt: new Date(),
    steps: [step],
    status: 'draft',
    totalCostUsd: 0,
    description: '',
  };
  vi.mocked(useSequencer).mockReturnValue({ ...hook, plan, currentStep: getActiveStep(plan) });
  const page = <SequenceExecutionPage params={{ planId: 'p' }} />;
  await act(async () => {
    if (view) view.rerender(page);
    else view = render(page);
  });
  return view;
}

beforeEach(() => {
  vi.clearAllMocks();
  hook.simulateStep.mockResolvedValue({ success: true });
  hook.resumeStep.mockResolvedValue('0xa');
  vi.mocked(fetchWithTimeout).mockImplementation(async () =>
    Response.json({ plan: { createdAt: '2026-01-01T00:00:00Z', steps: [] } }),
  );
});
afterEach(cleanup);

it('simulates a step again once its approval is mined, and once per transaction', async () => {
  const view = await open(supply({}));
  await open(supply({}), view);
  expect(hook.simulateStep).toHaveBeenCalledTimes(1);
  for (const status of ['simulating', 'ready', 'signing', 'pending'] as const)
    await open(supply({ status }), view);
  expect(hook.simulateStep).toHaveBeenCalledTimes(2);
});

it('waits again, once, for a transaction sent before a reload', async () => {
  const sent = supply({
    status: 'signing',
    transactions: [
      {
        unsignedTx: { chainId: 8453, to: '0x', data: '0x', value: 0n, description: '' },
        txHash: '0xa',
      },
    ],
  });
  hook.resumeStep.mockRejectedValue(new Error('not confirmed yet'));
  const view = await open(sent);
  await open({ ...sent }, view);
  expect(hook.resumeStep.mock.calls).toEqual([['s']]);
  expect(hook.simulateStep).not.toHaveBeenCalled();
  expect(hook.executeStep).not.toHaveBeenCalled();
});

it('leaves the simulation of a bridge step to its route choice', async () => {
  await open(
    supply({
      pluginId: 'across',
      buildParams: {
        fromChain: 'arbitrum',
        toChain: 'base',
        token: 'USDC',
        amount: '1',
        recipientAddress: '0x1',
        slippagePercent: 0.5,
      },
    }),
  );
  expect(hook.simulateStep).not.toHaveBeenCalled();
});

it('keeps the reason a simulation did not run until the next attempt', async () => {
  hook.simulateStep.mockRejectedValueOnce(new Error('No simulator'));
  const view = await open(supply({}));
  await open(supply({ status: 'failed' }), view);
  expect(shown.problem).toEqual({ stepId: 's', message: 'No simulator' });
  expect(hook.simulateStep).toHaveBeenCalledTimes(1);
  await act(async () => shown.onSimulate('s'));
  expect(hook.simulateStep).toHaveBeenCalledTimes(2);
  expect(shown.problem).toBeNull();
});

it('keeps the reason a signature failed while the plan moves on to the next step', async () => {
  hook.executeStep.mockRejectedValueOnce(new Error('Sent, but not saved'));
  const view = await open(supply({ status: 'ready' }));
  await act(async () => shown.onSign('s'));
  await open(supply({ status: 'confirmed' }), view);
  await open(supply({ id: 'next' }), view);
  expect(shown.problem).toEqual({ stepId: 's', message: 'Sent, but not saved' });
});

it('loads the plan of the connected wallet', async () => {
  await open(supply({}));
  expect(fetchWithTimeout).toHaveBeenCalledWith('/api/sequencer/plan/p?wallet=0x1');
  expect(hook.setPlan).toHaveBeenCalledWith({ createdAt: new Date('2026-01-01'), steps: [] });
});

it('says when the plan did not load', async () => {
  vi.mocked(fetchWithTimeout).mockResolvedValue(new Response('', { status: 404 }));
  const view = await open(supply({}));
  expect(view?.container.textContent).toContain('Plan not found or unauthorized');
});
