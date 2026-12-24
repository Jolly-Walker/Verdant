'use client';

import { useEffect, useState } from 'react';
import { isDemoMode } from '@/lib/demo/wallet';
import type { DepositDestination } from '@/lib/sequenceBuilder/types';
import type { ChainId } from '@/types/shared';

interface UseDestinationsResult {
  destinations: DepositDestination[];
  isLoading: boolean;
  error: string | null;
  refetch: () => void;
}

type LoadDestinations = (token: string, chain: ChainId) => Promise<DepositDestination[]>;

const loadSampleDestinations: LoadDestinations = async (token, chain) => {
  const { getDepositDestinations } = await import('@/lib/sequenceBuilder/destinations.mock');
  return getDepositDestinations(token, chain);
};

const fetchDestinations: LoadDestinations = async (token, chain) => {
  const res = await fetch(`/api/destinations?${new URLSearchParams({ token, chain })}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = await res.json();
  return body.destinations ?? [];
};

const loadDestinations = isDemoMode() ? loadSampleDestinations : fetchDestinations;

const NONE: DepositDestination[] = [];

interface Answer {
  request: string;
  destinations: DepositDestination[];
  error: string | null;
}

export function useDestinations(token: string, chain: ChainId): UseDestinationsResult {
  const [attempt, setAttempt] = useState(0);
  const [latest, setLatest] = useState<Answer | null>(null);
  const request = `${token} ${chain} ${attempt}`;
  const answer = latest?.request === request ? latest : null;

  useEffect(() => {
    if (!token) return;
    let isCancelled = false;
    const settle = (destinations: DepositDestination[], error: string | null) => {
      if (!isCancelled) setLatest({ request, destinations, error });
    };
    loadDestinations(token, chain).then(
      (destinations) => settle(destinations, null),
      (err: Error) => settle(NONE, err.message),
    );
    return () => {
      isCancelled = true;
    };
  }, [token, chain, request]);

  return {
    destinations: answer?.destinations ?? NONE,
    isLoading: answer === null,
    error: answer?.error ?? null,
    refetch: () => setAttempt((n) => n + 1),
  };
}
