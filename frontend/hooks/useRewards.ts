'use client';

import { useDemoRewards } from '@/hooks/useDemoHarvest';
import { useFetchedList } from '@/hooks/useFetchedList';
import { isDemoMode } from '@/lib/demo/wallet';
import { fetchWithTimeout } from '@/lib/utils/fetch';
import type { ChainId, Reward } from '@/types/shared';

export interface AggregatedReward extends Reward {
  protocol: string;
  chain: ChainId;
}

export interface UseRewardsReturn {
  rewards: AggregatedReward[];
  isLoading: boolean;
  error: string | null;
  refetch: () => void;
}

export const useRewards: (address: string | undefined) => UseRewardsReturn = isDemoMode()
  ? useDemoRewards
  : useRealRewards;

const getRewards = (url: string) => fetchWithTimeout(url, { timeout: 12_000 });

function useRealRewards(address: string | undefined): UseRewardsReturn {
  const { items, isLoading, error, refetch } = useFetchedList<AggregatedReward>({
    url: address ? `/api/rewards?address=${address}` : null,
    field: 'rewards',
    failureMessage: 'Could not load rewards. Please try again.',
    request: getRewards,
  });
  return { rewards: items, isLoading, error, refetch };
}
