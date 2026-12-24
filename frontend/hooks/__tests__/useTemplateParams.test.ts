/**
 * @vitest-environment jsdom
 */

import { renderHook } from '@testing-library/react';
import { decodeAbiParameters, parseAbiParameters } from 'viem';
import { expect, it, vi } from 'vitest';
import { PROTOCOL_REGISTRY } from '@/lib/plugins/protocols';
import { buildBridgeAndDepositPlan } from '@/lib/sequencer/templates/bridgeAndDeposit';
import type { BridgeAndDepositParams } from '@/types/sequencer';
import type { TxBuildParams } from '@/types/shared';
import { useTemplateParams } from '../useTemplateParams';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/server/rpc', () => ({ getPublicClient: vi.fn(), getRpcUrl: () => '' }));
vi.mock('@/hooks/usePositions', () => ({
  usePositions: () => ({ positions: [], isLoading: false }),
}));

it('carries the 100 USDC of the form to a deposit of 100 USDC', async () => {
  const { result } = renderHook(() => useTemplateParams());
  const params = result.current.buildParams('bridgeAndDeposit') as BridgeAndDepositParams;
  expect(params.amount).toBe('100000000');

  const plan = buildBridgeAndDepositPlan({
    ...params,
    amountUsd: 100,
    toProtocol: 'aave',
    toChain: 'base',
    walletAddress: '0x1234567890123456789012345678901234567890',
    slippagePercent: 0.5,
  });
  expect(plan.steps[0].buildParams.amount).toBe('100000000');
  const [, supply] = await PROTOCOL_REGISTRY.aave.builder.buildTx(
    plan.steps[1].buildParams as TxBuildParams,
  );
  const [, amount] = decodeAbiParameters(
    parseAbiParameters('address asset, uint256 amount'),
    `0x${supply.data.slice(10)}`,
  );
  expect(amount).toBe(100_000_000n);
});
