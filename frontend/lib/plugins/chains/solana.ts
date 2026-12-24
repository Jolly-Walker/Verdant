import type { ChainPlugin } from '../types/chain-plugin';
import { CHAIN_DISPLAY_MAP } from './metadata';

const TYPICAL_FEE_USD = 0.001;

export const solanaPlugin: ChainPlugin = {
  ...CHAIN_DISPLAY_MAP.solana,
  defillamaChain: 'Solana',
  estimateGasCostUsd: async () => TYPICAL_FEE_USD,
};
