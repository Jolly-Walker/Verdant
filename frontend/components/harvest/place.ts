import { chainName } from '@/components/chainName';
import { getProtocolDisplayName } from '@/lib/plugins/protocols/metadata';

const payerName = (source: string): string =>
  source === 'merkl' ? 'Merkl' : getProtocolDisplayName(source);

export const place = (source: string, chain: string): string =>
  `${payerName(source)} on ${chainName(chain)}`;
