'use client';

import { XIcon } from './XIcon';

interface CloseButtonProps {
  /** Accessible name — e.g. "Close", "Back to canvas". */
  label: string;
  onClick: () => void;
  className?: string;
}

/**
 * The dismiss affordance shared by `Modal`'s header and any panel that overlays
 * it. 44px hit area, 18px glyph; the icon is decorative, `label` names it.
 */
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
