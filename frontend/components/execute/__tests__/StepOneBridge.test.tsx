/**
 * @vitest-environment jsdom
 */

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useBridges } from '@/hooks/useBridges';
import type { SequenceStep, StepTransaction } from '@/types/sequencer';
import type { BridgeId, BridgeQuoteParams } from '@/types/shared';
import { StepOneBridge } from '../StepOneBridge';

vi.mock('@/hooks/useBridges', () => ({ useBridges: vi.fn() }));
vi.mock('@/hooks/useWallet', () => ({ useWallet: () => ({ evmAddress: '0x1' }) }));

const getQuotes = vi.fn();
const onSimulate = vi.fn();
const onSign = vi.fn();
const quote = (bridgeId: BridgeId, feeUsd: number) => ({
  bridgeId,
  feeUsd,
  estimatedTimeSeconds: 30,
});
const BRIDGE: BridgeQuoteParams = {
  fromChain: 'arbitrum',
  toChain: 'base',
  token: 'USDC',
  amount: '180000000000',
  recipientAddress: '0x1',
  slippagePercent: 0.5,
};
const tx = (description: string, sent: Partial<StepTransaction> = {}): StepTransaction => ({
  unsignedTx: { chainId: 42161, to: '0x', data: '0x', value: 0n, description },
  ...sent,
});
const bridgeStep = (fields: Partial<SequenceStep> = {}): SequenceStep => ({
  id: 's',
  label: 'Bridge',
  chain: 'arbitrum',
  status: 'pending',
  dependsOn: [],
  pluginId: 'across',
  buildParams: BRIDGE,
  ...fields,
});
const ready = (bridgeId: BridgeId = 'across', fields: Partial<SequenceStep> = {}) =>
  bridgeStep({
    status: 'ready',
    transactions: [tx('Approve'), tx('Bridge')],
    route: {
      bridgeId,
      feeUsd: bridgeId === 'across' ? 0.9 : 1.5,
      estimatedTimeSeconds: 30,
      expiresAt: '2099-01-01T00:00:00.000Z',
    },
    ...fields,
  });
const ui = (step: SequenceStep, problem: string | null = null, isBusy = false) => (
  <StepOneBridge
    step={step}
    bridge={BRIDGE}
    problem={problem}
    isBusy={isBusy}
    onSimulate={onSimulate}
    onSign={onSign}
  />
);

beforeEach(() => {
  vi.resetAllMocks();
  getQuotes.mockResolvedValue([quote('across', 0.9), quote('chainlink', 1.5)]);
  const bridges = { getQuotes, pollStatus: vi.fn() };
  vi.mocked(useBridges).mockReturnValue(bridges as ReturnType<typeof useBridges>);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('says what another bridge adds to the plan, and nothing for the planned one', async () => {
  render(ui(ready()));
  const ccip = await screen.findByRole('button', { name: /CCIP/ });
  expect(screen.queryByText(/This route costs/)).toBeNull();
  fireEvent.click(ccip);
  expect(screen.getByText(/This route costs/).textContent).toContain('$0.60 more than');
  fireEvent.click(screen.getByRole('button', { name: /Across/ }));
  expect(screen.queryByText(/This route costs/)).toBeNull();
});

it('simulates the first route once, and again after the approval is mined', async () => {
  const { rerender } = render(ui(bridgeStep()));
  await screen.findByRole('button', { name: /Across/ });
  rerender(ui(bridgeStep()));
  expect(onSimulate.mock.calls).toEqual([['across']]);

  rerender(ui(ready()));
  fireEvent.click(screen.getByRole('button', { name: 'Sign 1 of 2' }));
  expect(onSign).toHaveBeenCalledTimes(1);

  const approved = [tx('Approve', { txHash: '0xa', confirmed: true }), tx('Bridge')];
  rerender(ui(bridgeStep({ transactions: approved })));
  expect(onSimulate).toHaveBeenCalledTimes(2);
  rerender(ui(ready('across', { transactions: approved })));
  expect(screen.getByRole('button', { name: 'Sign 2 of 2' })).toBeTruthy();
});

it('never signs a route other than the one that was simulated', async () => {
  render(ui(ready()));
  fireEvent.click(await screen.findByRole('button', { name: /CCIP/ }));
  expect(onSimulate).toHaveBeenLastCalledWith('chainlink');
  expect(screen.getByRole('button', { name: 'Sign 1 of 2' })).toHaveProperty('disabled', true);
});

it('waits for the user after a failure, then tries again', async () => {
  render(ui(bridgeStep({ status: 'failed' }), 'ERC20: insufficient balance'));
  expect(await screen.findByText('ERC20: insufficient balance')).toBeTruthy();
  expect(onSimulate).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(onSimulate.mock.calls).toEqual([['across']]);
  expect(onSign).not.toHaveBeenCalled();
});

it('looks for routes again when none came back', async () => {
  getQuotes.mockRejectedValueOnce(new Error('offline'));
  render(ui(bridgeStep()));
  fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
  await screen.findByRole('button', { name: /Across/ });
  expect(onSimulate.mock.calls).toEqual([['across']]);
});

it('asks for a new quote once the simulated one runs out', async () => {
  vi.useFakeTimers();
  const expiresAt = new Date(Date.now() + 60_000).toISOString();
  const { route } = ready();
  render(ui(ready('across', { route: route && { ...route, expiresAt } })));
  await act(() => vi.advanceTimersByTimeAsync(1000));
  expect(screen.getByRole('button', { name: 'Sign 1 of 2' })).toBeTruthy();
  await act(() => vi.advanceTimersByTimeAsync(60_000));
  fireEvent.click(screen.getByRole('button', { name: /Quote expired/ }));
  expect(onSimulate.mock.calls).toEqual([['across']]);
});

it('simulates once when the device clock is ahead', async () => {
  const simulatedAt = new Date(Date.now() - 120_000);
  const { route } = ready();
  const fresh = ready('across', {
    simulation: { success: true, simulatedAt },
    route: route && { ...route, expiresAt: new Date(Date.now() - 30_000).toISOString() },
  });
  const { rerender } = render(ui(bridgeStep()));
  await screen.findByRole('button', { name: /Across/ });
  rerender(ui(bridgeStep({ status: 'simulating' })));
  rerender(ui(fresh));
  expect(onSimulate).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', { name: 'Sign 1 of 2' })).toHaveProperty('disabled', false);
});

it('quotes a stored route again when it ran out before the page was opened', async () => {
  const { route } = ready();
  const expiresAt = new Date(Date.now() - 1000).toISOString();
  render(ui(ready('across', { route: route && { ...route, expiresAt } })));
  await screen.findByRole('button', { name: /Across/ });
  expect(onSimulate.mock.calls).toEqual([['across']]);
});
