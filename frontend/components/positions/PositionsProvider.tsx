'use client';

import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_MIN_USD_THRESHOLD } from '@/constants/settings';
import { useDemoPositions } from '@/hooks/useDemoPositions';
import { PositionsContext, type PositionsState } from '@/hooks/usePositions';
import { useWallet } from '@/hooks/useWallet';
import { isDemoMode } from '@/lib/demo/wallet';
import { computePortfolioTotals } from '@/lib/utils/portfolio';
import type { Position } from '@/types/position';

interface PositionsResponse {
  positions: Position[] | null;
  unread?: string[];
}

const NONE: Position[] = [];

function useRealPositions(): PositionsState {
  const { evmAddress, solanaAddress, isConnected, isMounted } = useWallet();
  const owner =
    isMounted && isConnected && (evmAddress || solanaAddress)
      ? `${evmAddress ?? ''} ${solanaAddress ?? ''}`
      : null;
  const [loaded, setLoaded] = useState<{ owner: string | null; positions: Position[] }>({
    owner: null,
    positions: NONE,
  });
  const [isFetching, setIsFetching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const latestRequest = useRef(0);

  const isLoadedForOwner = loaded.owner === owner;
  const positions = isLoadedForOwner ? loaded.positions : NONE;
  const isLoading = isFetching || (!isLoadedForOwner && owner !== null && error === null);

  const fetchData = useCallback(async () => {
    latestRequest.current += 1;
    const request = latestRequest.current;
    setError(null);
    if (owner === null) {
      setIsFetching(false);
      setLoaded({ owner: null, positions: NONE });
      return;
    }

    setIsFetching(true);

    try {
      const url = new URL('/api/positions', window.location.origin);
      if (evmAddress) url.searchParams.set('address', evmAddress);
      if (solanaAddress) url.searchParams.set('solana', solanaAddress);

      const res = await fetch(url.toString());
      if (!res.ok) throw new Error(`API error: ${res.status}`);
      const { positions: held, unread = [] }: PositionsResponse = await res.json();
      if (request !== latestRequest.current) return;
      setLoaded({
        owner,
        positions: (held ?? []).filter((p) => p.amountUsd >= DEFAULT_MIN_USD_THRESHOLD),
      });
      if (unread.length > 0) {
        setError(
          `Verdant could not read ${new Intl.ListFormat('en').format(unread)}. Anything you hold there is missing here.`,
        );
      }
    } catch (err) {
      if (request !== latestRequest.current) return;
      setError('Could not load positions. Using cached data.');
      console.error(err);
    } finally {
      if (request === latestRequest.current) setIsFetching(false);
    }
  }, [owner, evmAddress, solanaAddress]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  return useMemo(
    () => ({
      positions,
      isLoading,
      error,
      refetch: fetchData,
      totals: computePortfolioTotals(positions),
    }),
    [positions, isLoading, error, fetchData],
  );
}

const usePositionsSource = isDemoMode() ? useDemoPositions : useRealPositions;

export function PositionsProvider({ children }: { children: ReactNode }) {
  return (
    <PositionsContext.Provider value={usePositionsSource()}>{children}</PositionsContext.Provider>
  );
}
