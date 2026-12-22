'use client';

import { ConnectButton as RainbowConnectButton } from '@rainbow-me/rainbowkit';
import { Badge } from '@/components/ui/Badge';
import { isDemoMode } from '@/lib/demo/wallet';
import { SolanaConnectButton } from './SolanaConnectButton';

/** The demo has one fixed wallet, so it gets a label and nothing that opens a real one. */
export function ConnectButton() {
  if (isDemoMode()) {
    return <Badge className="w-fit whitespace-nowrap py-1">Demo wallet</Badge>;
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <RainbowConnectButton />
      <SolanaConnectButton />
    </div>
  );
}
