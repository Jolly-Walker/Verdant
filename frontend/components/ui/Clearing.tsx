'use client';

import { type HTMLAttributes, useContext, useId, useLayoutEffect, useRef } from 'react';
import type { Planting, Side } from '@/components/moss/geometry';
import { GroundContext } from '@/components/moss/ground';

interface ClearingProps extends Omit<HTMLAttributes<HTMLDivElement>, 'style'> {
  /** `wet` is a hollow, for one thing to look at. `fern` only keeps moss off, for text near an edge. */
  tone?: 'wet' | 'fern';
  /** Sides that run off the edge of the page. */
  bleed?: Side | `${Side} ${Side}` | `${Side} ${Side} ${Side}`;
  /** Moss against this clearing: px thick along a side, px out from a corner. */
  bank?: Planting;
  /** Corner radius in px. */
  radius?: number;
  /** Drop the padding. Text must still stay 40px clear of any mossy edge. */
  flush?: boolean;
}

const NO_BANK: Planting = {};

/**
 * Calm ground for content. Inside a `MossGround` it shapes the forest floor
 * where it stands; anywhere else a wet one is drawn as a plain hollow. Never put
 * a wet one inside another.
 */
export function Clearing({
  tone = 'wet',
  bleed,
  bank = NO_BANK,
  radius = 74,
  flush = false,
  className = '',
  children,
  ...rest
}: ClearingProps) {
  const place = useContext(GroundContext);
  const el = useRef<HTMLDivElement>(null);
  const key = useId();
  const wet = tone === 'wet';
  // Callers write `bank` inline, so it is read by value.
  const banked = JSON.stringify(bank);

  useLayoutEffect(() => {
    if (!place || !el.current) return;
    // `bleed` is typed as a list of Sides; split it back into them.
    const sides = new Set((bleed?.split(' ') ?? []) as Side[]);
    const shape = { el: el.current, wet, bleed: sides, bank: JSON.parse(banked), radius };
    return place(key, { kind: 'clearing', ...shape });
  }, [place, key, wet, bleed, banked, radius]);

  const pad = flush ? '' : place ? 'px-5 py-10 sm:p-12' : 'p-6 sm:p-8';
  return (
    <div ref={el} className={`${pad} ${place || !wet ? '' : 'hollow'} ${className}`} {...rest}>
      {children}
    </div>
  );
}
