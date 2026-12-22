'use client';

import { useEffect, useMemo, useState } from 'react';
import { DEMO_POSITIONS } from '@/lib/demo/positions';
import { computePortfolioTotals } from '@/lib/utils/portfolio';

/**
 * Demo version of usePositions.
 * Returns fixture positions after a simulated 900ms fetch delay so loading
 * skeletons are visible before the data appears.
 */
export function useDemoPositions() {
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    // Simulate a fetch delay so loading skeletons are visible
    const t = setTimeout(() => setIsLoading(false), 900);
    return () => clearTimeout(t);
  }, []);

  return useMemo(() => {
    const positions = isLoading ? [] : DEMO_POSITIONS;
    return {
      positions,
      isLoading,
      error: null,
      refetch: () => {},
      totals: computePortfolioTotals(positions),
    };
  }, [isLoading]);
}
