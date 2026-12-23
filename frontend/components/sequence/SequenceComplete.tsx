import Link from 'next/link';
import { isDemoMode } from '@/lib/demo/wallet';
import { formatUsd } from '@/lib/utils/formatting';

/** The clearing at the end of the trail. The steps themselves stay on the trail beside it. */
export function SequenceComplete({
  costUsd,
  plannedCostUsd,
}: {
  /** `null` until it has loaded. */
  costUsd: number | null;
  /** What the plan was expected to cost when it was made, to fall back on. */
  plannedCostUsd: number | null;
}) {
  return (
    <div className="pt-4 max-w-[720px] lg:pt-10 2xl:max-w-[840px]">
      <h1
        tabIndex={-1}
        className="font-display text-[clamp(3rem,7.4vw,6.5rem)] font-black leading-[0.95] tracking-[-0.025em] outline-none"
      >
        Sequence complete
      </h1>
      <p className="mt-7 max-w-[30em] text-lg leading-relaxed text-lichen-soft">
        {isDemoMode()
          ? 'Every step of this demo sequence was simulated. No transaction was sent and no funds moved.'
          : 'Every step was simulated, signed, and confirmed on-chain. Your position has been moved.'}{' '}
        {costUsd !== null && (
          <>
            It cost <span className="font-semibold text-primrose">{formatUsd(costUsd)}</span> in
            all.
          </>
        )}
        {costUsd === null && !!plannedCostUsd && (
          <>
            When you made the plan, its cost was estimated at{' '}
            <span className="font-semibold text-primrose">{formatUsd(plannedCostUsd)}</span>.
          </>
        )}
      </p>
      <Link href="/dashboard" className="btn btn-primary btn-lg mt-9 w-full sm:w-auto">
        Back to dashboard
      </Link>
    </div>
  );
}
