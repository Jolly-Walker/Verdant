'use client';

import { useEffect, useState } from 'react';
import { useDemoHarvestHistory } from '@/hooks/useDemoHarvest';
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
  const [history, setHistory] = useState<HarvestRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!address) return;
    setIsLoading(true);
    setError(null);
    fetch(`/api/harvest/history?address=${address}`)
      .then((r) => {
        if (!r.ok) throw new Error(`Harvest history API error: ${r.status}`);
        return r.json();
      })
      .then((d) => setHistory(d.records ?? []))
      .catch((err) => {
        console.error(err);
        setError('Could not load harvest history. Please try again.');
      })
      .finally(() => setIsLoading(false));
  }, [address]);

  return { history, isLoading, error };
}
