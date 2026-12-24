import type { ChainId } from '@/types/shared';

export type EvmChain = Exclude<ChainId, 'solana'>;

export const EVM_CHAIN_IDS = {
  ethereum: 1,
  arbitrum: 42161,
  base: 8453,
} as const satisfies Record<EvmChain, number>;

export interface ChainDisplayMetadata {
  id: ChainId;
  displayName: string;
  explorerUrl: string;
  family: 'evm' | 'solana';
  nativeCurrency: { symbol: string; decimals: number };
  chainIdOrNetwork: number | string;
  coingeckoId: string;
}

export const CHAIN_DISPLAY_MAP: Record<ChainId, ChainDisplayMetadata> = {
  ethereum: {
    id: 'ethereum',
    displayName: 'Ethereum',
    explorerUrl: 'https://etherscan.io',
    family: 'evm',
    nativeCurrency: { symbol: 'ETH', decimals: 18 },
    chainIdOrNetwork: EVM_CHAIN_IDS.ethereum,
    coingeckoId: 'ethereum',
  },
  arbitrum: {
    id: 'arbitrum',
    displayName: 'Arbitrum One',
    explorerUrl: 'https://arbiscan.io',
    family: 'evm',
    nativeCurrency: { symbol: 'ETH', decimals: 18 },
    chainIdOrNetwork: EVM_CHAIN_IDS.arbitrum,
    coingeckoId: 'ethereum',
  },
  base: {
    id: 'base',
    displayName: 'Base',
    explorerUrl: 'https://basescan.org',
    family: 'evm',
    nativeCurrency: { symbol: 'ETH', decimals: 18 },
    chainIdOrNetwork: EVM_CHAIN_IDS.base,
    coingeckoId: 'ethereum',
  },
  solana: {
    id: 'solana',
    displayName: 'Solana',
    explorerUrl: 'https://explorer.solana.com',
    family: 'solana',
    nativeCurrency: { symbol: 'SOL', decimals: 9 },
    chainIdOrNetwork: 'solana-mainnet',
    coingeckoId: 'solana',
  },
};

/** The EIP-155 chain id, or undefined for a chain that is not EVM. */
export function evmChainId(chain: ChainId): number | undefined {
  const { chainIdOrNetwork } = CHAIN_DISPLAY_MAP[chain];
  return typeof chainIdOrNetwork === 'number' ? chainIdOrNetwork : undefined;
}
