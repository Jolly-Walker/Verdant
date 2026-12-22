'use client';

import { useEffect, useState } from 'react';
import { DoneMark } from '@/components/sequence/DoneMark';
import { Spinner } from '@/components/ui/Spinner';
import { TxLink } from '@/components/ui/TxLink';
import { WarningBanner } from '@/components/ui/WarningBanner';
import { useBridges } from '@/hooks/useBridges';
import { useWallet } from '@/hooks/useWallet';
import { BRIDGE_DISPLAY_MAP } from '@/lib/plugins/bridges/metadata';
import { getChainDisplayName } from '@/lib/utils/chains';
import { formatAtomicToken, formatDuration, formatUsd } from '@/lib/utils/formatting';
import type { SerializedUnsignedTx } from '@/types/sequencer';
import type { BridgeQuote, ChainId } from '@/types/shared';
import { BridgeQuoteSelector } from './BridgeQuoteSelector';

interface StepOneBridgeProps {
  fromChain: ChainId;
  toChain: ChainId;
  token: string;
  /** Atomic units, as every bridge plugin expects. */
  amount: string;
  amountUsd?: number;
  /** See `BridgeQuotesRequest`: the route and fee the plan step already carries. */
  plannedBridgeId?: string;
  plannedFeeUsd?: number;
  onComplete: (txHash: string, quote: BridgeQuote) => void;
}

