import type { ReactNode } from 'react';
import { Chevron } from './Chevron';

interface RowProps {
  /** Names the row for a `MossPath`. */
  id?: string;
  title: ReactNode;
  detail?: ReactNode;
  value?: ReactNode;
  valueDetail?: ReactNode;
  /** The value is a debt or a cost. */
  owed?: boolean;
  /** One `btn btn-quiet btn-sm` at most. */
  action?: ReactNode;
  /**
   * Makes the whole row a toggle, or with `opens` the way to a view of its own,
   * which a chevron says. `label` is its accessible name.
   */
  select?: { label: string; pressed: boolean; onSelect: () => void; opens?: boolean };
}

/**
 * One line of a list, as an `<li>`. A chosen row marks itself only with
 * `aria-pressed`: the `MossPath` that leaves from its `id` is what shows it.
 */
export function Row({
  id,
  title,
  detail,
  value,
  valueDetail,
  owed = false,
  action,
  select,
}: RowProps) {
  const hover = select && (select.opens || !select.pressed) ? 'hover:bg-floor-step/50' : '';
  return (
    <li
      id={id}
      className={`relative flex min-h-[58px] items-center gap-3 rounded-2xl px-3 py-1.5 transition-colors ${hover}`}
    >
      {select && (
        <button
          type="button"
          aria-pressed={select.opens ? undefined : select.pressed}
          aria-label={select.label}
          onClick={select.onSelect}
          className="absolute inset-0 rounded-2xl"
        />
      )}
      <div className="pointer-events-none relative min-w-0 flex-1 leading-tight">
        <span className="block truncate text-[16px] font-semibold">{title}</span>
        {detail && <span className="block text-[14px] font-medium text-lichen-soft">{detail}</span>}
      </div>
      {value !== undefined && (
        <div className="pointer-events-none relative text-right leading-tight">
          <span className={`block text-[17px] font-semibold ${owed ? 'text-primrose' : ''}`}>
            {value}
          </span>
          {valueDetail && (
            <span className="block text-[14px] font-medium text-lichen-soft">{valueDetail}</span>
          )}
        </div>
      )}
      {action !== undefined && (
        <div className="relative flex w-[108px] shrink-0 justify-end">{action}</div>
      )}
      {select?.opens && <Chevron className="pointer-events-none relative text-foxglove-pale" />}
    </li>
  );
}
