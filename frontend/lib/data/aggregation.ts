import 'server-only';
import type { RawPosition } from '@/types/shared';

const marketKey = (pos: RawPosition) =>
  `${pos.protocol}-${pos.chain}-${(pos.assetAddress || pos.asset).toLowerCase()}-${pos.positionType}`;

const vaultOf = ({ metadata }: RawPosition) =>
  typeof metadata?.vaultAddress === 'string' ? metadata.vaultAddress.toLowerCase() : '';

/**
 * Deduplicates positions, preferring those from protocol-specific SDKs over Zerion.
 * Currently, positions from Zerion have protocol IDs like 'aave', 'morpho', etc.
 * Positions from Solana token balances have protocol ID 'wallet'.
 */
export function deduplicatePositions<T extends RawPosition>(positions: T[]): T[] {
  const seen = new Map<string, T>();

  // Zerion does not say which vault it means, and may list the vault's shares as a
  // token in the wallet. Both are the same money as the position read from the vault.
  const inVaults = positions.filter(vaultOf);
  const namedMarkets = new Set(inVaults.map(marketKey));
  const vaults = new Set(inVaults.map((p) => `${p.chain}-${vaultOf(p)}`));

  for (const pos of positions) {
    // Construct a unique key for the position
    // protocol + chain + assetAddress + positionType
    // + the vault, for a protocol with many vaults per token
    const market = marketKey(pos);
    const vault = vaultOf(pos);
    if (!vault && namedMarkets.has(market)) continue;
    if (
      pos.positionType === 'wallet' &&
      vaults.has(`${pos.chain}-${pos.assetAddress.toLowerCase()}`)
    ) {
      continue;
    }
    const key = `${market}-${vault}`;

    const existing = seen.get(key);
    if (!existing) {
      seen.set(key, pos);
      continue;
    }

    // Heuristic: prefer enriched positions
    // Positions from Zerion have a priceUsd calculated from value/quantity.
    // Future protocol SDK positions will likely have more metadata.
    // For now, if one has more metadata or specific flags, we could prefer it.
    // If they are both from the same source (e.g. Zerion), we just keep the first one.

    // In the future, we might check a 'source' field.
    // For now, just keep the one that might have more data.
    if (Object.keys(pos.metadata || {}).length > Object.keys(existing.metadata || {}).length) {
      seen.set(key, pos);
    }
  }

  return Array.from(seen.values());
}
