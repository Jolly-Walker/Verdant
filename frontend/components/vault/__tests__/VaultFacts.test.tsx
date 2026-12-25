/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { LISTED_VAULTS } from '@/constants/vaults';
import { useVaultFacts } from '@/hooks/useVaultFacts';
import type { VaultFacts as Facts } from '@/types/vaultFacts';
import { VaultFacts } from '../VaultFacts';

vi.mock('@/hooks/useVaultFacts', () => ({ useVaultFacts: vi.fn() }));
afterEach(cleanup);

const FACTS: Facts = {
  source: 'Morpho',
  token: 'USDC',
  deposits: 3_517_952,
  history: {
    days: 358,
    shareValueChange: -0.2635,
    shareValueChange30d: 0.0031,
    worstFall: 0.29406,
    depositsChange90d: -0.452,
  },
  withdrawals: { kind: 'available', amount: 2_439_980 },
  lentAgainst: [
    { collateral: 'weETH', share: 0.6 },
    { collateral: 'AUTO', share: 0.2 },
    { collateral: null, share: 0.1 },
  ],
  runBy: 'Gauntlet',
  fee: 0.05,
  openedAt: 1_714_500_000,
};

function show(facts: Facts | null, address = '0xF1', error: string | null = null) {
  const refetch = vi.fn();
  vi.mocked(useVaultFacts).mockReturnValue({ facts, isLoading: false, error, refetch });
  render(<VaultFacts chain="ethereum" address={address} poolId="pool-1" />);
  return screen.getByRole('region').textContent;
}
const linkTo = (name: string) => screen.getByRole('link', { name }).getAttribute('href');

it('tells a loss as plainly as a gain', () => {
  const text = show(FACTS);
  for (const line of [
    'Share value down 26.35% in the past year, up 0.31% in the past 30 days.',
    'At worst, a share lost 29.41% of its value in that time.',
    'Holds 3.52M USDC, down 45% in 90 days.',
    '2.44M USDC of that can be withdrawn right now.',
    'Lent out against weETH 60%, AUTO 20%, other 10%. 10% is not lent out.',
    'Run by Gauntlet, which keeps 5% of the interest.',
    'Open since April 2024.',
  ]) {
    expect(text).toContain(line);
  }
});

it('never vouches for a vault, however good its record', () => {
  const steady = { ...FACTS.history!, shareValueChange: 0.05, worstFall: 0 };
  const text = show({ ...FACTS, history: steady });
  expect(text).toContain('No fall in share value seen in that time.');
  expect(text).toContain('Being listed here is not a recommendation.');
  expect(text).not.toMatch(/\b(safe|checked|verified|approved|trusted|healthy)\b/i);
});

it('links to where a person can read more, even when the facts do not load', () => {
  expect(show(null, '0xF1', 'HTTP 502')).toContain('did not load');
  expect(linkTo('Its page on Morpho')).toBe('https://app.morpho.org/ethereum/vault/0xF1');
  expect(linkTo('Rate history')).toBe('https://defillama.com/yields/pool/pool-1');
  expect(linkTo('Its contract')).toBe('https://etherscan.io/address/0xF1');
});

it('does not send people to Morpho for a vault that is not there', () => {
  show({ ...FACTS, withdrawals: { kind: 'trial', worked: false } }, LISTED_VAULTS[0].address);
  expect(screen.queryByRole('link', { name: 'Its page on Morpho' })).toBeNull();
  expect(screen.getByText(/No simulated withdrawal/)).toBeTruthy();
});
