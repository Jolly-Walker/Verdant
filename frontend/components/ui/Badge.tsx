import type React from 'react';

interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  children: React.ReactNode;
  variant?: 'default' | 'warning' | 'error';
}

const variantStyles = {
  default: 'bg-floor-step text-lichen',
  warning: 'bg-primrose text-primrose-ink',
  error: 'bg-rowan text-lichen',
} as const;

/** A small tag for a state. Prefer words in the sentence where they fit. */
export function Badge({ children, variant = 'default', className = '', ...props }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center rounded-lg px-2.5 py-0.5 text-sm font-semibold ${variantStyles[variant]} ${className}`}
      {...props}
    >
      {children}
    </span>
  );
}
