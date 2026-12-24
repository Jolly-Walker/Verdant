'use client';

import { XIcon } from './XIcon';

interface CloseButtonProps {
  label: string;
  onClick: () => void;
  className?: string;
}

export function CloseButton({ label, onClick, className = '' }: CloseButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl text-lichen transition-colors hover:bg-floor-step ${className}`}
    >
      <XIcon />
    </button>
  );
}
