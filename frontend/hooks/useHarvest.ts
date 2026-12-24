'use client';

import { useCallback, useState } from 'react';
import type { Hex } from 'viem';
import { useSendTransaction } from 'wagmi';
import { useDemoHarvest } from '@/hooks/useDemoHarvest';
import { useWallet } from '@/hooks/useWallet';
import { isDemoMode } from '@/lib/demo/wallet';
import { EVM_CHAIN_IDS } from '@/lib/sequencer/wallet';
import { fetchWithTimeout } from '@/lib/utils/fetch';
import type { SerializedUnsignedTx } from '@/types/sequencer';
import type { ChainId } from '@/types/shared';

const TIMEOUT_MS = 12_000;
const CHAIN_IDS: Partial<Record<ChainId, number>> = EVM_CHAIN_IDS;

interface HarvestState {
  isSimulating: boolean;
  isSigning: boolean;
  error: string | null;
  lastTxHash: string | null;
}

export interface UseHarvestReturn extends HarvestState {
  /** Resolves to whether it went through. If not, `error` says why. */
  harvest: (protocol: string, chain: ChainId) => Promise<boolean>;
}

export const useHarvest: () => UseHarvestReturn = isDemoMode() ? useDemoHarvest : useRealHarvest;

const post = (url: string, body: unknown) =>
  fetchWithTimeout(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    timeout: TIMEOUT_MS,
  });

async function buildClaims(
  protocol: string,
  chain: ChainId,
  address: string,
): Promise<SerializedUnsignedTx[]> {
  const res = await post('/api/rewards/claim', { protocol, chain, address });
  if (!res.ok) {
    const refusal: { error?: string } = await res.json().catch(() => ({}));
    throw new Error(refusal.error ?? 'Failed to build claim transactions');
  }
  const { txs } = await res.json();
  return txs ?? [];
}

async function assertSimulates(chain: ChainId, from: string, tx: SerializedUnsignedTx) {
  const { to, data, value } = tx;
  const res = await post('/api/simulate', { chain, to, from, data, value });
  if (!res.ok) {
    throw new Error(`Simulation request failed: ${res.statusText || 'unknown error'}`);
  }
  const { success, revertReason } = await res.json();
  if (!success) throw new Error(`Simulation failed: ${revertReason ?? 'unknown error'}`);
}

function isUserRejection(err: unknown): boolean {
  if (err instanceof Error && err.message.toLowerCase().includes('user rejected')) return true;
  return typeof err === 'object' && err !== null && 'code' in err && err.code === 4001;
}

function useRealHarvest(): UseHarvestReturn {
  const { evmAddress } = useWallet();
  const { sendTransactionAsync } = useSendTransaction();
  const [state, setState] = useState<HarvestState>({
    isSimulating: false,
    isSigning: false,
    error: null,
    lastTxHash: null,
  });

  const harvest = useCallback(
    async (protocol: string, chain: ChainId) => {
      const update = (change: Partial<HarvestState>) => setState((s) => ({ ...s, ...change }));

      if (!evmAddress) {
        update({ error: 'Wallet not connected' });
        return false;
      }

      update({ isSimulating: true, error: null, lastTxHash: null });
      let txs: SerializedUnsignedTx[];
      try {
        txs = await buildClaims(protocol, chain, evmAddress);
        for (const tx of txs) await assertSimulates(chain, evmAddress, tx);
      } catch (err: unknown) {
        update({ error: err instanceof Error ? err.message : 'Simulation failed' });
        return false;
      } finally {
        update({ isSimulating: false });
      }
      if (txs.length === 0) return true;

      update({ isSigning: true });
      try {
        let lastTxHash = '';
        for (const tx of txs) {
          lastTxHash = await sendTransactionAsync({
            to: tx.to as Hex,
            data: tx.data as Hex,
            value: BigInt(tx.value),
            chainId: CHAIN_IDS[chain],
          });
        }
        update({ lastTxHash });
        return true;
      } catch (err: unknown) {
        update({
          error: isUserRejection(err)
            ? 'Transaction cancelled'
            : 'Signing failed. Please try again.',
        });
        return false;
      } finally {
        update({ isSigning: false });
      }
    },
    [evmAddress, sendTransactionAsync],
  );

  return { harvest, ...state };
}
