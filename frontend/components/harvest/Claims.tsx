'use client';

import { money } from '@/components/positions/describe';
import { FieldError } from '@/components/ui/FieldError';
import { Spinner } from '@/components/ui/Spinner';
import { useHarvest } from '@/hooks/useHarvest';
import type { AggregatedReward } from '@/hooks/useRewards';
import { formatToken } from '@/lib/utils/formatting';
import type { ChainId } from '@/types/shared';
import { place } from './place';

/** Everything one transaction claims: all that a protocol owes on a chain. */
interface Claim {
  protocol: string;
  chain: ChainId;
  usd: number;
  rewards: AggregatedReward[];
}

function claimsFrom(rewards: AggregatedReward[]): Claim[] {
  const claims = new Map<string, Claim>();
  for (const reward of rewards) {
    const { protocol, chain, amountUsd } = reward;
    const key = `${protocol} ${chain}`;
    const claim = claims.get(key) ?? { protocol, chain, usd: 0, rewards: [] };
    claim.usd += amountUsd;
    claim.rewards.push(reward);
    claims.set(key, claim);
  }
  return [...claims.values()].sort((a, b) => b.usd - a.usd);
}

interface ClaimsProps {
  rewards: AggregatedReward[];
  onClaimed: () => void;
}

export function Claims({ rewards, onClaimed }: ClaimsProps) {
  const claims = claimsFrom(rewards);
  return (
    <ul className="space-y-7">
      {claims.map((claim) => (
        <ClaimItem
          key={`${claim.protocol} ${claim.chain}`}
          claim={claim}
          only={claims.length === 1}
          onClaimed={onClaimed}
        />
      ))}
    </ul>
  );
}

interface ClaimItemProps {
  claim: Claim;
  /** The one claim there is gets the filled button, and the page's figure is already its value. */
  only: boolean;
  onClaimed: () => void;
}

function ClaimItem({ claim: { protocol, chain, usd, rewards }, only, onClaimed }: ClaimItemProps) {
  const { harvest, isSimulating, isSigning, error } = useHarvest();
  const isBusy = isSimulating || isSigning;
  const from = place(protocol, chain);

  const handleClick = async () => {
    try {
      await harvest(protocol, chain);
      onClaimed();
    } catch {
      // useHarvest keeps the message; it renders under the button.
    }
  };

  return (
    <li>
      <div
        className={
          only ? 'space-y-7' : 'flex flex-wrap items-center justify-between gap-x-6 gap-y-3'
        }
      >
        <div>
          <p className="text-xl font-semibold">{from}</p>
          <p className="text-[15px] text-lichen-soft">
            {rewards.map((r) => `${formatToken(Number(r.amount), 6)} ${r.token}`).join(', ')}
          </p>
        </div>
        <div className="flex items-center gap-5">
          {!only && <span className="text-xl font-semibold">{money(usd)}</span>}
          <button
            type="button"
            id={`harvest-btn-${protocol}-${chain}`}
            onClick={handleClick}
            disabled={usd < 0.01 || isBusy}
            className={`btn ${only ? 'btn-primary btn-lg' : 'btn-secondary min-w-[10rem]'}`}
          >
            {isBusy && <Spinner size="sm" />}
            {isSimulating ? 'Simulating' : isSigning ? 'Sign in wallet' : 'Claim rewards'}
            {!only && !isBusy && <span className="sr-only"> from {from}</span>}
          </button>
        </div>
      </div>
      {error && <FieldError>{error}</FieldError>}
    </li>
  );
}
