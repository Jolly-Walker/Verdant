import type { ReactNode } from 'react';

interface FigureProps {
  label: ReactNode;
  children: ReactNode;
  /** `lg` for the number a page is about. */
  size?: 'md' | 'lg';
  /** Debt, cost or risk. */
  owed?: boolean;
}

/** A number and what it is. Goes inside a `<dl>`. */
export function Figure({ label, children, size = 'md', owed = false }: FigureProps) {
  const value =
    size === 'lg'
      ? 'font-display text-[clamp(2.5rem,9vw,3.75rem)] font-black leading-[1.05] tracking-[-0.015em]'
      : 'mt-0.5 text-xl font-semibold';
  return (
    <div>
      <dt className="text-[15px] text-lichen-soft">{label}</dt>
      <dd className={`${value} ${owed ? 'text-primrose' : ''}`}>{children}</dd>
    </div>
  );
}
