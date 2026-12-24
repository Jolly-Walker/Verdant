import { CHAIN_DISPLAY_MAP } from '@/lib/plugins/chains/metadata';
import { getProtocolDisplayName } from '@/lib/plugins/protocols/metadata';
import { ALL_CHAINS, type ChainId } from '@/types/shared';

/** The history and settings tables keep `chain` as unconstrained text. */
export function isChainId(chain: string): chain is ChainId {
  return ALL_CHAINS.some((c) => c === chain);
}

/** "Euler on Base". */
export function place(protocol: string, chain: string): string {
  const on = isChainId(chain) ? CHAIN_DISPLAY_MAP[chain].displayName : chain;
  const payer = protocol === 'merkl' ? 'Merkl' : getProtocolDisplayName(protocol);
  return `${payer} on ${on}`;
}
