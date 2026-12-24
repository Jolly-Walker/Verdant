'use client';

import { useEffect, useRef, useState } from 'react';
import { Spinner } from '@/components/ui/Spinner';
import { WarningBanner } from '@/components/ui/WarningBanner';
import { useBridges } from '@/hooks/useBridges';
import { useWallet } from '@/hooks/useWallet';
import { BRIDGE_DISPLAY_MAP } from '@/lib/plugins/bridges/metadata';
import { confirmedTransactions, isRouteExpired } from '@/lib/sequencer/engine';
import { getChainDisplayName } from '@/lib/utils/chains';
import { formatAtomicToken, formatUsd } from '@/lib/utils/formatting';
import type { SequenceStep } from '@/types/sequencer';
import type { BridgeId, BridgeQuote, BridgeQuoteParams } from '@/types/shared';
import { BridgeQuoteSelector } from './BridgeQuoteSelector';

interface StepOneBridgeProps {
  step: SequenceStep;
  bridge: BridgeQuoteParams;
  problem: string | null;
  isBusy: boolean;
  onSimulate: (bridgeId: BridgeId) => void;
  onSign: () => void;
}

export function StepOneBridge({
  step,
  bridge,
  problem,
  isBusy,
  onSimulate,
  onSign,
}: StepOneBridgeProps) {
  const { evmAddress: address } = useWallet();
  const { getQuotes } = useBridges();
  const [quotes, setQuotes] = useState<BridgeQuote[] | null>(null);
  const [selectedId, setSelectedId] = useState<BridgeId | null>(null);
  const [attempt, setAttempt] = useState(0);
  const isExpired = useRouteExpiry(step);

  const { fromChain, toChain, token, amount, slippagePercent, feeUsd: plannedFeeUsd } = bridge;
  const plannedBridgeId = step.pluginId;
  const isReady = step.status === 'ready';
  const latest = useRef({ step, onSimulate });
  latest.current = { step, onSimulate };

  useEffect(() => {
    if (!address) return;
    let isCurrent = true;
    setQuotes(null);
    getQuotes({
      fromChain,
      toChain,
      token,
      amount,
      recipientAddress: address,
      slippagePercent,
      plannedBridgeId,
      plannedFeeUsd,
    })
      .catch(() => [])
      .then((results) => {
        if (!isCurrent) return;
        const { route } = latest.current.step;
        const chosen = results.find((q) => q.bridgeId === route?.bridgeId) ?? results[0];
        setQuotes(results);
        setSelectedId(chosen?.bridgeId ?? null);
      });
    return () => {
      isCurrent = false;
    };
  }, [
    fromChain,
    toChain,
    token,
    amount,
    slippagePercent,
    getQuotes,
    address,
    plannedBridgeId,
    plannedFeeUsd,
    attempt,
  ]);

  useEffect(() => {
    if (!quotes || !selectedId) return;
    const { step: current, onSimulate: simulate } = latest.current;
    const isOtherRoute = step.status === 'ready' && current.route?.bridgeId !== selectedId;
    if (step.status === 'pending' || isOtherRoute) simulate(selectedId);
  }, [quotes, selectedId, step.status]);

  useEffect(() => {
    if (!quotes || !selectedId) return;
    const { step: current, onSimulate: simulate } = latest.current;
    const isChosenRoute = current.status === 'ready' && current.route?.bridgeId === selectedId;
    if (isChosenRoute && isRouteExpired(current)) simulate(selectedId);
  }, [quotes, selectedId]);

  if (!quotes) {
    return (
      <div role="status" className="mt-6 flex min-h-[9rem] items-start gap-3.5">
        <Spinner />
        <p className="text-[19px] font-semibold leading-snug">Finding bridge routes</p>
      </div>
    );
  }

  if (!selectedId) {
    return (
      <div className="mt-6 max-w-[620px]">
        <WarningBanner
          message={`No bridge can take this from ${getChainDisplayName(fromChain)} to ${getChainDisplayName(toChain)} right now. Nothing was sent.`}
          variant="error"
        />
        <button
          type="button"
          onClick={() => setAttempt((n) => n + 1)}
          className="btn btn-primary btn-lg mt-5 w-full sm:w-auto"
        >
          Try again
        </button>
      </div>
    );
  }

  const withFeeToSign = quotes.map((q) =>
    step.route?.bridgeId === q.bridgeId ? { ...q, feeUsd: step.route.feeUsd } : q,
  );
  const plannedQuote = quotes.find((q) => q.bridgeId === plannedBridgeId);
  const selectedFeeUsd = withFeeToSign.find((q) => q.bridgeId === selectedId)?.feeUsd ?? 0;
  const extraFeeUsd = plannedQuote ? selectedFeeUsd - plannedQuote.feeUsd : 0;
  const plannedName = BRIDGE_DISPLAY_MAP[plannedBridgeId as BridgeId]?.displayName;
  const isSimulating = step.status === 'simulating' || step.status === 'pending';
  const failure =
    step.status === 'failed'
      ? (problem ??
        step.simulation?.revertReason ??
        'The last attempt did not go through. It must pass simulation again.')
      : null;
  const signed = confirmedTransactions(step).length;
  const total = step.transactions?.length ?? 0;
  const sum = `${formatAtomicToken(amount, token)} ${token}`;

  return (
    <div className="mt-6">
      <BridgeQuoteSelector
        quotes={withFeeToSign}
        selectedId={selectedId}
        isLocked={isSimulating || isBusy}
        onSelect={(quote) => {
          setSelectedId(quote.bridgeId);
          if (step.status === 'failed') onSimulate(quote.bridgeId);
        }}
      />
      {!plannedQuote && plannedName && (
        <p role="status" className="mt-3 text-[15px]">
          Your plan names {plannedName}, which is not available for this transfer now.
        </p>
      )}
      {Math.abs(extraFeeUsd) >= 0.01 && (
        <p role="status" className="mt-3 text-[15px]">
          This route costs{' '}
          <span className="font-semibold text-primrose">{formatUsd(Math.abs(extraFeeUsd))}</span>{' '}
          {extraFeeUsd > 0 ? 'more' : 'less'} than the one in your plan. The total updates once you
          have signed it.
        </p>
      )}
      {failure && (
        <div className="mt-4 max-w-[620px]">
          <WarningBanner message={failure} variant="error" />
        </div>
      )}
      {failure || (isReady && isExpired) ? (
        <button
          type="button"
          onClick={() => onSimulate(selectedId)}
          className="btn btn-primary btn-lg mt-5 w-full sm:w-auto"
        >
          {failure ? 'Try again' : 'Quote expired, get a new one'}
        </button>
      ) : (
        <button
          type="button"
          onClick={onSign}
          disabled={!isReady || isBusy || step.route?.bridgeId !== selectedId}
          className="btn btn-primary btn-lg mt-5 w-full sm:w-auto"
        >
          {isBusy && <Spinner size="sm" />}
          {isBusy
            ? 'Waiting for your wallet'
            : isSimulating
              ? 'Simulating route'
              : total > 1
                ? `Sign ${signed + 1} of ${total}`
                : total === 1
                  ? `Bridge ${sum}`
                  : `Approve & Bridge ${sum}`}
        </button>
      )}
      {isReady && problem && !isExpired && !isBusy && (
        <button
          type="button"
          onClick={() => onSimulate(selectedId)}
          className="btn btn-secondary mt-3 w-full sm:ml-3 sm:w-auto"
        >
          Get a new quote
        </button>
      )}
    </div>
  );
}

/** setTimeout fires at once when asked to wait longer than this. */
const LONGEST_TIMEOUT_MS = 2 ** 31 - 1;

/** Counts from the server's `simulatedAt`, because the clock of the device may be wrong. */
function useRouteExpiry(step: SequenceStep): boolean {
  const expiresAt = step.route?.expiresAt;
  const simulatedAt = step.simulation?.simulatedAt.getTime();
  const [expired, setExpired] = useState<string | null>(null);
  useEffect(() => {
    if (!expiresAt) return;
    const timeLeft = new Date(expiresAt).getTime() - (simulatedAt ?? Date.now());
    const wait = Math.min(Math.max(0, timeLeft), LONGEST_TIMEOUT_MS);
    const timer = setTimeout(() => setExpired(expiresAt), wait);
    return () => clearTimeout(timer);
  }, [expiresAt, simulatedAt]);
  return !!expiresAt && expired === expiresAt;
}
