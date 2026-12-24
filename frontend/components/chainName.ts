import { getChainDisplayName } from '@/lib/utils/chains';
import { ALL_CHAINS, type ChainId } from '@/types/shared';

export function isChainId(chain: string): chain is ChainId {
  return ALL_CHAINS.some((c) => c === chain);
}

export const chainName = (chain: string): string =>
  isChainId(chain) ? getChainDisplayName(chain) : chain;
