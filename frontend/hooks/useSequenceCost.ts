'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useDemoSequenceCost } from '@/hooks/useDemoSequenceCost';
import { isDemoMode } from '@/lib/demo/wallet';
import type { CostPreviewResult, StepCost } from '@/types/quote';
import type { SequencePlan } from '@/types/sequencer';

export const STALE_WARN_MS = 30_000;
export const STALE_EXPIRE_MS = 60_000;
const STALENESS_CHECK_MS = 5_000;

export interface QuoteStaleness {
  stale: Set<string>;
  expired: Set<string>;
}

const ALL_FRESH: QuoteStaleness = { stale: new Set(), expired: new Set() };

/** Step ids by quote age. Every expired step is in `stale` too. */
export function computeQuoteStaleness(
  costSteps: ReadonlyArray<StepCost>,
  quoteFetchedAtMs: number,
  nowMs: number,
): QuoteStaleness {
  const stale = new Set<string>();
  const expired = new Set<string>();
  const age = nowMs - quoteFetchedAtMs;
  const isAgeUnknown = Number.isNaN(age);

  for (const { stepId, quoteExpiresAt } of costSteps) {
    if (!stepId || !quoteExpiresAt) continue;
    const isExpired = isAgeUnknown || age > STALE_EXPIRE_MS || nowMs >= Date.parse(quoteExpiresAt);
    if (isExpired) expired.add(stepId);
    if (isExpired || age > STALE_WARN_MS) stale.add(stepId);
  }

  return { stale, expired };
}

interface UseSequenceCostOptions {
  plan: SequencePlan | null;
  walletAddress?: string;
}

interface UseSequenceCostReturn {
  result: CostPreviewResult | null;
  isLoading: boolean;
  error: string | null;
  staleStepIds: Set<string>;
  expiredStepIds: Set<string>;
  refetch: () => void;
}

export const useSequenceCost: (options: UseSequenceCostOptions) => UseSequenceCostReturn =
  isDemoMode() ? useDemoSequenceCost : useRealSequenceCost;

function useRealSequenceCost({
  plan,
  walletAddress,
}: UseSequenceCostOptions): UseSequenceCostReturn {
  const [result, setResult] = useState<CostPreviewResult | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [staleness, setStaleness] = useState(ALL_FRESH);
  const latestFetchId = useRef(0);
  const planId = plan?.id;

  const refetch = useCallback(async () => {
    if (!planId || !walletAddress) return;

    const fetchId = ++latestFetchId.current;
    setIsLoading(true);
    setError(null);

    try {
      const res = await fetch('/api/sequencer/cost', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planId, walletAddress }),
      });

      if (fetchId !== latestFetchId.current) return;

      if (!res.ok) {
        const refusal: { error?: string } = await res.json().catch(() => ({}));
        setError(refusal.error || `Cost fetch failed: ${res.status}`);
        return;
      }

      const data = await res.json();
      const quoteFetchedAt = new Date(data.quoteFetchedAt);
      if (Number.isNaN(quoteFetchedAt.getTime())) {
        setError('Cost preview returned an invalid quote timestamp. Please retry.');
        return;
      }
      setResult({ ...data, quoteFetchedAt });
      setStaleness(ALL_FRESH);
    } catch (err) {
      if (fetchId !== latestFetchId.current) return;
      console.error('useSequenceCost fetch error:', err);
      setError('Could not load cost preview. Please retry.');
    } finally {
      if (fetchId === latestFetchId.current) setIsLoading(false);
    }
  }, [planId, walletAddress]);

  useEffect(() => {
    refetch();
  }, [refetch]);

  useEffect(() => {
    if (!result) return;
    const checkStaleness = () =>
      setStaleness(
        computeQuoteStaleness(result.steps, result.quoteFetchedAt.getTime(), Date.now()),
      );
    const interval = setInterval(checkStaleness, STALENESS_CHECK_MS);
    return () => clearInterval(interval);
  }, [result]);

  return {
    result,
    isLoading,
    error,
    staleStepIds: staleness.stale,
    expiredStepIds: staleness.expired,
    refetch,
  };
}
