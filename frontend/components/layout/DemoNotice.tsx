import { isDemoMode } from '@/lib/demo/wallet';

export function DemoNotice({ className = '' }: { className?: string }) {
  if (!isDemoMode()) return null;
  return (
    <p className={`max-w-[470px] text-sm text-lichen-soft ${className}`}>
      Demo mode. Positions and transactions are simulated. No wallet connected, no real funds.
    </p>
  );
}
