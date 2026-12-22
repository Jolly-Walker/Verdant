'use client';

import { useCallback, useState } from 'react';
import { useDemoRewardsSource } from '@/hooks/useDemoHarvest';
import { useWallet } from '@/hooks/useWallet';
import { fetchWithTimeout } from '@/lib/utils/fetch';
import type { ChainId, Reward } from '@/types/shared';

// process.env.NEXT_PUBLIC_DEMO_MODE is a build-time constant — it never
// changes between renders, so branching on it is safe and the eslint
// rules-of-hooks suppression below is intentional and documented.
const IS_DEMO = process.env.NEXT_PUBLIC_DEMO_MODE === 'true';

export interface AggregatedReward extends Reward {
  protocol: string;
  chain: ChainId;
}

interface UseRewardsReturn {
  rewards: AggregatedReward[];
  totalRewardsUsd: number;
  isLoading: boolean;
  error: string | null;
  refetch: () => void;
  /** Rewards grouped by protocol */
  byProtocol: Record<string, AggregatedReward[]>;
}

type RewardsSource = Pick<UseRewardsReturn, 'rewards' | 'isLoading' | 'error' | 'refetch'>;

export function useRewards(): UseRewardsReturn {
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const source: RewardsSource = IS_DEMO ? useDemoRewardsSource() : useFetchedRewards();
  const { rewards } = source;

  const totalRewardsUsd = rewards.reduce((sum, r) => sum + r.amountUsd, 0);

  const byProtocol = rewards.reduce<Record<string, AggregatedReward[]>>((acc, r) => {
    if (!acc[r.protocol]) acc[r.protocol] = [];
    acc[r.protocol].push(r);
    return acc;
  }, {});

  return { ...source, totalRewardsUsd, byProtocol };
}

function useFetchedRewards(): RewardsSource {
  const { evmAddress, isConnected, isMounted } = useWallet();
  const [rewards, setRewards] = useState<AggregatedReward[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    if (!isMounted || !evmAddress || !isConnected) {
      setRewards([]);
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const url = new URL('/api/rewards', window.location.origin);
      url.searchParams.set('address', evmAddress);

      const res = await fetchWithTimeout(url.toString(), { timeout: 12000 });
      if (!res.ok) throw new Error(`Rewards API error: ${res.status}`);
      const data = await res.json();
      setRewards(data.rewards ?? []);
    } catch (err) {
      setError('Could not load rewards. Please try again.');
      console.error(err);
    } finally {
      setIsLoading(false);
    }
  }, [evmAddress, isConnected, isMounted]);

  return { rewards, isLoading, error, refetch: fetchData };
}
