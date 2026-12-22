'use client';

import type { ReactNode } from 'react';
import { StepOneBridge } from '@/components/execute/StepOneBridge';
import { AlertIcon } from '@/components/ui/AlertIcon';
import { Spinner } from '@/components/ui/Spinner';
import { WarningBanner } from '@/components/ui/WarningBanner';
import { getChainDisplayName } from '@/lib/utils/chains';
import { formatToken, formatUsd } from '@/lib/utils/formatting';
import type { Warning } from '@/types/quote';
import type { SequenceStep, SimulationResult, StateChange } from '@/types/sequencer';
import type { BridgeQuote, ChainId } from '@/types/shared';
import { DoneMark } from './DoneMark';
import type { TrailStep } from './trail';

/** Why an attempt to simulate or sign did not go through, and the step it was for. */
export interface StepProblem {
  stepId: string;
  message: string;
}

interface CurrentStepProps extends TrailStep {
  total: number;
  isQuoteExpired: boolean;
  /** From the last attempt. It can be about the step before this one. */
  problem: StepProblem | null;
  /** What to weigh about the plan as a whole, read before signing any step of it. */
  warnings: Warning[];
  onSign: () => void;
  onRetrySimulation: () => void;
  onBridged: (txHash: string, quote: BridgeQuote) => void;
}

