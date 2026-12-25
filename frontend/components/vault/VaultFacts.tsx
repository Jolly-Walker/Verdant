'use client';

import { findListedVault } from '@/constants/vaults';
import { useVaultFacts } from '@/hooks/useVaultFacts';
import { isDemoMode } from '@/lib/demo/wallet';
import { getExplorerAddressUrl } from '@/lib/utils/chains';
import { formatCompactToken } from '@/lib/utils/formatting';
import type { ChainId } from '@/types/shared';
import type { VaultFacts as Facts, VaultHistory } from '@/types/vaultFacts';

const SMALLEST_SHARE_NAMED = 0.01;

interface VaultFactsProps {
  chain: ChainId;
  address: string;
  /** DefiLlama's id for its pool. */
  poolId?: string;
}

export function VaultFacts({ chain, address, poolId }: VaultFactsProps) {
  const { facts, isLoading, error, refetch } = useVaultFacts(chain, address);
  return (
    <section aria-label="About this vault" className="space-y-2 text-[15px]">
      {isLoading && <p className="text-lichen-soft">Loading this vault’s history.</p>}
      {error && (
        <p>
          This vault’s history did not load.{' '}
          <button type="button" onClick={refetch} className="link">
            Retry
          </button>
        </p>
      )}
      {facts && (
        <>
          <ul className="space-y-1.5">
            {describe(facts).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <p className="text-sm text-lichen-soft">
            Figures from {facts.source}. Being listed here is not a recommendation.
          </p>
        </>
      )}
      {!isDemoMode() && (
        <p className="flex flex-wrap gap-x-4">
          {linksFor(chain, address, poolId).map(({ name, href }) => (
            <a key={name} href={href} target="_blank" rel="noopener noreferrer" className="link">
              {name}
            </a>
          ))}
        </p>
      )}
    </section>
  );
}

function linksFor(chain: ChainId, address: string, poolId?: string) {
  return [
    !findListedVault(chain, address) && {
      name: 'Its page on Morpho',
      href: `https://app.morpho.org/${chain}/vault/${address}`,
    },
    poolId && { name: 'Rate history', href: `https://defillama.com/yields/pool/${poolId}` },
    { name: 'Its contract', href: getExplorerAddressUrl(chain, address) },
  ].filter((link) => !!link);
}

function describe(facts: Facts): string[] {
  const { token, deposits, history, withdrawals, lentAgainst, runBy, fee, openedAt } = facts;
  const depositsChange = history?.depositsChange90d ?? null;
  return [
    ...(history ? describeHistory(history) : ['It has no history yet.']),
    `Holds ${formatCompactToken(deposits, token)}${
      depositsChange === null ? '' : `, ${change(depositsChange, 0)} in 90 days`
    }.`,
    withdrawals.kind === 'available'
      ? `${formatCompactToken(withdrawals.amount, token)} of that can be withdrawn right now.`
      : withdrawals.worked
        ? 'A simulated withdrawal by a current depositor was paid in full just now.'
        : 'No simulated withdrawal by a large depositor was paid in full just now.',
    ...(lentAgainst?.length ? [describeLoans(lentAgainst)] : []),
    ...(runBy ? [`Run by ${runBy}${fee === undefined ? '' : `, ${describeFee(fee)}`}.`] : []),
    ...(openedAt ? [`Open since ${monthOf(openedAt)}.`] : []),
  ];
}

function describeHistory(history: VaultHistory): string[] {
  const { days, shareValueChange, shareValueChange30d, worstFall } = history;
  const period = days >= 350 ? 'the past year' : `${days} days`;
  const recent =
    shareValueChange30d === null ? '' : `, ${change(shareValueChange30d, 2)} in the past 30 days`;
  return [
    `Share value ${change(shareValueChange, 2)} in ${period}${recent}.`,
    worstFall >= 0.0001
      ? `At worst, a share lost ${(worstFall * 100).toFixed(2)}% of its value in that time.`
      : 'No fall in share value seen in that time.',
  ];
}

function describeLoans(lentAgainst: NonNullable<Facts['lentAgainst']>): string {
  const percent = (share: number) => `${Math.round(share * 100)}%`;
  const largeEnough = lentAgainst.filter((l) => l.share >= SMALLEST_SHARE_NAMED);
  const loans = largeEnough.filter((l) => l.collateral !== null);
  const idle = largeEnough.find((l) => l.collateral === null);
  const other = 1 - largeEnough.reduce((sum, l) => sum + l.share, 0);
  const parts = loans.map((l) => `${l.collateral} ${percent(l.share)}`);
  if (other >= SMALLEST_SHARE_NAMED) parts.push(`other ${percent(other)}`);
  const idleText = idle && `${percent(idle.share)} is not lent out.`;
  if (loans.length === 0) return 'None of it is lent out.';
  return [`Lent out against ${parts.join(', ')}.`, idleText].filter(Boolean).join(' ');
}

function describeFee(fee: number): string {
  return fee === 0
    ? 'which takes no fee'
    : `which keeps ${+(fee * 100).toFixed(2)}% of the interest`;
}

function change(value: number, digits: number): string {
  const size = Math.abs(value * 100).toFixed(digits);
  if (Number(size) === 0) return 'unchanged';
  return `${value > 0 ? 'up' : 'down'} ${size}%`;
}

function monthOf(seconds: number): string {
  return new Date(seconds * 1000).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}
