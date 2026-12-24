import type { ReactNode } from 'react';

interface FigureProps {
  label: ReactNode;
  children: ReactNode;
  owed?: boolean;
}

export function Figure({ label, children, owed = false }: FigureProps) {
  return (
    <div>
      <dt className="text-[15px] text-lichen-soft">{label}</dt>
      <dd className={`mt-0.5 text-xl font-semibold ${owed ? 'text-primrose' : ''}`}>{children}</dd>
    </div>
  );
}
