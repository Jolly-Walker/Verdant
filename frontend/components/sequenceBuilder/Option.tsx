import type { ReactNode } from 'react';

interface OptionProps {
  chosen: boolean;
  onChoose: () => void;
  name: ReactNode;
  detail: ReactNode;
  value: ReactNode;
  valueDetail?: ReactNode;
  /** The value is a debt or a cost. */
  owed?: boolean;
  /** A line under both columns, for what does not fit a comparison. */
  note?: ReactNode;
  disabled?: boolean;
}

/** One choice in a list that is read down its right-hand column. Goes inside `Options`. */
export function Option({
  chosen,
  onChoose,
  name,
  detail,
  value,
  valueDetail,
  owed = false,
  note,
  disabled = false,
}: OptionProps) {
  return (
    <li>
      <button
        type="button"
        aria-pressed={chosen}
        disabled={disabled}
        onClick={onChoose}
        className={`flex w-full items-start gap-3 rounded-2xl px-3 py-1.5 text-left leading-snug transition-colors -outline-offset-2 disabled:cursor-not-allowed ${
          chosen ? 'bg-floor-bank' : 'enabled:hover:bg-floor-step/50'
        }`}
      >
        <Mark chosen={chosen} disabled={disabled} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-3">
            <span className="font-semibold">{name}</span>
            <span className={`shrink-0 text-[17px] font-semibold ${owed ? 'text-primrose' : ''}`}>
              {value}
            </span>
          </span>
          <span className="flex items-baseline justify-between gap-3 text-sm text-lichen-soft">
            <span>{detail}</span>
            {valueDetail && <span className="shrink-0">{valueDetail}</span>}
          </span>
          {note && <span className="mt-0.5 block text-sm">{note}</span>}
        </span>
      </button>
    </li>
  );
}

function Mark({ chosen, disabled }: { chosen: boolean; disabled: boolean }) {
  const ring = chosen
    ? 'border-lichen'
    : disabled
      ? 'border-lichen-soft/50'
      : 'border-foxglove-pale';
  return (
    <span
      aria-hidden="true"
      className={`mt-0.5 grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full border-2 ${ring}`}
    >
      {chosen && <span className="h-2 w-2 rounded-full bg-lichen" />}
    </span>
  );
}

/** The list around `Option`s. Pulled out so the marks line up with the panel's text. */
export function Options({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <div>
      {label && <p className="field-label mb-1">{label}</p>}
      <ul className="-mx-3 space-y-0.5">{children}</ul>
    </div>
  );
}
