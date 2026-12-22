'use client';

import { useEffect, useState } from 'react';
import { useDemoHarvestHistory } from '@/hooks/useDemoHarvest';
import type { HarvestRecord } from '@/lib/data/harvestHistory';

// process.env.NEXT_PUBLIC_DEMO_MODE is a build-time constant — it never
// changes between renders, so branching on it is safe and the eslint
// rules-of-hooks suppression below is intentional and documented.
const IS_DEMO = process.env.NEXT_PUBLIC_DEMO_MODE === 'true';

export interface UseHarvestHistoryReturn {
  history: HarvestRecord[];
  isLoading: boolean;
  error: string | null;
}

export function useHarvestHistory(address: string): UseHarvestHistoryReturn {
  if (IS_DEMO) {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    return useDemoHarvestHistory();
  }
  // eslint-disable-next-line react-hooks/rules-of-hooks
  return useRealHarvestHistory(address);
}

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
