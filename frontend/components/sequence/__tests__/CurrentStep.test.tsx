/**
 * @vitest-environment jsdom
 */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SequenceStep, StepTransaction } from '@/types/sequencer';
import { CurrentStep, type StepProblem } from '../CurrentStep';

vi.mock('@/components/execute/StepOneBridge', () => ({ StepOneBridge: () => null }));
afterEach(cleanup);

const NOT_RECORDED = 'Transaction successful on-chain, but Verdant could not save it.';
const REVERT = 'ERC20: transfer amount exceeds balance';
const HASH = `0x${'a'.repeat(64)}`;

const tx = (description: string, sent: Partial<StepTransaction> = {}): StepTransaction => ({
  unsignedTx: { chainId: 8453, to: '0x', data: '0x', value: 0n, description },
  ...sent,
});
const deposit = (fields: Partial<SequenceStep> = {}): SequenceStep => ({
  id: 'two',
  label: 'Deposit USDC',
  chain: 'base',
  status: 'ready',
  dependsOn: [],
  pluginId: 'aave',
  buildParams: {
    action: 'supply',
    protocol: 'aave',
    chain: 'base',
    asset: 'USDC',
    amount: '100000000',
    userAddress: '0x1',
  },
  simulation: { success: true, simulatedAt: new Date() },
  ...fields,
});
const reverted = deposit({
  status: 'failed',
  simulation: { success: false, revertReason: REVERT, simulatedAt: new Date() },
});

const on = { sign: vi.fn(), simulate: vi.fn(), resume: vi.fn(), recover: vi.fn() };
beforeEach(() => {
  vi.clearAllMocks();
});

const show = (step: SequenceStep, problem: StepProblem | null = null, isBusy = false) =>
  render(
    <CurrentStep
      step={step}
      position={2}
      total={2}
      isQuoteExpired={false}
      problem={problem}
      warnings={[]}
      isBusy={isBusy}
      onSign={on.sign}
      onSimulate={on.simulate}
      onResume={on.resume}
      onRecover={on.recover}
      onBridgeArrived={async () => {}}
    />,
  );
const buttons = () => screen.queryAllByRole('button').map((b) => b.textContent);

it('keeps a step’s own revert reason when the step before it left a problem', () => {
  show(reverted, { stepId: 'one', message: NOT_RECORDED });
  expect(screen.getByText(NOT_RECORDED)).toBeTruthy();
  expect(screen.getByText('Simulation failed')).toBeTruthy();
  expect(screen.getByText(REVERT)).toBeTruthy();
});

it('says a problem with this step once, in place of the older simulation', () => {
  show(reverted, { stepId: 'two', message: 'Could not reach the simulator.' });
  expect(screen.getAllByText('Could not reach the simulator.')).toHaveLength(1);
  expect(screen.queryByText(REVERT)).toBeNull();
});

it('says how many wallet confirmations a step takes, and which one is next', () => {
  show(
    deposit({
      transactions: [tx('Approve Aave', { txHash: HASH, confirmed: true }), tx('Supply 100 USDC')],
    }),
  );
  expect(screen.getByText(/takes 2 confirmations in your wallet/)).toBeTruthy();
  const items = screen.getAllByRole('listitem');
  expect(items[0].textContent).toContain('Approve Aave, done');
  expect(items[1].getAttribute('aria-current')).toBe('step');
  fireEvent.click(screen.getByRole('button', { name: 'Sign 2 of 2' }));
  expect(on.sign).toHaveBeenCalledTimes(1);
  cleanup();

  show(deposit({ transactions: [tx('Withdraw 100 USDC')] }));
  expect(screen.getByText(/Withdraw 100 USDC\. It takes one confirmation/)).toBeTruthy();
});

it('divides a simulated amount by the token’s decimals once', () => {
  const change = (amount: string, asset: string, decimals: number) => ({
    asset,
    assetAddress: '0x',
    change: amount,
    type: 'balance' as const,
    decimals,
    chainId: 'base' as const,
  });
  show(
    deposit({
      simulation: {
        success: true,
        simulatedAt: new Date(),
        stateChanges: [change('-100000000', 'USDC', 6), change('Some', '0x8787...a4e2', 0)],
      },
    }),
  );
  expect(document.body.textContent).toContain('100 USDC leaves');
  expect(document.body.textContent).toContain('0x8787...a4e2 moves');
  expect(document.body.textContent).not.toContain('NaN');
});

it('says a mined approval stays done when what follows fails', () => {
  show({ ...reverted, transactions: [tx('Approve', { txHash: HASH, confirmed: true })] });
  expect(screen.getByText(/will not be asked for again/)).toBeTruthy();
});

it('offers nothing to press while the wallet is open', () => {
  show(deposit({ status: 'signing', transactions: [tx('Supply')] }), null, true);
  expect(screen.getByText('Waiting for your wallet')).toBeTruthy();
  expect(buttons()).toEqual([]);
});

it('only looks again for a transaction that was sent', () => {
  show(deposit({ status: 'signing', transactions: [tx('Supply', { txHash: HASH })] }));
  fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
  expect(on.resume).toHaveBeenCalledTimes(1);
  expect(on.sign).not.toHaveBeenCalled();
});

it('asks what happened when the wallet’s answer was lost', () => {
  show(deposit({ status: 'signing', transactions: [tx('Supply')] }));
  const use = screen.getByRole('button', { name: 'Use this transaction' });
  const input = screen.getByLabelText(/enter the transaction hash/);
  fireEvent.change(input, { target: { value: '0x123' } });
  expect(use).toHaveProperty('disabled', true);
  fireEvent.change(input, { target: { value: ` ${HASH} ` } });
  fireEvent.click(use);
  expect(on.recover).toHaveBeenLastCalledWith(HASH);
  fireEvent.click(screen.getByRole('button', { name: 'It is not there, start again' }));
  expect(on.recover).toHaveBeenLastCalledWith();
});
