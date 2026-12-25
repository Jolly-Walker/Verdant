'use client';

import { isDemoMode } from '@/lib/demo/wallet';
import type { DepositDestination } from '@/lib/sequenceBuilder/types';
import type { ChainId } from '@/types/shared';
import { useLoaded } from './useLoaded';

type LoadDestinations = (query: string) => Promise<DepositDestination[]>;

const loadSampleDestinations: LoadDestinations = async (query) => {
  const { getDepositDestinations } = await import('@/lib/sequenceBuilder/destinations.mock');
  const params = new URLSearchParams(query);
  return getDepositDestinations(params.get('token') ?? '', params.get('chain') as ChainId);
};

const fetchDestinations: LoadDestinations = async (query) => {
  const res = await fetch(`/api/destinations?${query}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = await res.json();
  return body.destinations ?? [];
};

const loadDestinations = isDemoMode() ? loadSampleDestinations : fetchDestinations;

const NONE: DepositDestination[] = [];

export function useDestinations(token: string, chain: ChainId) {
  const query = token ? new URLSearchParams({ token, chain }).toString() : null;
  const { data, ...rest } = useLoaded(query, loadDestinations);
  return { destinations: data ?? NONE, ...rest };
}
