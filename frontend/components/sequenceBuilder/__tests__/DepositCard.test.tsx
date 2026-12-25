/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useDestinations } from '@/hooks/useDestinations';
import type { DepositDestination } from '@/lib/sequenceBuilder/types';
import { DepositCard } from '../DepositCard';

vi.mock('@/hooks/useDestinations', () => ({ useDestinations: vi.fn() }));

vi.mock('@/components/vault/VaultFacts', () => ({
  VaultFacts: ({ address }: { address: string }) => <p>Facts about {address}</p>,
}));
afterEach(cleanup);

const vault: DepositDestination = {
  id: 'pool',
  protocol: 'erc4626',
  chain: 'base',
  token: 'USDC',
  apy: 0.05,
  apyMean30d: 0.048,
  apyBase: 0.05,
  apyReward: null,
  displayName: 'Fluid USDC',
  outputTokenSymbol: 'Fluid USDC',
  apyType: 'variable',
  tvlUsd: 6_000_000,
  rewardTokens: [],
  lockPeriodDays: null,
  lockDescription: null,
  vaultAddress: '0xF1',
};

function show(selectedDestination?: DepositDestination) {
  vi.mocked(useDestinations).mockReturnValue({
    destinations: [vault],
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  });
  const token = { token: 'USDC', chain: 'base', amount: 1, amountUsd: 1 } as const;
  return render(
    <DepositCard tokenIn={token} selectedDestination={selectedDestination} onSelect={vi.fn()} />,
  );
}

it('opens the facts about a vault once it is chosen', () => {
  show();
  expect(screen.getByText('earns 5.00%')).toBeTruthy();
  expect(screen.queryByText('Facts about 0xF1')).toBeNull();
  cleanup();
  show(vault);
  expect(screen.getByText('Facts about 0xF1')).toBeTruthy();
});

it('keeps the links in those facts out of the button that chooses the vault', () => {
  show(vault);
  expect(screen.getByText('Facts about 0xF1').closest('button')).toBeNull();
});
