import type { ChainPlugin } from '../types/chain-plugin';
import { ethGasCostUsd } from './gas';
import { CHAIN_DISPLAY_MAP } from './metadata';

export const ethereumPlugin: ChainPlugin = {
  ...CHAIN_DISPLAY_MAP.ethereum,
  defillamaChain: 'Ethereum',
  estimateGasCostUsd: () => ethGasCostUsd('ethereum', 250_000n),
};
