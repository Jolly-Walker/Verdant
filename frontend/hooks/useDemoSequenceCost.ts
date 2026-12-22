'use client';

import { useEffect, useMemo, useState } from 'react';
import { demoPlanCost } from '@/lib/demo/cost';
import type { SequencePlan } from '@/types/sequencer';

/**
 * Demo version of useSequenceCost.
 * Itemizes the plan's own steps after a 700ms simulated load; no API calls.
 */
export function useDemoSequenceCost({ plan }: { plan: SequencePlan | null }) {
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const t = setTimeout(() => setIsLoading(false), 700);
    return () => clearTimeout(t);
  }, []);

  const result = useMemo(() => (plan ? demoPlanCost(plan) : null), [plan]);

  return {
    result: isLoading ? null : result,
    isLoading,
    error: null,
    staleStepIds: new Set<string>(),
    expiredStepIds: new Set<string>(),
    hasExpiredQuotes: false,
    refetch: () => {},
  };
}
