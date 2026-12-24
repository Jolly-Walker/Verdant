import 'server-only';
import { fetchWithTimeout } from '@/lib/utils/fetch';

const MORPHO_API = 'https://api.morpho.org';
const VAULT_LIST_TTL_MS = 15 * 60 * 1000;
const MAX_PAGES = 5;

async function getMorpho<T>(path: string): Promise<T> {
  const res = await fetchWithTimeout(`${MORPHO_API}${path}`, { timeout: 10_000 });
  if (!res.ok) throw new Error(`Morpho API error: ${res.status} on ${path.split('?')[0]}`);
  return res.json();
}

/** Every row on one chain of a paged list. Throws rather than return part of it. */
async function getAllPages<Row extends { chain_id: number }>(
  path: string,
  chainId: number,
  limit: number,
): Promise<Row[]> {
  const rows: Row[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const query = new URLSearchParams({ chain_ids: String(chainId), limit: String(limit) });
    if (cursor) query.set('cursor', cursor);
    const json = await getMorpho<{ data?: Row[]; cursor?: string | null }>(`${path}?${query}`);
    if (!Array.isArray(json.data)) throw new Error(`Morpho API sent no data on ${path}`);
    rows.push(...json.data.filter((row) => row.chain_id === chainId));
    cursor = json.cursor ?? undefined;
    if (!cursor) return rows;
  }
  throw new Error(`Morpho API list is longer than expected on ${path}`);
}

interface MorphoVaultPosition {
  vaultAddress: string;
  vaultName: string;
  assetAddress: string;
  assetSymbol: string;
  assetDecimals: number;
  /** In the asset's base units. */
  assets: string;
  assetPriceUsd: number | null;
  shares: string;
  /** As a decimal, over the last six hours, after fees and without rewards. */
  apy: number | null;
}

interface PositionRow {
  chain_id: number;
  vault_address: string;
  assets: string;
  shares: string;
}

interface VaultConfig {
  name: string;
  asset: { address: string; symbol: string | null; decimals: number | null };
}

/**
 * A wallet's V1 vault positions on a chain, unlisted vaults included. Throws when any
 * part but a rate does not load, so the user is told instead of shown too little.
 */
export async function fetchMorphoVaultPositions(
  address: string,
  chainId: number,
): Promise<MorphoVaultPosition[]> {
  const rows = await getAllPages<PositionRow>(
    `/v0/vaults-v1/users/${address}/positions`,
    chainId,
    100,
  );
  // Morpho may move a row to a later page between two requests, and so send it twice.
  const held = new Map(
    rows.filter((row) => row.assets !== '0').map((row) => [row.vault_address, row]),
  );

  const prices = new Map<string, Promise<number | null>>();
  const priceOf = (token: string) => {
    const price =
      prices.get(token) ??
      getMorpho<{ data: { price: number | null } }>(`/v0/tokens/${chainId}:${token}/price`).then(
        ({ data }) => data.price,
      );
    prices.set(token, price);
    return price;
  };

  const positions = await Promise.all(
    [...held].map(async ([vaultAddress, row]): Promise<MorphoVaultPosition[]> => {
      const vaultPath = `/v0/vaults-v1/${chainId}:${vaultAddress}`;
      const [{ data: vault }, apy] = await Promise.all([
        getMorpho<{ data: VaultConfig }>(vaultPath),
        getMorpho<{ data: { apy: number | null } }>(`${vaultPath}/apy-averages`).then(
          ({ data }) => data.apy,
          (err) => {
            console.error('[morpho] a vault rate did not load:', err);
            return null;
          },
        ),
      ]);
      const { asset } = vault;
      if (!asset.symbol || asset.decimals === null) {
        console.warn(
          `[morpho] left out vault ${vaultAddress}: its token has no symbol or decimals`,
        );
        return [];
      }
      return [
        {
          vaultAddress,
          vaultName: vault.name || 'Morpho Vault',
          assetAddress: asset.address,
          assetSymbol: asset.symbol,
          assetDecimals: asset.decimals,
          assets: row.assets,
          assetPriceUsd: await priceOf(asset.address),
          shares: row.shares,
          apy,
        },
      ];
    }),
  );
  return positions.flat();
}

interface ListedVaultRow {
  chain_id: number;
  vault_address?: string | null;
  asset_address?: string | null;
  name?: string | null;
  symbol?: string | null;
}

export interface ListedMorphoVault {
  address: string;
  name: string;
  symbol: string;
  /** Address of the token it takes. */
  asset: string;
}

const vaultLists = new Map<number, { vaults: ListedMorphoVault[]; fetchedAt: number }>();

export function resetMorphoVaultCache(): void {
  vaultLists.clear();
}

/**
 * The V1 vaults Morpho lists on a chain. Anyone can create a vault, but not list it.
 * Throws when the list cannot be read in full, since deposits are checked against it.
 */
export async function fetchListedMorphoVaults(chainId: number): Promise<ListedMorphoVault[]> {
  const cached = vaultLists.get(chainId);
  if (cached && Date.now() - cached.fetchedAt < VAULT_LIST_TTL_MS) return cached.vaults;

  const rows = await getAllPages<ListedVaultRow>('/v0/vaults-v1', chainId, 1000);
  const vaults = rows.flatMap(({ vault_address: address, asset_address: asset, name, symbol }) =>
    address && asset ? [{ address, name: name ?? '', symbol: symbol ?? '', asset }] : [],
  );
  vaultLists.set(chainId, { vaults, fetchedAt: Date.now() });
  return vaults;
}
