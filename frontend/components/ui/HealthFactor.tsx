'use client';

import { useContext, useId, useLayoutEffect, useRef } from 'react';
import { GroundContext } from '@/components/moss/ground';
import { AlertIcon } from './AlertIcon';

/** A position at 1 is liquidated, so that is where the meter starts. */
const BARE = 1;
const FULL = 3;

// Risk thresholds (Aave-style): < 1.2 danger, 1.2–2.0 caution, >= 2.0 healthy.
const DANGER_MAX = 1.2;
const CAUTION_MAX = 2.0;

function classifyZone(value: number) {
  if (value >= CAUTION_MAX) return 'healthy';
  return value >= DANGER_MAX ? 'caution' : 'danger';
}

/** What to print, and the number to place on a scale. Infinity and NaN mean there is no debt. */
function read(value: number, maxScale: number) {
  const finite = Number.isFinite(value);
  const at = finite ? Math.max(value, 0) : maxScale;
  return { text: finite ? at.toFixed(2) : '∞', at, zone: classifyZone(at) };
}

interface HealthMeterProps {
  value: number;
  maxScale?: number;
  /** Sets the size. The dashboard's is `h-12`, an inline one `h-3`. */
  className?: string;
  /** Drawn as a flat bar even on a `MossGround`, which has moss for one meter only. */
  flat?: boolean;
}

/**
 * Moss that thickens the further a position is from liquidation. Real moss
 * inside a `MossGround`, for the one meter a page is about; `HealthFactor` has
 * the small flat one.
 */
export function HealthMeter({
  value,
  maxScale = FULL,
  className = 'h-12',
  flat = false,
}: HealthMeterProps) {
  const ground = useContext(GroundContext);
  const place = flat ? null : ground;
  const el = useRef<HTMLDivElement>(null);
  const key = useId();
  const { text, at, zone } = read(value, maxScale);
  const to = Math.min(1, Math.max(0, (at - BARE) / (maxScale - BARE)));

  useLayoutEffect(() => {
    if (place && el.current) return place(key, { kind: 'meter', el: el.current, to });
  }, [place, key, to]);

  return (
    // biome-ignore lint/a11y/useSemanticElements: the moss is the fill, which a native <meter> cannot show
    <div
      ref={el}
      role="meter"
      aria-label={`Health factor ${text}, ${zone}`}
      aria-valuemin={0}
      aria-valuemax={maxScale}
      aria-valuenow={Number(Math.min(at, maxScale).toFixed(2))}
      className={`min-w-0 overflow-hidden rounded-full ${place ? '' : 'bg-floor-bank'} ${className}`}
    >
      {!place && (
        <div
          className="h-full rounded-full bg-moss transition-[width] duration-300 ease-out"
          style={{ width: `${to * 100}%` }}
        />
      )}
    </div>
  );
}

interface HealthFactorProps {
  /** Aave-style health factor. e.g. 1.05 = near liquidation, 2.5 = safe, Infinity = no debt. */
  value: number;
  /** Optional override for the upper bound of the meter scale (defaults to 3.0). */
  maxScale?: number;
  /** Hide the "Health factor" caption (e.g. when used inline). */
  showLabel?: boolean;
}

/** The compact reading for lists and forms: number and short meter on one line. */
export function HealthFactor({ value, maxScale = FULL, showLabel = true }: HealthFactorProps) {
  const { text, zone } = read(value, maxScale);
  return (
    <div className="flex flex-col items-end gap-1">
      {showLabel && <p className="text-sm text-lichen-soft">Health factor</p>}
      <div className="flex items-center gap-2.5">
        <HealthMeter value={value} maxScale={maxScale} className="h-3 w-24" flat />
        <p
          className={`flex items-center gap-1 text-base font-bold ${zone === 'healthy' ? '' : 'text-primrose'}`}
        >
          {zone === 'danger' && <AlertIcon kind="warning" className="h-4 w-4" />}
          {text}
        </p>
      </div>
    </div>
  );
}