export function StepOneBridge({
  fromChain,
  toChain,
  token,
  amount,
  amountUsd,
  plannedBridgeId,
  plannedFeeUsd,
  onComplete,
}: StepOneBridgeProps) {
  const { evmAddress: address } = useWallet();
  const { getQuotes, pollStatus, buildTransaction, sendTransaction } = useBridges();
  const [quotes, setQuotes] = useState<BridgeQuote[]>([]);
  const [selectedQuote, setSelectedQuote] = useState<BridgeQuote | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);
  const [bridgeStatus, setBridgeStatus] = useState<'pending' | 'complete' | 'failed'>('pending');
  const [trackingUrl, setTrackingUrl] = useState<string | null>(null);
  const [isBuildingTx, setIsBuildingTx] = useState(false);
  const [serializedTx, setSerializedTx] = useState<SerializedUnsignedTx | null>(null);
  const [isSimulating, setIsSimulating] = useState(false);

  useEffect(() => {
    async function fetchQuotes() {
      if (!address) return;
      setIsLoading(true);
      setError(null);
      try {
        const results = await getQuotes({
          fromChain,
          toChain,
          token,
          amount,
          recipientAddress: address,
          slippagePercent: 0.5,
          plannedBridgeId,
          plannedFeeUsd,
        });
        setQuotes(results);
        if (results.length > 0) {
          setSelectedQuote(results[0]);
        } else {
          setError('No bridge quotes available for this route');
        }
      } catch {
        setError('Failed to fetch bridge quotes');
      } finally {
        setIsLoading(false);
      }
    }

    fetchQuotes();
  }, [fromChain, toChain, token, amount, getQuotes, address, plannedBridgeId, plannedFeeUsd]);

  useEffect(() => {
    async function simulateSelectedQuote() {
      if (!selectedQuote || !address) {
        setSerializedTx(null);
        return;
      }
      setIsSimulating(true);
      setError(null);
      try {
        const tx = await buildTransaction(selectedQuote.bridgeId, selectedQuote, address);
        setSerializedTx(tx);
      } catch (err: unknown) {
        console.error('[StepOneBridge] Simulation failed:', err);
        setError(err instanceof Error ? err.message : 'Bridge simulation failed');
        setSerializedTx(null);
      } finally {
        setIsSimulating(false);
      }
    }
    simulateSelectedQuote();
  }, [selectedQuote, address, buildTransaction]);

  useEffect(() => {
    if (!txHash || !selectedQuote || bridgeStatus === 'complete') return;

    // NEAR Intents tracks delivery by deposit address (not the source tx hash),
    // so it must be threaded through or status polling never resolves. It lives
    // on the bridge's raw quote when present.
    const depositAddress = (selectedQuote.rawQuote as { depositAddress?: string } | null)
      ?.depositAddress;

    const interval = setInterval(async () => {
      const status = await pollStatus({
        txHash,
        fromChain,
        bridgeId: selectedQuote.bridgeId,
        depositAddress,
      });

      if (status.trackingUrl) {
        setTrackingUrl(status.trackingUrl);
      }

      if (status.status === 'complete') {
        setBridgeStatus('complete');
        onComplete(txHash, selectedQuote);
        clearInterval(interval);
      } else if (status.status === 'failed') {
        setBridgeStatus('failed');
        setError(status.errorMessage || 'Bridge transaction failed');
        clearInterval(interval);
      }
    }, 5000);

    return () => clearInterval(interval);
  }, [txHash, fromChain, pollStatus, onComplete, bridgeStatus, selectedQuote]);

  const handleBridge = async () => {
    if (!selectedQuote || !serializedTx) return;

    setIsBuildingTx(true);
    setError(null);
    try {
      setTxHash(await sendTransaction(serializedTx));
    } catch (err: unknown) {
      console.error('[StepOneBridge] Bridge failed:', err);
      setError(err instanceof Error ? err.message : 'Bridge transaction failed');
    } finally {
      setIsBuildingTx(false);
    }
  };

  if (isLoading) {
    return (
      <div role="status" className="mt-6 flex min-h-[9rem] items-start gap-3.5">
        <Spinner />
        <p className="text-[19px] font-semibold leading-snug">Finding bridge routes</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="mt-6">
        <WarningBanner message={error} variant="error" />
      </div>
    );
  }

  if (txHash) {
    return (
      <div className="mt-6">
        <div role="status" className="flex items-start gap-3.5">
          <span className="grid h-7 w-7 shrink-0 place-items-center">
            {bridgeStatus === 'pending' ? <Spinner /> : <DoneMark />}
          </span>
          {bridgeStatus === 'pending' ? (
            <div className="text-[17px] leading-snug">
              <p className="text-[19px] font-semibold">
                Bridging funds to {getChainDisplayName(toChain)}
                {selectedQuote && ` via ${BRIDGE_DISPLAY_MAP[selectedQuote.bridgeId].displayName}`}
              </p>
              {selectedQuote && (
                <p className="mt-1 text-lichen-soft">
                  This usually takes {formatDuration(selectedQuote.estimatedTimeSeconds)}.
                </p>
              )}
              {trackingUrl && (
                <a
                  href={trackingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="link -my-1.5 inline-block py-[11px]"
                >
                  View status
                </a>
              )}
            </div>
          ) : (
            <p className="text-[19px] font-semibold">Funds bridged</p>
          )}
        </div>
        <div className="mt-6 flex items-center gap-3">
          <TxLink chain={fromChain} txHash={txHash} className="btn btn-secondary">
            View transaction
          </TxLink>
          <button type="button" onClick={() => setTxHash(null)} className="btn btn-quiet">
            Cancel
          </button>
        </div>
      </div>
    );
  }

  const isSigning = isBuildingTx || isSimulating;
  const plannedQuote = quotes.find((q) => q.bridgeId === plannedBridgeId);
  const extraFeeUsd =
    selectedQuote && plannedQuote ? selectedQuote.feeUsd - plannedQuote.feeUsd : 0;

  return (
    <div className="mt-6">
      <BridgeQuoteSelector
        quotes={quotes}
        selectedId={selectedQuote?.bridgeId || null}
        onSelect={setSelectedQuote}
        amountUsd={amountUsd}
      />
      {Math.abs(extraFeeUsd) >= 0.01 && (
        <p role="status" className="mt-3 text-[15px]">
          This route costs{' '}
          <span className="font-semibold text-primrose">{formatUsd(Math.abs(extraFeeUsd))}</span>{' '}
          {extraFeeUsd > 0 ? 'more' : 'less'} than the one in your plan. The total updates once the
          bridge is done.
        </p>
      )}
      <button
        type="button"
        onClick={handleBridge}
        disabled={isSigning || !selectedQuote || !serializedTx}
        className="btn btn-primary btn-lg mt-5 w-full sm:w-auto"
      >
        {isBuildingTx && <Spinner size="sm" />}
        {isSimulating
          ? 'Simulating route'
          : isBuildingTx
            ? 'Awaiting wallet'
            : `Approve & Bridge ${formatAtomicToken(amount, token)} ${token}`}
      </button>
    </div>
  );
}
