import { chainName } from '@/components/chainName';
import { getProtocolDisplayName } from '@/lib/plugins/protocols/metadata';

export const place = (protocol: string, chain: string): string =>
  `${getProtocolDisplayName(protocol)} on ${chainName(chain)}`;
