import type React from 'react';

interface FilterChipProps {
  pressed: boolean;
  onClick: () => void;
  children: React.ReactNode;
}

/** Toggle-style filter chip (`aria-pressed`) shared by the positions and palette filter rows. */
export function FilterChip({ pressed, onClick, children }: FilterChipProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={pressed}
      className={`min-h-[36px] whitespace-nowrap rounded-xl px-4 py-1.5 text-[15px] font-semibold transition-colors [@media(pointer:coarse)]:min-h-[44px] ${
        pressed ? 'bg-lichen text-floor-bank' : 'bg-floor-step text-lichen hover:bg-floor-lift'
      }`}
    >
      {children}
    </button>
  );
}
