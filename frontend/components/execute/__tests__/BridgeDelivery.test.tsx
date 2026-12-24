/**
 * @vitest-environment jsdom
 */

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useBridges } from '@/hooks/useBridges';
import type { SequenceStep } from '@/types/sequencer';
import type { BridgeQuoteParams } from '@/types/shared';
import { BridgeDelivery } from '../BridgeDelivery';

vi.mock('@/hooks/useBridges', () => ({ useBridges: vi.fn() }));

const BRIDGE: BridgeQuoteParams = {
  fromChain: 'arbitrum',
  toChain: 'base',
  token: 'USDC',
  amount: '1',
  recipientAddress: '0x1',
  slippagePercent: 0.5,
};
const STEP: SequenceStep = {
  id: 's',
  label: 'Bridge',
  chain: 'arbitrum',
  status: 'bridging',
  dependsOn: [],
  pluginId: 'across',
  buildParams: BRIDGE,
  txHash: '0xsent',
  route: {
    bridgeId: 'across',
    feeUsd: 1,
    estimatedTimeSeconds: 30,
    expiresAt: '2099-01-01T00:00:00.000Z',
    orderId: '0xorder',
  },
};
const pollStatus = vi.fn();
const onArrived = vi.fn();
// New objects and callbacks on every render, as the plan page makes them.
const ui = () => (
  <BridgeDelivery step={{ ...STEP }} bridge={{ ...BRIDGE }} onArrived={() => onArrived()} />
);
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  onArrived.mockResolvedValue(undefined);
  vi.mocked(useBridges).mockImplementation(() => ({
    getQuotes: vi.fn(),
    pollStatus: (...args) => pollStatus(...args),
  }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('sees the funds arrive while the page re-renders, and says so once', async () => {
  pollStatus.mockResolvedValueOnce({ status: 'pending' }).mockResolvedValue({ status: 'complete' });
  const { rerender } = render(ui());
  for (let i = 0; i < 10; i++) {
    rerender(ui());
    await pass(4000);
  }
  expect(onArrived).toHaveBeenCalledTimes(1);
  expect(pollStatus).toHaveBeenCalledTimes(2);
  expect(pollStatus).toHaveBeenCalledWith(
    expect.objectContaining({
      txHash: '0xsent',
      fromChain: 'arbitrum',
      bridgeId: 'across',
      orderId: '0xorder',
    }),
  );
});

it('does not ask again while an answer is on its way, or once it is gone', async () => {
  let answer: (status: unknown) => void = () => {};
  pollStatus.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  const { unmount } = render(ui());
  await pass(30_000);
  expect(pollStatus).toHaveBeenCalledTimes(1);
  unmount();
  answer({ status: 'complete' });
  await pass(30_000);
  expect(onArrived).not.toHaveBeenCalled();
});

it('keeps looking when a check fails', async () => {
  pollStatus
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ status: 'complete' });
  render(ui());
  await pass(10_000);
  expect(onArrived).toHaveBeenCalledTimes(1);
});

it('offers only another look after a failed delivery, never another transfer', async () => {
  pollStatus
    .mockResolvedValueOnce({ status: 'failed', errorMessage: 'The deposit expired.' })
    .mockResolvedValueOnce({ status: 'complete' });
  render(ui());
  await pass(5000);
  expect(screen.getByText(/The deposit expired\. Verdant will not send it again/)).toBeTruthy();
  expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Check again']);
  await pass(30_000);
  expect(pollStatus).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
  await pass(5000);
  expect(onArrived).toHaveBeenCalledTimes(1);
});

it('says when the arrival could not be saved', async () => {
  pollStatus.mockResolvedValue({ status: 'complete' });
  onArrived.mockRejectedValueOnce(
    new Error('Your funds arrived, but Verdant could not save that.'),
  );
  render(ui());
  await pass(5000);
  expect(screen.getByText(/Your funds arrived/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
  await pass(5000);
  expect(onArrived).toHaveBeenCalledTimes(2);
  expect(screen.queryByText(/Your funds arrived/)).toBeNull();
});
