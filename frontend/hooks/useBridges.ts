'use client';

import { useCallback } from 'react';
import { useDemoBridges } from '@/hooks/useDemoBridges';
import { fetchWithTimeout } from '@/lib/utils/fetch';
import type {
  BridgeId,
  BridgeQuote,
  BridgeQuoteParams,
  BridgeStatus,
  ChainId,
} from '@/types/shared';

// process.env.NEXT_PUBLIC_DEMO_MODE is a build-time constant — it never
// changes between renders, so branching on it is safe and the eslint
// rules-of-hooks suppression below is intentional and documented.
const IS_DEMO = process.env.NEXT_PUBLIC_DEMO_MODE === 'true';

export interface BridgeQuotesRequest extends BridgeQuoteParams {
  /** The bridge the plan step names. Demo quotes lead with it; live re-quotes every bridge. */
  plannedBridgeId?: string;
  /** The fee already recorded on the plan step. Demo only, for the same reason. */
  plannedFeeUsd?: number;
}

export interface UseBridgesReturn {
  getQuotes: (params: BridgeQuotesRequest) => Promise<BridgeQuote[]>;
  pollStatus: (params: {
    txHash: string;
    fromChain: ChainId;
    bridgeId: BridgeId;
    depositAddress?: string;
    orderId?: string;
  }) => Promise<BridgeStatus>;
}

export function useBridges(): UseBridgesReturn {
  if (IS_DEMO) {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    return useDemoBridges();
  }
  // eslint-disable-next-line react-hooks/rules-of-hooks
  return useRealBridges();
}

function useRealBridges(): UseBridgesReturn {
  const getQuotes = useCallback(async (params: BridgeQuotesRequest): Promise<BridgeQuote[]> => {
    try {
      const searchParams = new URLSearchParams({
        fromChain: params.fromChain,
        toChain: params.toChain,
        token: params.token,
        amount: params.amount,
        recipientAddress: params.recipientAddress,
        slippagePercent: params.slippagePercent.toString(),
      });

      const res = await fetchWithTimeout(`/api/bridges/quote?${searchParams.toString()}`, {
        timeout: 12000,
      });
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || 'Failed to fetch bridge quotes');
      }

      const data = await res.json();
      return data.quotes || [];
    } catch (err) {
      console.error('[useBridges] getQuotes failed:', err);
      return [];
    }
  }, []);

  const pollStatus = useCallback(
    async (params: {
      txHash: string;
      fromChain: ChainId;
      bridgeId: BridgeId;
      /** Required for NEAR Intents, which tracks delivery by deposit address. */
      depositAddress?: string;
      /** The same for Across. */
      orderId?: string;
    }): Promise<BridgeStatus> => {
      try {
        const searchParams = new URLSearchParams({
          txHash: params.txHash,
          fromChain: params.fromChain,
          bridgeId: params.bridgeId,
        });
        if (params.depositAddress) searchParams.set('depositAddress', params.depositAddress);
        if (params.orderId) searchParams.set('orderId', params.orderId);

        const res = await fetchWithTimeout(`/api/bridges/status?${searchParams.toString()}`, {
          timeout: 12000,
        });
        if (!res.ok) {
          return { status: 'pending' };
        }

        return await res.json();
      } catch (err) {
        console.error('[useBridges] pollStatus failed:', err);
        return { status: 'pending' };
      }
    },
    [],
  );

  return { getQuotes, pollStatus };
}
