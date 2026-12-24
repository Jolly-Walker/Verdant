import type { ChainPlugin } from '../types/chain-plugin';
import { ethGasCostUsd } from './gas';
import { CHAIN_DISPLAY_MAP } from './metadata';

export const basePlugin: ChainPlugin = {
  ...CHAIN_DISPLAY_MAP.base,
  defillamaChain: 'Base',
  estimateGasCostUsd: () => ethGasCostUsd('base', 250_000n),
};
