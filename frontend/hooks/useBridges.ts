'use client';

import { useCallback } from 'react';
import { useSendTransaction } from 'wagmi';
import { useDemoBridges } from '@/hooks/useDemoBridges';
import { fetchWithTimeout } from '@/lib/utils/fetch';
import type { SerializedUnsignedTx } from '@/types/sequencer';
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
  buildTransaction: (
    bridgeId: BridgeId,
    quote: BridgeQuote,
    walletAddress: string,
  ) => Promise<SerializedUnsignedTx>;
  /** Asks the wallet to sign and broadcast the bridge transaction; resolves to its hash. */
  sendTransaction: (tx: SerializedUnsignedTx) => Promise<string>;
  pollStatus: (params: {
    txHash: string;
    fromChain: ChainId;
    bridgeId: BridgeId;
    depositAddress?: string;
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
  // NOTE: This uses sendTransactionAsync directly outside of useSequencer.ts.
  // This is a known exception for the pre-M5 legacy single-step bridge-only flow
  // that exists alongside the sequencer.
  // TODO: Consolidate by routing all bridge-only flows through the sequencer as a single-step plan.
  const { sendTransactionAsync } = useSendTransaction();

  const sendTransaction = useCallback(
    (tx: SerializedUnsignedTx): Promise<string> =>
      sendTransactionAsync({
        to: tx.to as `0x${string}`,
        data: tx.data as `0x${string}`,
        value: BigInt(tx.value),
        chainId: Number(tx.chainId),
      }),
    [sendTransactionAsync],
  );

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

  const buildTransaction = useCallback(
    async (
      bridgeId: BridgeId,
      quote: BridgeQuote,
      walletAddress: string,
    ): Promise<SerializedUnsignedTx> => {
      const res = await fetchWithTimeout('/api/bridges/build', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bridgeId, quote, walletAddress }),
        timeout: 12000,
      });

      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || 'Failed to build bridge transaction');
      }

      const data = await res.json();
      return data.unsignedTx;
    },
    [],
  );

  const pollStatus = useCallback(
    async (params: {
      txHash: string;
      fromChain: ChainId;
      bridgeId: BridgeId;
      /** Required for NEAR Intents, which tracks delivery by deposit address. */
      depositAddress?: string;
    }): Promise<BridgeStatus> => {
      try {
        const searchParams = new URLSearchParams({
          txHash: params.txHash,
          fromChain: params.fromChain,
          bridgeId: params.bridgeId,
        });
        if (params.depositAddress) searchParams.set('depositAddress', params.depositAddress);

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

  return { getQuotes, buildTransaction, sendTransaction, pollStatus };
}
