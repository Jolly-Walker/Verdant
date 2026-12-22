'use client';

import { motion, useReducedMotion } from 'framer-motion';

/** A tick, drawn as it arrives. The words beside it say what is done. */
export function DoneMark({ size = 24 }: { size?: number }) {
  const still = useReducedMotion() ?? false;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0 stroke-lichen"
    >
      <motion.path
        d="M4.5 12.8l4.7 4.7L19.5 6.8"
        strokeWidth={3}
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={still ? false : { pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 0.4, ease: 'easeOut' }}
      />
    </svg>
  );
}
