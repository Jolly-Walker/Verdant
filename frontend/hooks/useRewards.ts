'use client';

import { useCallback, useState } from 'react';
import { useDemoRewardsSource } from '@/hooks/useDemoHarvest';
import { useWallet } from '@/hooks/useWallet';
import { isDemoMode } from '@/lib/demo/wallet';
import { fetchWithTimeout } from '@/lib/utils/fetch';
import type { ChainId, Reward } from '@/types/shared';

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

const useRewardsSource: () => RewardsSource = isDemoMode()
  ? useDemoRewardsSource
  : useFetchedRewards;

export function useRewards(): UseRewardsReturn {
  const source = useRewardsSource();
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
