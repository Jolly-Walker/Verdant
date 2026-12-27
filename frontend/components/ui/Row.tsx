import type { ReactNode } from 'react';
import { Chevron } from './Chevron';

interface RowProps {
  id?: string;
  title: ReactNode;
  detail?: ReactNode;
  value?: ReactNode;
  valueDetail?: ReactNode;
  owed?: boolean;
  action?: ReactNode;
  select?: { label: string; pressed: boolean; onSelect: () => void; opens?: boolean };
}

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
      className={`relative flex min-h-[60px] items-center gap-3 rounded-2xl px-3 py-1.5 transition-colors [container-type:inline-size] ${hover}`}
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
        <span className="block truncate text-[18px] font-semibold">{title}</span>
        {detail && <span className="block text-[15px] font-medium text-lichen-soft">{detail}</span>}
      </div>
      {value !== undefined && (
        <div className="pointer-events-none relative flex flex-col items-end text-right leading-tight [@container(min-width:680px)]:flex-row-reverse [@container(min-width:680px)]:items-baseline [@container(min-width:680px)]:gap-5">
          <span
            className={`block font-display text-[20px] font-bold [@container(min-width:680px)]:w-[132px] ${owed ? 'text-primrose' : ''}`}
          >
            {value}
          </span>
          {valueDetail && (
            <span className="block text-[15px] font-medium text-lichen-soft [@container(min-width:680px)]:w-[150px] [@container(min-width:680px)]:text-[17px] [@container(min-width:680px)]:text-lichen">
              {valueDetail}
            </span>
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
