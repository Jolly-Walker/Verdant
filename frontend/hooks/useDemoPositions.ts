'use client';

import { useEffect, useMemo, useState } from 'react';
import { useDemoHarvestState } from '@/hooks/useDemoHarvest';
import { demoPositions } from '@/lib/demo/harvest';
import { computePortfolioTotals } from '@/lib/utils/portfolio';

/**
 * Demo version of usePositions.
 * Returns fixture positions, minus any claimed rewards, after a simulated 900ms fetch delay so loading
 * skeletons are visible before the data appears.
 */
export function useDemoPositions() {
  const [isLoading, setIsLoading] = useState(true);
  const harvest = useDemoHarvestState();

  useEffect(() => {
    // Simulate a fetch delay so loading skeletons are visible
    const t = setTimeout(() => setIsLoading(false), 900);
    return () => clearTimeout(t);
  }, []);

  return useMemo(() => {
    const positions = isLoading ? [] : demoPositions(harvest);
    return {
      positions,
      isLoading,
      error: null,
      refetch: () => {},
      totals: computePortfolioTotals(positions),
    };
  }, [isLoading, harvest]);
}
