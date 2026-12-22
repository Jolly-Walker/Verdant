'use client';

import { useReducedMotion } from 'framer-motion';
import { useEffect, useState } from 'react';
import { MossPath } from '@/components/moss/MossGround';
import { Clearing } from '@/components/ui/Clearing';
import { TxLink } from '@/components/ui/TxLink';
import { getChainDisplayName } from '@/lib/utils/chains';
import type { SequencePlan } from '@/types/sequencer';
import { DoneMark } from './DoneMark';
import { type Stop, type TrailStep, trailStops } from './trail';

const stopId = (stop: Stop) => `stop-${stop.id}`;

/** The trail wanders, so the stops do not stand in a column. */
const WANDER = ['lg:mr-9', 'lg:ml-9', 'lg:mr-4 lg:ml-3'];
/** On a phone the stops need moss of their own to stand in. */
const BANK = { bottom: 130 };

/**
 * Every step of the plan as stops along one trail. It is trodden as far as the
 * current step and turns off there into the clearing named `to`.
 */
export function StepTrail({
  plan,
  currentStepId,
  to,
}: {
  plan: SequencePlan;
  currentStepId: string | null;
  to: string;
}) {
  const stops = trailStops(plan, currentStepId);
  const reached = stops.filter((s) => s.reached !== 'ahead').map(stopId);
  const turnOff = useWalkTo(reached[reached.length - 1]);

  return (
    <section aria-labelledby="trail-heading">
      <h2 id="trail-heading" className="sr-only">
        All steps
      </h2>
      <ol className="flex flex-col gap-[72px]">
        {stops.map((stop, i) => (
          <li key={stop.id} className={WANDER[i % WANDER.length]}>
            <Clearing
              tone="fern"
              radius={46}
              bank={BANK}
              flush
              className="relative px-5 py-11 sm:px-10 sm:pt-9"
            >
              {/* What the trail treads down. It runs on under the moss, so no dry rim shows. */}
              <span id={stopId(stop)} aria-hidden="true" className="absolute -inset-7 -z-10" />
              <StopSteps stop={stop} />
            </Clearing>
          </li>
        ))}
      </ol>
      {reached.slice(1).map((id, i) => (
        <MossPath key={id} from={reached[i]} to={id} />
      ))}
      {turnOff && <MossPath from={turnOff} to={to} />}
    </section>
  );
}

/** How long the trail takes to reach the next stop before it turns off there, in ms. */
const WALK = 300;

/** The stop the trail turns off at: `id`, a moment after it changes, so the path is seen to lead there. */
function useWalkTo(id: string | undefined): string | undefined {
  const still = useReducedMotion() ?? false;
  const [at, setAt] = useState(id);
  useEffect(() => {
    const arrive = setTimeout(() => setAt(id), still ? 0 : WALK);
    return () => clearTimeout(arrive);
  }, [id, still]);
  return at;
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
