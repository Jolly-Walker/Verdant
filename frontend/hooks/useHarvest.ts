'use client';

import { useCallback, useState } from 'react';
import { useSendTransaction } from 'wagmi';
import { useDemoHarvest } from '@/hooks/useDemoHarvest';
import { useWallet } from '@/hooks/useWallet';
import { fetchWithTimeout } from '@/lib/utils/fetch';
import type { ChainId, UnsignedTx } from '@/types/shared';

// process.env.NEXT_PUBLIC_DEMO_MODE is a build-time constant — it never
// changes between renders, so branching on it is safe and the eslint
// rules-of-hooks suppression below is intentional and documented.
const IS_DEMO = process.env.NEXT_PUBLIC_DEMO_MODE === 'true';

const CHAIN_ID_MAP: Partial<Record<ChainId, number>> = {
  ethereum: 1,
  arbitrum: 42161,
  base: 8453,
};

interface HarvestState {
  isSimulating: boolean;
  isSigning: boolean;
  error: string | null;
  lastTxHash: string | null;
}

export interface UseHarvestReturn extends HarvestState {
  /** Calls /api/rewards/claim to build UnsignedTx[], simulates, then signs. */
  harvest: (protocol: string, chain: ChainId) => Promise<void>;
}

export function useHarvest(): UseHarvestReturn {
  if (IS_DEMO) {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    return useDemoHarvest();
  }
  // eslint-disable-next-line react-hooks/rules-of-hooks
  return useRealHarvest();
}

function useRealHarvest(): UseHarvestReturn {
  const { evmAddress } = useWallet();

  // NOTE: This uses sendTransactionAsync directly outside of useSequencer.ts.
  // This is a known exception for the pre-M10 legacy harvest flow
  // that exists alongside the sequencer.
  // TODO: Consolidate by routing all harvest flows through the sequencer as a single-step plan.
  const { sendTransactionAsync } = useSendTransaction();

  const [state, setState] = useState<HarvestState>({
    isSimulating: false,
    isSigning: false,
    error: null,
    lastTxHash: null,
  });

  const harvest = useCallback(
    async (protocol: string, chain: ChainId) => {
      if (!evmAddress) {
        const message = 'Wallet not connected';
        setState((s) => ({ ...s, error: message }));
        throw new Error(message);
      }

      setState((s) => ({ ...s, isSimulating: true, error: null, lastTxHash: null }));

      let txs: UnsignedTx[] = [];
      try {
        // 1. Build claim transactions via the API route
        const buildRes = await fetchWithTimeout('/api/rewards/claim', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ protocol, chain, address: evmAddress }),
          timeout: 12000,
        });

        if (!buildRes.ok) {
          const err = await buildRes.json().catch(() => ({}));
          throw new Error(err.error ?? 'Failed to build claim transactions');
        }

        const data = await buildRes.json();
        txs = data.txs ?? [];

        if (txs.length === 0) {
          setState((s) => ({ ...s, isSimulating: false }));
          return;
        }

        // 2. Simulate each transaction (per-step simulation via /api/simulate)
        for (const tx of txs) {
          const simRes = await fetchWithTimeout('/api/simulate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chain,
              to: tx.to,
              from: evmAddress,
              data: tx.data,
              value: tx.value.toString(),
            }),
            timeout: 12000,
          });

          if (!simRes.ok) {
            throw new Error(`Simulation request failed: ${simRes.statusText || 'unknown error'}`);
          }

          const simData = await simRes.json();
          if (!simData.success) {
            throw new Error(`Simulation failed: ${simData.revertReason ?? 'unknown error'}`);
          }
        }
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Simulation failed';
        setState((s) => ({ ...s, error: message }));
        throw err;
      } finally {
        setState((s) => ({ ...s, isSimulating: false }));
      }

      // 3. Sign and broadcast each transaction
      setState((s) => ({ ...s, isSigning: true }));
      const numericChainId = CHAIN_ID_MAP[chain];

      try {
        let lastTxHash = '';
        for (const tx of txs) {
          const txHash = await sendTransactionAsync({
            to: tx.to as `0x${string}`,
            data: tx.data as `0x${string}`,
            value: BigInt(tx.value),
            chainId: numericChainId,
          });
          lastTxHash = txHash;
        }

        setState((s) => ({ ...s, isSigning: false, lastTxHash }));
      } catch (err: unknown) {
        const isUserRejection =
          (err instanceof Error && err.message.toLowerCase().includes('user rejected')) ||
          (typeof err === 'object' &&
            err !== null &&
            'code' in err &&
            (err as { code: number }).code === 4001);

        setState((s) => ({
          ...s,
          isSigning: false,
          error: isUserRejection ? 'Transaction cancelled' : 'Signing failed. Please try again.',
        }));
        throw err;
      }
    },
    [evmAddress, sendTransactionAsync],
  );

  return {
    harvest,
    isSimulating: state.isSimulating,
    isSigning: state.isSigning,
    error: state.error,
    lastTxHash: state.lastTxHash,
  };
}
