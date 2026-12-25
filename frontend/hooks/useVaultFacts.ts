'use client';

import { isDemoMode } from '@/lib/demo/wallet';
import type { ChainId } from '@/types/shared';
import type { VaultFacts } from '@/types/vaultFacts';
import { useLoaded } from './useLoaded';

type LoadFacts = (query: string) => Promise<VaultFacts>;

const loadSampleFacts: LoadFacts = async (query) => {
  const { getSampleVaultFacts } = await import('@/lib/sequenceBuilder/destinations.mock');
  return getSampleVaultFacts(new URLSearchParams(query).get('address') ?? '');
};

const fetchFacts: LoadFacts = async (query) => {
  const res = await fetch(`/api/vaults?${query}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()).facts;
};

const loadFacts = isDemoMode() ? loadSampleFacts : fetchFacts;

export function useVaultFacts(chain: ChainId, address: string) {
  const { data: facts, ...rest } = useLoaded(
    new URLSearchParams({ chain, address }).toString(),
    loadFacts,
  );
  return { facts, ...rest };
}
