import { DEMO_WALLET_ADDRESS, isDemoMode } from '@/lib/demo/wallet';
import { CHAIN_DISPLAY_MAP } from '@/lib/plugins/chains/metadata';
import type { ChainId } from '@/types/shared';

const EVM_ADDRESS = /^0x[a-fA-F0-9]{40}$/;
const SOLANA_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function isValidAddress(address: string, chain?: ChainId): boolean {
  if (isDemoMode() && address === DEMO_WALLET_ADDRESS) return true;
  if (chain === 'solana') return SOLANA_ADDRESS.test(address);
  if (chain) return EVM_ADDRESS.test(address);
  return EVM_ADDRESS.test(address) || SOLANA_ADDRESS.test(address);
}

export function getExplorerTxUrl(chain: ChainId, txHash: string): string {
  return `${CHAIN_DISPLAY_MAP[chain].explorerUrl}/tx/${txHash}`;
}

export function getExplorerAddressUrl(chain: ChainId, address: string): string {
  return `${CHAIN_DISPLAY_MAP[chain].explorerUrl}/address/${address}`;
}

export function getChainDisplayName(chain: ChainId): string {
  return CHAIN_DISPLAY_MAP[chain].displayName;
}

export function getChainId(chain: ChainId): number | string {
  return CHAIN_DISPLAY_MAP[chain].chainIdOrNetwork;
}
