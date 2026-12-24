'use client';

import { useDemoHarvestHistory } from '@/hooks/useDemoHarvest';
import { useFetchedList } from '@/hooks/useFetchedList';
import type { HarvestRecord } from '@/lib/data/harvestHistory';
import { isDemoMode } from '@/lib/demo/wallet';

export interface UseHarvestHistoryReturn {
  history: HarvestRecord[];
  isLoading: boolean;
  error: string | null;
}

export const useHarvestHistory: (address: string) => UseHarvestHistoryReturn = isDemoMode()
  ? useDemoHarvestHistory
  : useRealHarvestHistory;

function useRealHarvestHistory(address: string): UseHarvestHistoryReturn {
  const { items, isLoading, error } = useFetchedList<HarvestRecord>({
    url: `/api/harvest/history?address=${address}`,
    field: 'records',
    failureMessage: 'Could not load harvest history. Please try again.',
  });
  return { history: items, isLoading, error };
}
