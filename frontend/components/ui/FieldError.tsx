import type { ReactNode } from 'react';
import { AlertIcon } from './AlertIcon';

export function FieldError({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p id={id} role="alert" className="mt-1.5 flex items-start gap-1.5 text-sm font-semibold">
      <AlertIcon kind="error" className="h-[18px] w-[18px] translate-y-px" />
      <span>{children}</span>
    </p>
  );
}
