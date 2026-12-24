'use client';

import { useEffect, useMemo, useState } from 'react';
import { useDemoHarvestState } from '@/hooks/useDemoHarvest';
import { demoPositions } from '@/lib/demo/harvest';
import { computePortfolioTotals } from '@/lib/utils/portfolio';

const LOAD_MS = 900;

export function useDemoPositions() {
  const [isLoading, setIsLoading] = useState(true);
  const harvest = useDemoHarvestState();

  useEffect(() => {
    const t = setTimeout(() => setIsLoading(false), LOAD_MS);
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