/** The step to act on: what it does, whether it is safe to sign, and the one button that signs it. */
export function CurrentStep({
  step,
  position,
  total,
  isQuoteExpired,
  problem,
  warnings,
  onSign,
  onRetrySimulation,
  onBridged,
}: CurrentStepProps) {
  // Only a bridge step's params carry both chains. Its step id can be anything.
  const bridge = 'fromChain' in step.buildParams ? step.buildParams : null;
  const risks = [...(step.simulation?.warnings ?? []), ...warnings];
  const isFailed = step.status === 'failed';
  // Failure tells its own step's story; anything else is said beside it.
  const ownProblem = problem?.stepId === step.id ? problem.message : null;
  const besideIt = isFailed && ownProblem ? null : problem?.message;
  const problemBanner = besideIt && (
    <div className="mt-5 max-w-[620px]">
      <WarningBanner message={besideIt} variant="error" />
    </div>
  );

  return (
    <div className="max-w-[720px] 2xl:max-w-[840px]">
      <p className="text-[17px] text-lichen-soft">
        Step {position} of {total}, on {getChainDisplayName(step.chain)}
      </p>
      <h2
        tabIndex={-1}
        className="mt-1 scroll-mt-6 font-display text-[clamp(1.875rem,3.6vw,3.25rem)] font-black leading-[1.08] tracking-[-0.01em] outline-none"
      >
        {step.label}
      </h2>
      {step.unsignedTx && (
        <p className="mt-2 text-[17px] text-lichen-soft">{step.unsignedTx.description}</p>
      )}

      {isFailed ? (
        <>
          {problemBanner}
          <Failure step={step} problem={ownProblem} onRetry={onRetrySimulation} />
        </>
      ) : (
        // A bridge step finds its routes in here, so it holds their room from the start.
        <div className={bridge ? 'min-h-[16.5rem]' : ''}>
          {!(bridge && step.status === 'ready') && <Standing step={step} />}
          {risks.length > 0 && (
            <div className="mt-5 max-w-[620px] space-y-2">
              {risks.map((w) => (
                <WarningBanner key={`${w.type}-${w.message}`} message={w.message} />
              ))}
            </div>
          )}
          {problemBanner}
          {bridge ? (
            step.status === 'ready' && (
              <StepOneBridge
                fromChain={bridge.fromChain}
                toChain={bridge.toChain}
                token={bridge.token}
                amount={bridge.amount}
                plannedBridgeId={step.pluginId}
                plannedFeeUsd={bridge.feeUsd}
                onComplete={onBridged}
              />
            )
          ) : (
            <button
              type="button"
              onClick={onSign}
              disabled={step.status !== 'ready' || isQuoteExpired}
              className="btn btn-primary btn-lg mt-7 w-full sm:w-auto"
            >
              {isQuoteExpired ? 'Quote expired' : `Sign & execute step ${position}`}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Where the simulation gate stands. Two lines in every state, so the button below never moves. */
function Standing({ step }: { step: SequenceStep }) {
  const passed = step.simulation?.success && step.status !== 'simulating';
  return (
    <div role="status" className="mt-6 flex min-h-[3.5rem] items-start gap-3.5">
      <span className="grid h-7 w-7 shrink-0 place-items-center">
        {passed && step.status !== 'signing' ? <DoneMark /> : <Spinner />}
      </span>
      <div className="text-[17px] leading-snug">
        <p className="text-[19px] font-semibold">
          {step.status === 'signing'
            ? 'Waiting for your wallet'
            : passed
              ? 'Simulation passed'
              : 'Simulating this step'}
        </p>
        <p className="mt-1 text-lichen-soft">
          {step.simulation && passed ? (
            <Effects simulation={step.simulation} />
          ) : (
            'You can sign it once the simulation passes.'
          )}
        </p>
      </div>
    </div>
  );
}

/** What the simulation says signing will do, as sentences. */
function Effects({ simulation }: { simulation: SimulationResult }) {
  const { stateChanges = [], gasCostUsd } = simulation;
  return (
    <>
      {stateChanges.map((c) => (
        <span key={`${c.assetAddress}-${c.chainId}-${c.type}`}>
          <Effect change={c} />{' '}
        </span>
      ))}
      {gasCostUsd != null && (
        <>
          Gas costs <span className="font-semibold text-primrose">{formatUsd(gasCostUsd)}</span>.
        </>
      )}
    </>
  );
}

function Effect({ change: c }: { change: StateChange }) {
  const n = Number(c.change) / 10 ** c.decimals;
  // The simulated change names its chain as plain text; it is always one of ours.
  const chain = getChainDisplayName(c.chainId as ChainId);
  const amount: ReactNode = (
    <span className="font-semibold text-lichen">
      {Number.isNaN(n) ? c.change : formatToken(Math.abs(n), Number.isInteger(n) ? 0 : 4)} {c.asset}
    </span>
  );
  if (c.type !== 'balance' || Number.isNaN(n))
    return (
      <>
        {amount} on {chain}.
      </>
    );
  return n < 0 ? (
    <>
      {amount} leaves your wallet on {chain}.
    </>
  ) : (
    <>
      {amount} arrives in your wallet on {chain}.
    </>
  );
}

/**
 * Re-running the simulation is the only way out of a failed step: it may not
 * reach the sign prompt again until it passes. A step gets here because the
 * simulation reverted, could not be run, or passed and then failed to send.
 */
function Failure({
  step,
  problem,
  onRetry,
}: {
  step: SequenceStep;
  problem: string | null;
  onRetry: () => void;
}) {
  const sim = step.simulation;
  // An attempt clears `problem` first, so when it is set it is the latest reason.
  const reverted = sim?.success === false && !problem;
  const wasSent = sim?.success === true;
  return (
    <div className="mt-6">
      <div role="alert" className="flex items-start gap-3.5">
        <AlertIcon kind="error" className="h-7 w-7" />
        <div className="min-w-0 text-[17px] leading-snug">
          <p className="text-[19px] font-semibold">
            {reverted ? 'Simulation failed' : 'Step blocked'}
          </p>
          <p className="mt-1 break-words text-rowan-pale">
            {reverted
              ? sim?.revertReason || 'This transaction is expected to revert on-chain.'
              : problem || 'The simulation could not be completed.'}
          </p>
          <p className="mt-1 text-lichen-soft">
            {wasSent
              ? 'Nothing is confirmed on-chain. The step must pass simulation again before you can sign it.'
              : 'This step was not signed, so it has moved no funds.'}
          </p>
        </div>
      </div>
      {sim?.revertData && (
        <details className="mt-1.5 text-[15px]">
          <summary className="cursor-pointer select-none py-[11px] font-semibold text-foxglove-pale">
            Revert data
          </summary>
          <p className="max-h-28 overflow-auto break-all rounded-xl bg-floor-bank px-4 py-3 text-lichen-soft">
            {sim.revertData}
          </p>
        </details>
      )}
      <button
        type="button"
        onClick={onRetry}
        className="btn btn-primary btn-lg mt-7 w-full sm:w-auto"
      >
        Retry simulation
      </button>
    </div>
  );
}
