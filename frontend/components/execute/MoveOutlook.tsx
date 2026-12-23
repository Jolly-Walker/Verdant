import { formatGain, formatPayback, gainAfter, OUTLOOK_MONTHS } from '@/lib/utils/payback';

interface MoveOutlookProps {
  /** Negative when the funds earn less after the move. */
  dailyGainUsd: number;
  costUsd: number;
  /** For a narrow column: the break-even time gets a line to itself. */
  stacked?: boolean;
}

/** When a move has earned its cost back, and how far ahead it is after that. */
export function MoveOutlook({ dailyGainUsd, costUsd, stacked = false }: MoveOutlookProps) {
  const pays = dailyGainUsd > 0;
  return (
    <div>
      <dl className="flex flex-wrap items-baseline gap-x-6 gap-y-2 sm:gap-x-8">
        <div className={`leading-snug ${stacked ? 'w-full' : 'max-sm:w-full'}`}>
          <dt className="text-sm text-lichen-soft">Breaks even</dt>
          <dd
            className={`whitespace-nowrap font-display text-lg font-extrabold xl:text-xl ${pays ? '' : 'text-primrose'}`}
          >
            {pays ? `in ${formatPayback(costUsd / dailyGainUsd)}` : 'Never'}
          </dd>
        </div>
        {OUTLOOK_MONTHS.map((months) => {
          const gain = gainAfter(months, dailyGainUsd, costUsd);
          return (
            <div key={months} className="leading-snug">
              <dt className="text-sm text-lichen-soft">
                {months === 1 ? '1 month' : `${months} months`}
              </dt>
              <dd
                className={`whitespace-nowrap font-display text-lg font-extrabold xl:text-xl ${gain < 0 ? 'text-primrose' : ''}`}
              >
                {formatGain(gain)}
              </dd>
            </div>
          );
        })}
      </dl>
      <p className="mt-1 text-sm text-lichen-soft">Extra earned after costs, if rates hold</p>
    </div>
  );
}
