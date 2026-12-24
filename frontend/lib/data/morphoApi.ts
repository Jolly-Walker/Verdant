import 'server-only';
/**
 * Morpho Blue GraphQL API client.
 * Docs: https://docs.morpho.org/tools/offchain/api/
 * Endpoint: https://blue-api.morpho.org/graphql
 */
import { fetchWithTimeout } from '@/lib/utils/fetch';

const MORPHO_API = 'https://blue-api.morpho.org/graphql';

export interface MorphoVaultPosition {
  vaultAddress: string;
  vaultName: string;
  assetAddress: string;
  assetSymbol: string;
  assetDecimals: number;
  /** Supplied assets in smallest units (string). */
  assets: string;
  assetsUsd: number | null;
  /** Spot USD price of one whole asset token, or null if unavailable. */
  assetPriceUsd: number | null;
  shares: string;
  /** Vault net supply APY as a decimal (e.g. 0.068), or null if unavailable. */
  netApy: number | null;
}

const USER_POSITIONS_QUERY = `
  query VerdantUserVaultPositions($address: String!, $chainId: Int!) {
    userByAddress(address: $address, chainId: $chainId) {
      vaultPositions {
        shares
        assets
        state {
          assets
          assetsUsd
          shares
        }
        vault {
          address
          name
          asset { address symbol decimals priceUsd }
          state { netApy }
        }
      }
    }
  }
`;

interface RawVaultPosition {
  shares?: string | number;
  assets?: string | number;
  state?: { assets?: string | number; assetsUsd?: number; shares?: string | number };
  vault?: {
    address?: string;
    name?: string;
    asset?: { address?: string; symbol?: string; decimals?: number; priceUsd?: number };
    state?: { netApy?: number };
  };
}

/**
 * Fetches a wallet's MetaMorpho vault supply positions for a chain. Returns an
 * empty array on any error so a Morpho API outage never blocks the dashboard.
 */
export async function fetchMorphoVaultPositions(
  address: string,
  chainId: number,
): Promise<MorphoVaultPosition[]> {
  try {
    const res = await fetchWithTimeout(MORPHO_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: USER_POSITIONS_QUERY,
        variables: { address, chainId },
      }),
      timeout: 10_000,
    });
    if (!res.ok) return [];

    const json = await res.json();
    const raw: RawVaultPosition[] = json?.data?.userByAddress?.vaultPositions ?? [];

    const positions: MorphoVaultPosition[] = [];
    for (const vp of raw) {
      const vault = vp.vault;
      const asset = vault?.asset;
      if (!vault?.address || !asset?.address || !asset.symbol) continue;

      // Prefer the nested state (current values) over the top-level snapshot.
      const assets = String(vp.state?.assets ?? vp.assets ?? '0');
      const shares = String(vp.state?.shares ?? vp.shares ?? '0');

      positions.push({
        vaultAddress: vault.address,
        vaultName: vault.name ?? 'Morpho Vault',
        assetAddress: asset.address,
        assetSymbol: asset.symbol,
        assetDecimals: asset.decimals ?? 18,
        assets,
        assetsUsd: vp.state?.assetsUsd ?? null,
        assetPriceUsd: asset.priceUsd ?? null,
        shares,
        netApy: vault.state?.netApy ?? null,
      });
    }
    return positions;
  } catch {
    return [];
  }
}

const MORPHO_REST_API = 'https://api.morpho.org';
const VAULT_LIST_TTL_MS = 15 * 60 * 1000;
const MAX_VAULT_PAGES = 5;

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

  const vaults: ListedMorphoVault[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_VAULT_PAGES; page++) {
    const query = new URLSearchParams({ chain_ids: String(chainId), limit: '1000' });
    if (cursor) query.set('cursor', cursor);
    const res = await fetchWithTimeout(`${MORPHO_REST_API}/v0/vaults-v1?${query}`, {
      timeout: 10_000,
    });
    if (!res.ok) throw new Error(`Morpho vault list error: ${res.status}`);
    const json: { data?: Record<string, unknown>[]; cursor?: string | null } = await res.json();
    if (!Array.isArray(json.data)) throw new Error('Morpho vault list has no data');

    for (const v of json.data) {
      if (v.chain_id !== chainId || !v.vault_address || !v.asset_address) continue;
      vaults.push({
        address: String(v.vault_address),
        name: String(v.name ?? ''),
        symbol: String(v.symbol ?? ''),
        asset: String(v.asset_address),
      });
    }
    cursor = json.cursor ?? undefined;
    if (!cursor) {
      vaultLists.set(chainId, { vaults, fetchedAt: Date.now() });
      return vaults;
    }
  }
  throw new Error('Morpho vault list is longer than expected');
}
