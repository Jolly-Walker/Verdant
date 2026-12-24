import type { ProtocolId, RawPosition } from '@/types/shared';

export interface ProtocolDisplayMetadata {
  id: ProtocolId;
  displayName: string;
  zerionIds: string[];
  /** Why live mode cannot send funds here yet. Such a protocol is never offered or signed. */
  unavailableReason?: string;
}

export const PROTOCOL_DISPLAY_MAP: Record<ProtocolId, ProtocolDisplayMetadata> = {
  aave: {
    id: 'aave',
    displayName: 'Aave V3',
    zerionIds: ['aave-v3'],
  },
  morpho: {
    id: 'morpho',
    displayName: 'Morpho',
    zerionIds: ['morpho', 'morpho-blue'],
  },
  pendle: {
    id: 'pendle',
    displayName: 'Pendle',
    zerionIds: ['pendle'],
  },
  euler: {
    id: 'euler',
    displayName: 'Euler',
    zerionIds: ['euler-v2'],
    unavailableReason:
      'Euler has many vaults for each token, and Verdant cannot yet confirm which one a market is.',
  },
  erc4626: {
    id: 'erc4626',
    displayName: 'Vault',
    // Vaults are read from the chain. Zerion reports each under its own protocol.
    zerionIds: [],
  },
};

/** Falls back to the id itself for a protocol without metadata (`wallet`, an unknown fetcher). */
export function getProtocolDisplayName(protocol: ProtocolId): string {
  return PROTOCOL_DISPLAY_MAP[protocol]?.displayName ?? protocol;
}

/** Where a position is held: the vault's own name for one of the listed vaults, else the protocol. */
export function getVenueName({
  protocol,
  metadata,
}: Pick<RawPosition, 'protocol' | 'metadata'>): string {
  return protocol === 'erc4626' && typeof metadata.vaultName === 'string'
    ? metadata.vaultName
    : getProtocolDisplayName(protocol);
}
