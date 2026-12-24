'use client';

import { type HTMLAttributes, useContext, useId, useLayoutEffect, useRef } from 'react';
import { type Planting, SIDES, type Side } from '@/components/moss/geometry';
import { GroundContext } from '@/components/moss/ground';

interface ClearingProps extends Omit<HTMLAttributes<HTMLDivElement>, 'style'> {
  tone?: 'wet' | 'fern';
  bleed?: Side | `${Side} ${Side}` | `${Side} ${Side} ${Side}`;
  bank?: Planting;
  radius?: number;
  flush?: boolean;
}

const NO_BANK: Planting = {};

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
  const bankKey = JSON.stringify(bank);

  useLayoutEffect(() => {
    if (!place || !el.current) return;
    const named = bleed?.split(' ') ?? [];
    return place({
      kind: 'clearing',
      key,
      el: el.current,
      wet,
      bleed: new Set(SIDES.filter((side) => named.includes(side))),
      bank: JSON.parse(bankKey),
      radius,
    });
  }, [place, key, wet, bleed, bankKey, radius]);

  const pad = flush ? '' : place ? 'px-5 py-10 sm:p-12' : 'p-6 sm:p-8';
  return (
    <div ref={el} className={`${pad} ${place || !wet ? '' : 'hollow'} ${className}`} {...rest}>
      {children}
    </div>
  );
}
