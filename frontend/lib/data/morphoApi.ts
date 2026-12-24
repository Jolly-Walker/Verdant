import 'server-only';
/**
 * Morpho Read API client.
 * Docs: https://docs.morpho.org/openapi.json
 */
import { fetchWithTimeout } from '@/lib/utils/fetch';

const MORPHO_API = 'https://api.morpho.org';
const VAULT_LIST_TTL_MS = 15 * 60 * 1000;
const MAX_PAGES = 5;

type Json = Record<string, unknown>;

/** Throws when the request fails, so that a failure never reads as "nothing there". */
async function getMorpho<T>(path: string): Promise<T> {
  const res = await fetchWithTimeout(`${MORPHO_API}${path}`, { timeout: 10_000 });
  if (!res.ok) throw new Error(`Morpho API error: ${res.status} on ${path.split('?')[0]}`);
  return res.json();
}

/** Every row of a paged list. Throws rather than return part of it. */
async function getAllPages(path: string, chainId: number, limit: number): Promise<Json[]> {
  const rows: Json[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const query = new URLSearchParams({ chain_ids: String(chainId), limit: String(limit) });
    if (cursor) query.set('cursor', cursor);
    const json = await getMorpho<{ data?: Json[]; cursor?: string | null }>(`${path}?${query}`);
    if (!Array.isArray(json.data)) throw new Error(`Morpho API sent no data on ${path}`);
    rows.push(...json.data.filter((row) => row.chain_id === chainId));
    cursor = json.cursor ?? undefined;
    if (!cursor) return rows;
  }
  throw new Error(`Morpho API list is longer than expected on ${path}`);
}

export interface MorphoVaultPosition {
  vaultAddress: string;
  vaultName: string;
  assetAddress: string;
  assetSymbol: string;
  assetDecimals: number;
  /** Supplied assets in smallest units (string). */
  assets: string;
  /** Spot USD price of one whole asset token, or null if Morpho cannot price it. */
  assetPriceUsd: number | null;
  shares: string;
  /**
   * What the vault earned over the last six hours, as a yearly decimal (e.g. 0.068),
   * after fees and without rewards. Null if unavailable.
   */
  apy: number | null;
}

interface VaultConfig {
  name: string;
  asset: { address: string; symbol: string | null; decimals: number | null };
}

/**
 * A wallet's V1 (MetaMorpho) vault positions on a chain, unlisted vaults included.
 * Throws when they cannot be read in full. That includes a price: without one a
 * position counts as $0, and the page leaves those out.
 * Docs: https://docs.morpho.org/api/vaults-v1/list-user-v1-vault-positions/
 */
export async function fetchMorphoVaultPositions(
  address: string,
  chainId: number,
): Promise<MorphoVaultPosition[]> {
  const rows = await getAllPages(`/v0/vaults-v1/users/${address}/positions`, chainId, 100);
  // Pages are not one snapshot, so a row can come twice.
  const held = new Map(
    rows.filter((row) => row.assets !== '0').map((row) => [String(row.vault_address), row]),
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
      // Anyone can make a vault for a broken token, so this must not fail the whole read.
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
          assets: String(row.assets),
          assetPriceUsd: await priceOf(asset.address),
          shares: String(row.shares),
          apy,
        },
      ];
    }),
  );
  return positions.flat();
}

export interface ListedMorphoVault {
  address: string;
  name: string;
  symbol: string;
  /** Address of the token it takes. */
  asset: string;
}

const vaultLists = new Map<number, { vaults: ListedMorphoVault[]; fetchedAt: number }>();

/** Clears the cached vault lists, for tests. */
export function resetMorphoVaultCache(): void {
  vaultLists.clear();
}

/**
 * The V1 vaults Morpho itself lists on a chain. Unlisted ones, which anyone can
 * create, are not in this feed. Throws when it cannot be read in full: a deposit
 * must not go ahead on a guess.
 * Docs: https://docs.morpho.org/api/vaults-v1/list-v1-vaults/
 */
export async function fetchListedMorphoVaults(chainId: number): Promise<ListedMorphoVault[]> {
  const cached = vaultLists.get(chainId);
  if (cached && Date.now() - cached.fetchedAt < VAULT_LIST_TTL_MS) return cached.vaults;

  const rows = await getAllPages('/v0/vaults-v1', chainId, 1000);
  const vaults = rows
    .filter((v) => v.vault_address && v.asset_address)
    .map((v) => ({
      address: String(v.vault_address),
      name: String(v.name ?? ''),
      symbol: String(v.symbol ?? ''),
      asset: String(v.asset_address),
    }));
  vaultLists.set(chainId, { vaults, fetchedAt: Date.now() });
  return vaults;
}
