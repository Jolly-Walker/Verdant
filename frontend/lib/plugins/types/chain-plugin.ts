import type { ChainDisplayMetadata } from '../chains/metadata';

/** A chain's name in DefiLlama's feed. */
export type DefillamaChain = 'Ethereum' | 'Arbitrum' | 'Base' | 'Solana';

export interface ChainPlugin extends ChainDisplayMetadata {
  defillamaChain: DefillamaChain;
  estimateGasCostUsd(tx: unknown): Promise<number>;
}
