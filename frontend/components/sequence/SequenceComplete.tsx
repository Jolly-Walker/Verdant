'use client';

import { useRouter } from 'next/navigation';
import { TxLink } from '@/components/ui/TxLink';
import { isDemoMode } from '@/lib/demo/wallet';
import { getChainDisplayName } from '@/lib/utils/chains';
import { formatUsd } from '@/lib/utils/formatting';
import type { SequencePlan } from '@/types/sequencer';

export function SequenceComplete({ plan }: { plan: SequencePlan }) {
  const router = useRouter();
  const totalGasCost = plan.steps.reduce(
    (acc, step) => acc + (step.simulation?.gasCostUsd || 0),
    0,
  );

  return (
    <div className="mx-auto max-w-xl py-12 text-center">
      <span className="mx-auto mb-8 grid h-20 w-20 place-items-center rounded-full bg-floor-step/50 text-lichen ring-1 ring-floor-step">
        <svg
          width="40"
          height="40"
          viewBox="0 0 24 24"
          fill="none"
          role="img"
          aria-label="Complete"
        >
          <path
            d="M5 12.5l4.2 4.2L19 7"
            stroke="currentColor"
            strokeWidth={2.4}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>

      <h1 className="font-display font-bold text-4xl text-lichen">Sequence complete</h1>
      <p className="mx-auto mt-4 max-w-md text-[15px] leading-relaxed text-lichen-soft">
        {isDemoMode()
          ? 'Every step of this demo sequence was simulated. No transaction was sent and no funds moved.'
          : 'Every step was simulated, signed, and confirmed on-chain. Your position has been moved.'}
      </p>

      <div className="mt-10 overflow-hidden rounded-2xl border border-floor-step bg-floor-wet text-left">
        <div className="flex items-center justify-between px-6 py-4">
          <span className="text-sm text-lichen-soft">Total switching cost</span>
          <span className="text-base font-semibold text-lichen tabular-nums">
            {formatUsd(plan.totalCostUsd || totalGasCost)}
          </span>
        </div>
        <ul className="divide-y divide-floor-step/70">
          {plan.steps.map((step, i) => (
            <li key={step.id} className="flex items-center justify-between gap-4 px-6 py-3.5">
              <div className="flex min-w-0 items-center gap-3">
                <span
                  className="font-display font-black tabular-nums text-lg text-lichen"
                  aria-hidden
                >
                  {String(i + 1).padStart(2, '0')}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm text-lichen">{step.label}</p>
                  <p className="text-sm text-lichen-soft">{getChainDisplayName(step.chain)}</p>
                </div>
              </div>
              {step.txHash && (
                <TxLink
                  chain={step.chain}
                  txHash={step.txHash}
                  className="shrink-0 text-sm font-medium text-lichen underline-offset-2 hover:underline"
                >
                  View tx
                </TxLink>
              )}
            </li>
          ))}
        </ul>
      </div>

      <button
        type="button"
        onClick={() => router.push('/dashboard')}
        className="btn btn-primary btn-lg mt-10"
      >
        Back to dashboard
      </button>
    </div>
  );
}
