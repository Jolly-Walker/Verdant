'use client';

import { FieldError } from '@/components/ui/FieldError';
import { VaultFacts } from '@/components/vault/VaultFacts';
import { useDestinations } from '@/hooks/useDestinations';
import type { DepositDestination, TokenState } from '@/lib/sequenceBuilder/types';
import { getChainDisplayName } from '@/lib/utils/chains';
import { formatCompactUsd, formatPercent } from '@/lib/utils/formatting';
import { Option, Options } from './Option';

interface DepositCardProps {
  tokenIn: TokenState;
  selectedDestination?: DepositDestination;
  onSelect: (dest: DepositDestination) => void;
}

function terms(dest: DepositDestination) {
  const isLocked = dest.lockPeriodDays != null || dest.lockDescription;
  const rewards = dest.rewardTokens.length;
  if (!isLocked && rewards === 0) return null;
  return (
    <>
      {isLocked && (
        <span className="block font-semibold text-primrose">
          {dest.lockPeriodDays != null
            ? `Locked for ${dest.lockPeriodDays} days`
            : dest.lockDescription}
        </span>
      )}
      {rewards > 0 && (
        <span className="block text-lichen-soft">
          Also pays {rewards === 1 ? 'a reward token' : `${rewards} reward tokens`}
        </span>
      )}
    </>
  );
}

export function DepositCard({ tokenIn, selectedDestination, onSelect }: DepositCardProps) {
  const { destinations, isLoading, error, refetch } = useDestinations(tokenIn.token, tokenIn.chain);

  if (isLoading) return <p className="text-lichen-soft">Loading places to deposit.</p>;

  if (error) {
    return (
      <div>
        <FieldError>The places to deposit did not load.</FieldError>
        <button type="button" onClick={() => refetch()} className="btn btn-secondary mt-3">
          Retry
        </button>
      </div>
    );
  }

  if (destinations.length === 0) {
    return (
      <p className="text-lichen-soft">
        Nowhere here takes {tokenIn.token} on {getChainDisplayName(tokenIn.chain)}.
        {tokenIn.token === 'ETH' && ' Lending markets take WETH, so add a swap to WETH first.'}
      </p>
    );
  }

  return (
    <Options>
      {destinations.map((dest) => (
        <Option
          key={dest.id}
          chosen={dest.id === selectedDestination?.id}
          onChoose={() => onSelect(dest)}
          name={dest.displayName}
          detail={`Holds ${formatCompactUsd(dest.tvlUsd)}`}
          value={`earns ${formatPercent(dest.apy)}`}
          valueDetail={dest.apyMean30d != null && `${formatPercent(dest.apyMean30d)} over 30 days`}
          note={terms(dest)}
        >
          {dest.id === selectedDestination?.id && dest.vaultAddress && (
            <div className="px-3 pb-3 pt-2">
              <VaultFacts chain={dest.chain} address={dest.vaultAddress} poolId={dest.id} />
            </div>
          )}
        </Option>
      ))}
    </Options>
  );
}
