'use client';

import { useEffect, useRef, useState } from 'react';
import { Spinner } from '@/components/ui/Spinner';
import { TxLink } from '@/components/ui/TxLink';
import { WarningBanner } from '@/components/ui/WarningBanner';
import { useBridges } from '@/hooks/useBridges';
import { BRIDGE_DISPLAY_MAP } from '@/lib/plugins/bridges/metadata';
import { getChainDisplayName } from '@/lib/utils/chains';
import { formatDuration } from '@/lib/utils/formatting';
import type { SequenceStep } from '@/types/sequencer';
import type { BridgeId, BridgeQuoteParams } from '@/types/shared';

const POLL_MS = 5000;

/**
 * Waits for bridged funds to arrive. The transfer is already sent by now, so
 * all this can do is look again: nothing here can send it twice.
 */
export function BridgeDelivery({
  step,
  bridge,
  onArrived,
}: {
  step: SequenceStep;
  bridge: BridgeQuoteParams;
  /** Called once per arrival. If it fails to save, the user can check again. */
  onArrived: () => Promise<void>;
}) {
  const { pollStatus } = useBridges();
  const [trackingUrl, setTrackingUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const { txHash, route } = step;
  const { fromChain, toChain } = bridge;
  // A bridge step takes the id of the route it was signed with.
  const bridgeId = step.pluginId as BridgeId;
  const depositAddress = route?.depositAddress;
  const orderId = route?.orderId;

  // The page re-renders more often than this polls, with new callbacks each time.
  const latest = useRef({ pollStatus, onArrived });
  latest.current = { pollStatus, onArrived };

  // `attempt` is here so that checking again polls again.
  useEffect(() => {
    if (!txHash) return;
    let isStopped = false;
    let timer: ReturnType<typeof setTimeout>;

    const check = async () => {
      const status = await latest.current
        .pollStatus({ txHash, fromChain, bridgeId, depositAddress, orderId })
        .catch(() => ({ status: 'pending' as const, trackingUrl: undefined }));
      if (isStopped) return;
      if (status.trackingUrl) setTrackingUrl(status.trackingUrl);

      if (status.status === 'complete') {
        try {
          await latest.current.onArrived();
        } catch (err) {
          if (!isStopped)
            setError(err instanceof Error ? err.message : 'Could not save this step.');
        }
      } else if (status.status === 'failed') {
        setError(
          `${status.errorMessage || 'The bridge did not deliver this transfer.'} Verdant will not send it again. Once the funds are back, start a new sequence.`,
        );
      } else {
        timer = setTimeout(check, POLL_MS);
      }
    };

    timer = setTimeout(check, POLL_MS);
    return () => {
      isStopped = true;
      clearTimeout(timer);
    };
  }, [txHash, fromChain, bridgeId, depositAddress, orderId, attempt]);

  return (
    <div className="mt-6">
      {error ? (
        <div className="max-w-[620px]">
          <WarningBanner message={error} variant="error" />
        </div>
      ) : (
        <div role="status" className="flex items-start gap-3.5">
          <span className="grid h-7 w-7 shrink-0 place-items-center">
            <Spinner />
          </span>
          <div className="text-[17px] leading-snug">
            <p className="text-[19px] font-semibold">
              Bridging funds to {getChainDisplayName(toChain)} via{' '}
              {BRIDGE_DISPLAY_MAP[bridgeId]?.displayName ?? 'the bridge'}
            </p>
            {route && (
              <p className="mt-1 text-lichen-soft">
                This usually takes {formatDuration(route.estimatedTimeSeconds)}.
              </p>
            )}
          </div>
        </div>
      )}
      <div className="mt-6 flex flex-wrap items-center gap-3">
        {error && (
          <button
            type="button"
            onClick={() => {
              setError(null);
              setAttempt((n) => n + 1);
            }}
            className="btn btn-primary"
          >
            Check again
          </button>
        )}
        {txHash && (
          <TxLink chain={fromChain} txHash={txHash} className="btn btn-secondary">
            View transaction
          </TxLink>
        )}
        {trackingUrl && (
          <a
            href={trackingUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="link inline-block py-[11px]"
          >
            View status
          </a>
        )}
      </div>
    </div>
  );
}
