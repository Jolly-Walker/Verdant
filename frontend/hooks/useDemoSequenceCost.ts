'use client';

import { useEffect, useMemo, useState } from 'react';
import { demoPlanCost } from '@/lib/demo/cost';
import type { SequencePlan } from '@/types/sequencer';

const LOAD_MS = 700;

export function useDemoSequenceCost({ plan }: { plan: SequencePlan | null }) {
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const t = setTimeout(() => setIsLoading(false), LOAD_MS);
    return () => clearTimeout(t);
  }, []);

  const result = useMemo(() => (plan ? demoPlanCost(plan) : null), [plan]);

  return {
    result: isLoading ? null : result,
    isLoading,
    error: null,
    staleStepIds: new Set<string>(),
    expiredStepIds: new Set<string>(),
    refetch: () => {},
  };
}
