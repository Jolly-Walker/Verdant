'use client';

import { useWallet as useSolanaWallet } from '@solana/wallet-adapter-react';
import { useEffect, useState } from 'react';
import { useAccount, useDisconnect } from 'wagmi';
import { DEMO_WALLET_ADDRESS, isDemoMode } from '@/lib/demo/wallet';

export const useWallet = isDemoMode() ? useDemoWallet : useRealWallet;

function useDemoWallet() {
  return {
    address: DEMO_WALLET_ADDRESS,
    evmAddress: DEMO_WALLET_ADDRESS,
    solanaAddress: undefined,
    isConnected: true,
    isEvmConnected: true,
    isSolanaConnected: false,
    isMounted: true,
    disconnect: () => {
      window.location.href = '/';
    },
  };
}

function useRealWallet() {
  const { address: evmAddress, isConnected: isEvmConnected } = useAccount();
  const { disconnect: wagmiDisconnect } = useDisconnect();
  const {
    publicKey,
    connected: isSolanaConnected,
    disconnect: solanaDisconnect,
  } = useSolanaWallet();

  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  const disconnect = () => {
    wagmiDisconnect();
    solanaDisconnect();
  };

  const solanaAddress = publicKey?.toBase58();
  const isConnected = isEvmConnected || isSolanaConnected;
  const address = evmAddress || solanaAddress;

  return {
    address,
    evmAddress,
    solanaAddress,
    isConnected,
    isEvmConnected,
    isSolanaConnected,
    isMounted,
    disconnect,
  };
}
