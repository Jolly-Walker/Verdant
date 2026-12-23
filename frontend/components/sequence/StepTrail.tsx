'use client';

import { MossPath } from '@/components/moss/MossGround';
import { TxLink } from '@/components/ui/TxLink';
import { getChainDisplayName } from '@/lib/utils/chains';
import type { SequencePlan } from '@/types/sequencer';
import { DoneMark } from './DoneMark';
import { type Stop, type TrailStep, trailStops } from './trail';

const stopId = (stop: Stop) => `stop-${stop.id}`;

/**
 * Every step of the plan, in order. Beside the clearing named `to`, the current
 * one opens into it, as a chosen row of a list does.
 */
export function StepTrail({
  plan,
  currentStepId,
  to,
}: {
  plan: SequencePlan;
  currentStepId: string | null;
  /** Leave it out where the clearing is above the list, not beside it. */
  to?: string;
}) {
  const stops = trailStops(plan, currentStepId);
  const here = stops.find((s) => s.reached === 'here');

  return (
    <section aria-labelledby="trail-heading">
      <h2 id="trail-heading" className="sr-only">
        All steps
      </h2>
      <ol className="space-y-3">
        {stops.map((stop) => (
          <li
            key={stop.id}
            id={stopId(stop)}
            className={`rounded-2xl px-5 py-4 ${stop === here && !to ? 'bg-floor-wet' : ''}`}
          >
            <StopSteps stop={stop} />
          </li>
        ))}
      </ol>
      {here && to && <MossPath from={stopId(here)} to={to} />}
    </section>
  );
}

function StopSteps({ stop }: { stop: Stop }) {
  if (stop.steps.length === 1) return <StopStep {...stop.steps[0]} reached={stop.reached} />;
  return (
    <ul className="space-y-4" aria-label={stop.reached === 'done' ? 'Done' : 'Later'}>
      {stop.steps.map((s) => (
        <li key={s.step.id}>
          <StopStep {...s} reached={stop.reached} />
        </li>
      ))}
    </ul>
  );
}

function StopStep({ step, position, reached }: TrailStep & { reached: Stop['reached'] }) {
  return (
    <div aria-current={reached === 'here' ? 'step' : undefined}>
      <h3
        className={`text-[18px] font-semibold leading-snug ${reached === 'ahead' ? 'text-lichen-soft' : ''}`}
      >
        {step.label}
      </h3>
      <p className="mt-1 flex items-center gap-1.5 text-[15px] text-lichen-soft">
        {reached === 'here' && `You are here, at step ${position}`}
        {reached === 'ahead' && `Step ${position}, on ${getChainDisplayName(step.chain)}`}
        {reached === 'done' && (
          <>
            <DoneMark size={18} />
            Done
            {step.txHash && (
              <TxLink
                chain={step.chain}
                txHash={step.txHash}
                className="link -my-3 ml-1.5 inline-block py-3"
              >
                View transaction
              </TxLink>
            )}
          </>
        )}
      </p>
    </div>
  );
}
