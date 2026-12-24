import type { ChainPlugin } from '../types/chain-plugin';
import { ethGasCostUsd } from './gas';
import { CHAIN_DISPLAY_MAP } from './metadata';

export const arbitrumPlugin: ChainPlugin = {
  ...CHAIN_DISPLAY_MAP.arbitrum,
  defillamaChain: 'Arbitrum',
  estimateGasCostUsd: () => ethGasCostUsd('arbitrum', 800_000n),
};
