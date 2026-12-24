import { expect, it } from 'vitest';
import { getDepositDestinations } from '@/lib/sequenceBuilder/destinations.mock';
import { builderStepsToSequencePlan } from '@/lib/sequenceBuilder/logic';
import type { BuilderStep, TokenState } from '@/lib/sequenceBuilder/types';
import { buildParamsSchema } from '../buildParams';

const usdc: TokenState = { token: 'USDC', chain: 'arbitrum', amount: 500, amountUsd: 500 };
const [destination] = getDepositDestinations('USDC', 'arbitrum');

const steps: BuilderStep[] = [
  { kind: 'source', tokenOut: usdc },
  { kind: 'withdraw', sourcePositionId: 'none', tokenIn: usdc, tokenOut: usdc },
  {
    kind: 'bridge',
    tokenIn: usdc,
    toChain: 'base',
    bridgeId: 'across',
    feeUsd: 0.9,
    tokenOut: usdc,
  },
  { kind: 'swap', tokenIn: usdc, toToken: 'WETH', feeUsd: 0.4, tokenOut: usdc },
  { kind: 'deposit', tokenIn: usdc, destination },
  { kind: 'repay', tokenIn: usdc, targetPositionId: 'none' },
  { kind: 'repayAndWithdraw', tokenIn: usdc, targetPositionId: 'none', tokenOut: usdc },
];

it('takes every step the sequence builder makes, unchanged', () => {
  const plan = builderStepsToSequencePlan(steps, '0x8ab71ad4037a06002fdcfbef051f2fa9799df240', []);
  expect(plan.steps).toHaveLength(7);
  for (const { buildParams } of plan.steps) {
    const posted = JSON.parse(JSON.stringify(buildParams));
    expect(buildParamsSchema.parse(posted)).toEqual(posted);
  }
});
