import 'server-only';
import { zeroAddress } from 'viem';
import { SUPPORTED_TOKENS } from '@/constants/tokens';
import { fetchWithTimeout } from '@/lib/utils/fetch';
import { truncateAddress } from '@/lib/utils/formatting';
import { summarizeHistory, type VaultSample } from '@/lib/vaults/history';
import type { VaultFacts } from '@/types/vaultFacts';

const MORPHO_API = 'https://api.morpho.org';
const VAULT_LIST_TTL_MS = 15 * 60 * 1000;
const MAX_PAGES = 5;
const WAD = 1e18;
const MOST_COLLATERALS = 5;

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
  curator?: string | null;
  owner?: string | null;
  performance_fee_wad?: string | null;
  creation_timestamp?: number | null;
}

export interface ListedMorphoVault {
  address: string;
  name: string;
  symbol: string;
  /** Address of the token it takes. */
  asset: string;
  /** Address of its curator, or of its owner when it has none. */
  runBy?: string;
  fee?: number;
  /** In Unix seconds. */
  openedAt?: number;
}

type VaultVersion = 'v1' | 'v2';

const vaultLists = new Map<string, { vaults: ListedMorphoVault[]; fetchedAt: number }>();

export function resetMorphoVaultCache(): void {
  vaultLists.clear();
}

/**
 * The V1 vaults Morpho lists on a chain. Anyone can create a vault, but not list it.
 * Throws when the list cannot be read in full, since deposits are checked against it.
 */
export function fetchListedMorphoVaults(chainId: number): Promise<ListedMorphoVault[]> {
  return fetchVaultList('v1', chainId);
}

/** The V2 vaults Morpho lists on a chain. Verdant cannot deposit into these. */
export function fetchListedMorphoV2Vaults(chainId: number): Promise<ListedMorphoVault[]> {
  return fetchVaultList('v2', chainId);
}

async function fetchVaultList(
  version: VaultVersion,
  chainId: number,
): Promise<ListedMorphoVault[]> {
  const cacheKey = `${version}:${chainId}`;
  const cached = vaultLists.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < VAULT_LIST_TTL_MS) return cached.vaults;

  const rows = await getAllPages<ListedVaultRow>(`/v0/vaults-${version}`, chainId, 1000);
  const vaults = rows.flatMap((row): ListedMorphoVault[] => {
    const { vault_address: address, asset_address: asset, curator, owner } = row;
    if (!address || !asset) return [];
    return [
      {
        address,
        asset,
        name: row.name?.trim() ?? '',
        symbol: row.symbol ?? '',
        runBy: (curator && curator !== zeroAddress ? curator : owner) ?? undefined,
        fee: row.performance_fee_wad ? Number(row.performance_fee_wad) / WAD : undefined,
        openedAt: row.creation_timestamp ?? undefined,
      },
    ];
  });
  vaultLists.set(cacheKey, { vaults, fetchedAt: Date.now() });
  return vaults;
}

interface StateRow {
  timestamp: number;
  total_assets: string;
  share_price_ray: string;
}

interface MarketRow {
  market_id: string;
  collateral_token: string | null;
}

/** What Morpho publishes about a vault it lists, or null for any other vault. */
export async function fetchMorphoVaultFacts(
  address: string,
  chainId: number,
): Promise<VaultFacts | null> {
  const listed = await fetchListedMorphoVaults(chainId);
  const vault = listed.find((v) => v.address.toLowerCase() === address.toLowerCase());
  const token =
    vault &&
    Object.values(SUPPORTED_TOKENS).find((t) =>
      Object.values(t.addresses).some((a) => a?.toLowerCase() === vault.asset.toLowerCase()),
    );
  if (!vault || !token) return null;

  const path = `/v0/vaults-v1/${chainId}:${vault.address}`;
  const historyOver = (lookback: string) =>
    getMorpho<{ data: StateRow[] }>(`${path}/state/history?lookback=${lookback}`);
  const [{ data: state }, quarter, year, lentAgainst, runBy] = await Promise.all([
    getMorpho<{ data: { total_assets: string; withdrawable_assets: string } }>(`${path}/state`),
    historyOver('ninety_days'),
    historyOver('one_year'),
    fetchLentAgainst(path, chainId),
    vault.runBy && nameCurator(vault.runBy, chainId),
  ]);

  const inTokens = (units: string) => Number(units) / 10 ** token.decimals;
  return {
    source: 'Morpho',
    token: token.symbol,
    deposits: inTokens(state.total_assets),
    history: summarizeHistory(
      [...quarter.data, ...year.data].map(
        (row): VaultSample => ({
          at: row.timestamp,
          shareValue: Number(row.share_price_ray),
          deposits: Number(row.total_assets),
        }),
      ),
    ),
    withdrawals: { kind: 'available', amount: inTokens(state.withdrawable_assets) },
    lentAgainst,
    runBy,
    fee: vault.fee,
    openedAt: vault.openedAt,
  };
}

async function fetchLentAgainst(
  vaultPath: string,
  chainId: number,
): Promise<VaultFacts['lentAgainst']> {
  const { data } = await getMorpho<{
    data: { allocations: { market_id: string; supply_assets: string }[] };
  }>(`${vaultPath}/allocations`);
  const used = data.allocations.filter((a) => Number(a.supply_assets) > 0);
  const total = used.reduce((sum, a) => sum + Number(a.supply_assets), 0);
  if (total === 0) return [];

  const query = new URLSearchParams({
    market_selectors: used.map((a) => `${chainId}:${a.market_id}`).join(','),
    limit: '1000',
  });
  const markets = await getMorpho<{ data: MarketRow[] }>(`/v0/blue/markets?${query}`);
  const collateralOf = new Map(markets.data.map((m) => [m.market_id, m.collateral_token]));

  const shares = new Map<string, number>();
  for (const { market_id, supply_assets } of used) {
    const collateral = collateralOf.get(market_id);
    if (collateral === undefined) throw new Error(`Morpho API left out market ${market_id}`);
    const key = collateral ?? zeroAddress;
    shares.set(key, (shares.get(key) ?? 0) + Number(supply_assets) / total);
  }
  const largest = [...shares].sort((a, b) => b[1] - a[1]).slice(0, MOST_COLLATERALS);
  return Promise.all(
    largest.map(async ([token, share]) => ({
      collateral: token === zeroAddress ? null : await nameToken(token, chainId),
      share,
    })),
  );
}

async function nameToken(address: string, chainId: number): Promise<string> {
  const token = await getMorpho<{ data: { symbol: string | null } }>(
    `/v0/tokens/${chainId}:${address}`,
  ).catch((err) => {
    console.error('[morpho] a token name did not load:', err);
    return null;
  });
  return token?.data.symbol || truncateAddress(address);
}

async function nameCurator(address: string, chainId: number): Promise<string> {
  const known = await getMorpho<{
    data: { name: string; addresses: { chain_id: number; curator_address: string }[] }[];
  }>('/v0/curators?limit=1000').catch((err) => {
    console.error('[morpho] the curator names did not load:', err);
    return { data: [] };
  });
  const curator = known.data.find((c) =>
    c.addresses.some(
      (a) => a.chain_id === chainId && a.curator_address.toLowerCase() === address.toLowerCase(),
    ),
  );
  return curator?.name ?? truncateAddress(address);
}
