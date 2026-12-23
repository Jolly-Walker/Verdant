/**
 * @vitest-environment jsdom
 */

import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useSequencer } from '@/hooks/useSequencer';
import { getActiveStep } from '@/lib/sequencer/engine';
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
vi.mock('@/components/sequence/SequencePlanView', () => ({ SequencePlanView: () => null }));
vi.mock('@/lib/utils/fetch', () => ({
  fetchWithTimeout: async () => ({ ok: true, json: async () => ({ plan: {} }) }),
}));

const hook = {
  isSimulating: false,
  createPlan: vi.fn(),
  simulateStep: vi.fn(),
  executeStep: vi.fn(),
  resumeStep: vi.fn(),
  recoverStep: vi.fn(),
  completeBridge: vi.fn(),
  reset: vi.fn(),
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
