import 'server-only';
import type { RawPosition } from '@/types/shared';

const marketKey = (pos: RawPosition) =>
  `${pos.protocol}-${pos.chain}-${(pos.assetAddress || pos.asset).toLowerCase()}-${pos.positionType}`;

const vaultOf = ({ metadata }: RawPosition) =>
  typeof metadata?.vaultAddress === 'string' ? metadata.vaultAddress.toLowerCase() : '';

const detailOf = ({ metadata }: RawPosition) => Object.keys(metadata ?? {}).length;

/**
 * Keeps one position for money that two sources report. Zerion does not say which vault it
 * means, and may also list the vault's shares as a token in the wallet.
 */
export function deduplicatePositions<T extends RawPosition>(positions: T[]): T[] {
  const inVaults = positions.filter(vaultOf);
  const marketsReadByVault = new Set(inVaults.map(marketKey));
  const vaults = new Set(inVaults.map((p) => `${p.chain}-${vaultOf(p)}`));

  const kept = new Map<string, T>();
  for (const position of positions) {
    const market = marketKey(position);
    const vault = vaultOf(position);
    if (!vault && marketsReadByVault.has(market)) continue;

    const isVaultShare =
      position.positionType === 'wallet' &&
      vaults.has(`${position.chain}-${position.assetAddress.toLowerCase()}`);
    if (isVaultShare) continue;

    const key = `${market}-${vault}`;
    const existing = kept.get(key);
    if (!existing || detailOf(position) > detailOf(existing)) kept.set(key, position);
  }
  return [...kept.values()];
}
