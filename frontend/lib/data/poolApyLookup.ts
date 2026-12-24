import { CHAIN_REGISTRY } from '@/lib/plugins/chains';
import { PROTOCOL_REGISTRY } from '@/lib/plugins/protocols';
import type { ChainId, ProtocolId } from '@/types/shared';
import { findPoolApy } from './defillama';

export function findPoolApyByIds(
  protocol: ProtocolId,
  chain: ChainId,
  asset: string,
): ReturnType<typeof findPoolApy> {
  const protocolPlugin = PROTOCOL_REGISTRY[protocol];
  const chainPlugin = CHAIN_REGISTRY[chain];
  if (!protocolPlugin?.defillamaSlug || !chainPlugin) return Promise.resolve(null);
  return findPoolApy(protocolPlugin.defillamaSlug, chainPlugin.defillamaChain, asset);
}
