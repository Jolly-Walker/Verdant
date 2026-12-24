import {
  breakEvenDays,
  formatGain,
  formatPayback,
  gainAfter,
  OUTLOOK_MONTHS,
} from '@/lib/utils/payback';

interface MoveOutlookProps {
  /** Negative when the funds earn less after the move. Null when the current rate is unknown. */
  dailyGainUsd: number | null;
  costUsd: number;
  stacked?: boolean;
}

export function MoveOutlook({ dailyGainUsd, costUsd, stacked = false }: MoveOutlookProps) {
  if (dailyGainUsd === null) {
    return (
      <p className="text-[15px] text-lichen-soft">
        The rate you earn now is not available, so Verdant cannot say when this breaks even.
      </p>
    );
  }
  const days = breakEvenDays(dailyGainUsd, costUsd);
  const figure = `whitespace-nowrap font-display text-lg font-extrabold ${stacked ? '' : 'xl:text-xl'}`;
  return (
    <div>
      <dl
        className={`flex flex-wrap items-baseline gap-x-6 gap-y-2 ${stacked ? '' : 'sm:gap-x-8'}`}
      >
        <div className={`leading-snug ${stacked ? 'w-full' : 'max-sm:w-full'}`}>
          <dt className="text-sm text-lichen-soft">Breaks even</dt>
          <dd className={`${figure} ${days === null ? 'text-primrose' : ''}`}>
            {days === null ? 'Never' : `in ${formatPayback(days)}`}
          </dd>
        </div>
        {OUTLOOK_MONTHS.map((months) => {
          const gain = gainAfter(months, dailyGainUsd, costUsd);
          return (
            <div key={months} className="leading-snug">
              <dt className="text-sm text-lichen-soft">
                {months === 1 ? '1 month' : `${months} months`}
              </dt>
              <dd className={`${figure} ${gain < 0 ? 'text-primrose' : ''}`}>{formatGain(gain)}</dd>
            </div>
          );
        })}
      </dl>
      <p className="mt-1 text-sm text-lichen-soft">
        Extra earned after estimated costs, if rates hold
      </p>
    </div>
  );
}
