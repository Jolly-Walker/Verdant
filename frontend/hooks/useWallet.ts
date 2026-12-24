'use client';

import { useWallet as useSolanaWallet } from '@solana/wallet-adapter-react';
import { useEffect, useState } from 'react';
import { useAccount, useDisconnect } from 'wagmi';
import { DEMO_WALLET_ADDRESS, isDemoMode } from '@/lib/demo/wallet';

const DEBUG_KEY = 'verdant_debug';
const SPOOF_ADDRESS = '0x3a6e410eb151673c3746ef073f1b475d10376e72';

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
    enableDebug: () => {},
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

  const [isDebug, setIsDebug] = useState(false);
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    setIsDebug(localStorage.getItem(DEBUG_KEY) === 'true');
    setIsMounted(true);
  }, []);

  const enableDebug = () => {
    localStorage.setItem(DEBUG_KEY, 'true');
    setIsDebug(true);
    window.location.href = '/dashboard';
  };

  const disconnect = () => {
    if (isDebug) {
      localStorage.removeItem(DEBUG_KEY);
      setIsDebug(false);
      window.location.href = '/';
    } else {
      wagmiDisconnect();
      solanaDisconnect();
    }
  };

  const solanaAddress = publicKey?.toBase58();
  const isConnected = isDebug || isEvmConnected || isSolanaConnected;
  const address = isDebug ? SPOOF_ADDRESS : evmAddress || solanaAddress;

  return {
    address,
    evmAddress,
    solanaAddress,
    isConnected,
    isEvmConnected,
    isSolanaConnected,
    isMounted,
    enableDebug,
    disconnect,
  };
}
