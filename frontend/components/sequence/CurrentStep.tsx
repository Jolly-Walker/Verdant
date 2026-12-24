'use client';

import type { ReactNode } from 'react';
import { BridgeDelivery } from '@/components/execute/BridgeDelivery';
import { StepOneBridge } from '@/components/execute/StepOneBridge';
import { AlertIcon } from '@/components/ui/AlertIcon';
import { Spinner } from '@/components/ui/Spinner';
import { WarningBanner } from '@/components/ui/WarningBanner';
import { confirmedTransactions } from '@/lib/sequencer/engine';
import { getChainDisplayName } from '@/lib/utils/chains';
import { formatToken, formatUsd } from '@/lib/utils/formatting';
import type { Warning } from '@/types/quote';
import type { SequenceStep, SimulationResult, StateChange } from '@/types/sequencer';
import type { BridgeId, ChainId } from '@/types/shared';
import { DoneMark } from './DoneMark';
import { SentTransaction } from './SentTransaction';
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
  /** Whether this tab is waiting for the wallet or the network on this step. */
  isBusy: boolean;
  onSign: () => void;
  /** `bridgeId` is the route to simulate, on a bridge step. */
  onSimulate: (bridgeId?: BridgeId) => void;
  onResume: () => void;
  onRecover: (txHash?: string) => void;
  onBridgeArrived: () => Promise<void>;
}

/** The step to act on: what it does, whether it is safe to sign, and the one button that signs it. */
export function CurrentStep({
  step,
  position,
  total,
  isQuoteExpired,
  problem,
  warnings,
  isBusy,
  onSign,
  onSimulate,
  onResume,
  onRecover,
  onBridgeArrived,
}: CurrentStepProps) {
  // Only a bridge step's params carry both chains. Its step id can be anything.
  const bridge = 'fromChain' in step.buildParams ? step.buildParams : null;
  const risks = [...(step.simulation?.warnings ?? []), ...warnings];
  const isFailed = step.status === 'failed';
  // Failure tells its own step's story; anything else is said beside it.
  const ownProblem = problem?.stepId === step.id ? problem.message : null;
  const isSigning = step.status === 'signing';
  const saysItself = ownProblem && (isFailed || (isSigning && !isBusy));
  const besideIt = saysItself ? null : problem?.message;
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
      <Confirmations step={step} />

      {isSigning ? (
        <>
          {problemBanner}
          <SentTransaction
            step={step}
            problem={ownProblem}
            isBusy={isBusy}
            onResume={onResume}
            onRecover={onRecover}
          />
        </>
      ) : isFailed && !bridge ? (
        <>
          {problemBanner}
          <Failure step={step} problem={ownProblem} onRetry={() => onSimulate()} />
        </>
      ) : (
        // A bridge step finds its routes in here, so it holds their room from the start.
        <div className={bridge ? 'min-h-[16.5rem]' : ''}>
          {!bridge && <Standing step={step} />}
          {risks.length > 0 && (
            <div className="mt-5 max-w-[620px] space-y-2">
              {risks.map((w) => (
                <WarningBanner key={`${w.type}-${w.message}`} message={w.message} />
              ))}
            </div>
          )}
          {problemBanner}
          {bridge && step.status === 'bridging' && (
            <BridgeDelivery step={step} bridge={bridge} onArrived={onBridgeArrived} />
          )}
          {bridge && step.status !== 'bridging' && (
            <StepOneBridge
              step={step}
              bridge={bridge}
              problem={ownProblem}
              isBusy={isBusy}
              onSimulate={onSimulate}
              onSign={onSign}
            />
          )}
          {!bridge && (
            <button
              type="button"
              onClick={onSign}
              disabled={step.status !== 'ready' || isQuoteExpired || isBusy}
              className="btn btn-primary btn-lg mt-7 w-full sm:w-auto"
            >
              {isBusy && <Spinner size="sm" />}
              {isBusy
                ? 'Waiting for your wallet'
                : isQuoteExpired
                  ? 'Quote expired'
                  : signLabel(step, position)}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function signLabel(step: SequenceStep, position: number): string {
  const total = step.transactions?.length ?? 0;
  return total > 1
    ? `Sign ${confirmedTransactions(step).length + 1} of ${total}`
    : `Sign & execute step ${position}`;
}

/** Everything the step will have the wallet sign, so a second prompt is no surprise. */
function Confirmations({ step }: { step: SequenceStep }) {
  const { transactions = [] } = step;
  if (transactions.length === 0) return null;
  const next = confirmedTransactions(step).length;
  return (
    <div className="mt-2 text-[17px] leading-snug text-lichen-soft">
      <p>
        {transactions.length === 1
          ? `${transactions[0].unsignedTx.description}. It takes one confirmation in your wallet.`
          : `This step takes ${transactions.length} confirmations in your wallet, one after the other.`}
      </p>
      {transactions.length > 1 && (
        <ol className="mt-3 space-y-1.5">
          {transactions.map((tx, i) => (
            <li
              // Two approvals of the same token differ only in their place.
              // biome-ignore lint/suspicious/noArrayIndexKey: the order never changes
              key={i}
              aria-current={i === next ? 'step' : undefined}
              className={`flex items-start gap-2.5 ${i === next ? 'font-semibold text-lichen' : ''}`}
            >
              <span className="mt-px grid h-5 w-5 shrink-0 place-items-center">
                {tx.confirmed ? <DoneMark size={18} /> : `${i + 1}.`}
              </span>
              {tx.unsignedTx.description}
              {tx.confirmed && ', done'}
            </li>
          ))}
        </ol>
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
        {passed ? <DoneMark /> : <Spinner />}
      </span>
      <div className="text-[17px] leading-snug">
        <p className="text-[19px] font-semibold">
          {passed ? 'Simulation passed' : 'Simulating this step'}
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
  const { gasCostUsd } = simulation;
  // The list of confirmations already names what is approved.
  const stateChanges = simulation.stateChanges?.filter((c) => c.type === 'balance') ?? [];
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
  // Base units in, token units out. This is the only place they are divided.
  const n = Number(c.change) / 10 ** c.decimals;
  // The simulated change names its chain as plain text; it is always one of ours.
  const chain = getChainDisplayName(c.chainId as ChainId);
  const amount: ReactNode = (
    <span className="font-semibold text-lichen">
      {Number.isNaN(n) ? c.change : formatToken(Math.abs(n), Number.isInteger(n) ? 0 : 4)} {c.asset}
    </span>
  );
  if (Number.isNaN(n))
    return (
      <>
        {amount} moves on {chain}.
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
  const hasMined = confirmedTransactions(step).length > 0;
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
              : problem ||
                (wasSent
                  ? 'The last transaction did not go through.'
                  : 'The simulation could not be completed.')}
          </p>
          <p className="mt-1 text-lichen-soft">
            {hasMined
              ? 'What you already confirmed in this step stays done and will not be asked for again.'
              : wasSent
                ? 'The step must pass simulation again before you can sign it.'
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
