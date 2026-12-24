/**
 * @vitest-environment jsdom
 */
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useDestinations } from '@/hooks/useDestinations';
import type { DepositDestination } from '@/lib/sequenceBuilder/types';
import { DepositCard } from '../DepositCard';

vi.mock('@/hooks/useDestinations', () => ({ useDestinations: vi.fn() }));

const vault = (vaultHistory: DepositDestination['vaultHistory']): DepositDestination => ({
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
  vaultHistory,
});

function show(destination: DepositDestination) {
  vi.mocked(useDestinations).mockReturnValue({
    destinations: [destination],
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  });
  const token = { token: 'USDC', chain: 'base', amount: 1, amountUsd: 1 } as const;
  return render(<DepositCard tokenIn={token} onSelect={vi.fn()} />);
}

it("says how a vault's share value and deposits moved, beside its rate", () => {
  show(vault({ shareValueChange30d: 0.004, depositsChange90d: -0.719 }));
  expect(screen.getByText('earns 5.00%')).toBeTruthy();
  expect(screen.getByText('Share value up 0.40% in 30 days')).toBeTruthy();
  expect(screen.getByText('Deposits down 72% in 90 days')).toBeTruthy();
});

it('says so plainly when nothing moved', () => {
  show(vault({ shareValueChange30d: 0, depositsChange90d: 0.002 }));
  expect(screen.getByText('Share value unchanged in 30 days')).toBeTruthy();
  expect(screen.getByText('Deposits unchanged in 90 days')).toBeTruthy();
});
