'use client';

import { ConnectButton as RainbowConnectButton } from '@rainbow-me/rainbowkit';
import { isDemoMode } from '@/lib/demo/wallet';
import { SolanaConnectButton } from './SolanaConnectButton';

/** The demo has one fixed wallet, so it gets a label and nothing that opens a real one. */
export function ConnectButton() {
  if (isDemoMode()) {
    return (
      <p className="whitespace-nowrap text-[15px] font-medium text-lichen-soft">Demo wallet</p>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2 [@media(pointer:coarse)]:[&_button]:min-h-[44px]">
      <RainbowConnectButton />
      <SolanaConnectButton />
    </div>
  );
}
