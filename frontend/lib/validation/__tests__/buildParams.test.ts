import { expect, it } from 'vitest';
import { getDepositDestinations } from '@/lib/sequenceBuilder/destinations.mock';
import { buildSequencePlan } from '@/lib/sequenceBuilder/logic';
import type { ReadySequence, TerminalStep, TokenState } from '@/lib/sequenceBuilder/types';
import { buildParamsSchema } from '../buildParams';

const usdc: TokenState = { token: 'USDC', chain: 'arbitrum', amount: 500, amountUsd: 500 };
const [destination] = getDepositDestinations('USDC', 'arbitrum');

const transit: ReadySequence['transit'] = [
  { kind: 'withdraw', tokenIn: usdc, tokenOut: usdc },
  {
    kind: 'bridge',
    tokenIn: usdc,
    bridgeId: 'across',
    feeUsd: 0.9,
    tokenOut: { ...usdc, chain: 'base' },
  },
  { kind: 'swap', tokenIn: usdc, feeUsd: 0.4, tokenOut: { ...usdc, token: 'WETH' } },
  { kind: 'repayAndWithdraw', tokenIn: usdc, targetPositionId: 'none', tokenOut: usdc },
];

const ends: TerminalStep[] = [
  { kind: 'deposit', tokenIn: usdc, destination },
  { kind: 'repay', tokenIn: usdc, targetPositionId: 'none' },
];

it.each(ends)('takes every step the sequence builder makes, up to a $kind, unchanged', (end) => {
  const plan = buildSequencePlan(
    { source: usdc, transit, end },
    '0x8ab71ad4037a06002fdcfbef051f2fa9799df240',
    [],
  );
  expect(plan.steps).toHaveLength(6);
  for (const { buildParams } of plan.steps) {
    const posted = JSON.parse(JSON.stringify(buildParams));
    expect(buildParamsSchema.parse(posted)).toEqual(posted);
  }
});

it.each([-1, 51])('refuses a bridge step that tolerates %d percent slippage', (slippagePercent) => {
  const step = {
    fromChain: 'arbitrum',
    toChain: 'base',
    token: 'USDC',
    amount: '1000000',
    recipientAddress: '0x8ab71ad4037a06002fdcfbef051f2fa9799df240',
    slippagePercent: 0.5,
  };
  expect(buildParamsSchema.safeParse(step).success).toBe(true);
  expect(buildParamsSchema.safeParse({ ...step, slippagePercent }).success).toBe(false);
});
