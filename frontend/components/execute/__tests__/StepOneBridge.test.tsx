/**
 * @vitest-environment jsdom
 */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useBridges } from '@/hooks/useBridges';
import { StepOneBridge } from '../StepOneBridge';

vi.mock('@/hooks/useBridges', () => ({ useBridges: vi.fn() }));
vi.mock('@/hooks/useWallet', () => ({ useWallet: () => ({ evmAddress: '0x1' }) }));
afterEach(cleanup);

it('says what another bridge adds to the plan, and nothing for the planned one', async () => {
  const quote = (bridgeId: string, feeUsd: number) => ({
    bridgeId,
    feeUsd,
    estimatedTimeSeconds: 30,
  });
  const bridges = {
    getQuotes: async () => [quote('across', 0.9), quote('chainlink', 1.5)],
    buildTransaction: async () => ({}),
  };
  vi.mocked(useBridges).mockReturnValue(bridges as unknown as ReturnType<typeof useBridges>);
  render(
    <StepOneBridge
      fromChain="arbitrum"
      toChain="base"
      token="USDC"
      amount="180000000000"
      plannedBridgeId="across"
      onComplete={() => {}}
    />,
  );

  const ccip = await screen.findByRole('button', { name: /CCIP/ });
  expect(screen.queryByText(/This route costs/)).toBeNull();
  fireEvent.click(ccip);
  expect(screen.getByText(/This route costs/).textContent).toContain('$0.60 more than');
  fireEvent.click(screen.getByRole('button', { name: /Across/ }));
  expect(screen.queryByText(/This route costs/)).toBeNull();
});
