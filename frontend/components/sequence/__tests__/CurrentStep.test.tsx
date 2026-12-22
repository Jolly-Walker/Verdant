/**
 * @vitest-environment jsdom
 */

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { SequenceStep } from '@/types/sequencer';
import { CurrentStep, type StepProblem } from '../CurrentStep';

vi.mock('@/components/execute/StepOneBridge', () => ({ StepOneBridge: () => null }));
afterEach(cleanup);

const NOT_RECORDED = 'Transaction successful on-chain, but Verdant database could not be updated.';
const REVERT = 'ERC20: transfer amount exceeds balance';

const reverted = {
  id: 'two',
  label: 'Deposit USDC',
  chain: 'base',
  status: 'failed',
  buildParams: {},
  simulation: { success: false, revertReason: REVERT },
} as unknown as SequenceStep;

const show = (problem: StepProblem | null) =>
  render(
    <CurrentStep
      step={reverted}
      position={2}
      total={2}
      isQuoteExpired={false}
      problem={problem}
      warnings={[]}
      onSign={() => {}}
      onRetrySimulation={() => {}}
      onBridged={() => {}}
    />,
  );

it('keeps a step’s own revert reason when the step before it left a problem', () => {
  show({ stepId: 'one', message: NOT_RECORDED });
  expect(screen.getByText(NOT_RECORDED)).toBeTruthy();
  expect(screen.getByText('Simulation failed')).toBeTruthy();
  expect(screen.getByText(REVERT)).toBeTruthy();
});

it('says a problem with this step once, in place of the older simulation', () => {
  show({ stepId: 'two', message: 'Could not reach the simulator.' });
  expect(screen.getAllByText('Could not reach the simulator.')).toHaveLength(1);
  expect(screen.queryByText(REVERT)).toBeNull();
});
