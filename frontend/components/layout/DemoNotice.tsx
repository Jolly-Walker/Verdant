import { isDemoMode } from '@/lib/demo/wallet';

/** Says that nothing here is real. On every page of a demo build, and nowhere else. */
export function DemoNotice({ className = '' }: { className?: string }) {
  if (!isDemoMode()) return null;
  return (
    <p className={`max-w-[470px] text-sm text-lichen-soft ${className}`}>
      Demo mode. Positions and transactions are simulated. No wallet connected, no real funds.
    </p>
  );
}
