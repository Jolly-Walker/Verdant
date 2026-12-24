import 'server-only';
import { CHAIN_DISPLAY_MAP } from '@/lib/plugins/chains/metadata';
import { fetchWithTimeout } from '@/lib/utils/fetch';
import type { ChainId } from '@/types/shared';

const COINS_API = 'https://coins.llama.fi/prices/current';
const CACHE_TTL_MS = 60 * 1000;

/** USD price per DefiLlama id, such as `coingecko:ethereum`. An unknown id is left out. */
export async function fetchTokenPrices(tokenIds: string[]): Promise<Record<string, number>> {
  if (tokenIds.length === 0) return {};

  const res = await fetchWithTimeout(`${COINS_API}/${encodeURIComponent(tokenIds.join(','))}`, {
    timeout: 10_000,
  });
  if (!res.ok) throw new Error(`Price API error: ${res.status}`);

  const json: { coins?: Record<string, { price?: number }> } = await res.json();
  const prices: Record<string, number> = {};
  for (const [id, { price }] of Object.entries(json.coins ?? {})) {
    if (price !== undefined) prices[id] = price;
  }
  return prices;
}

const priceCache: Record<string, { price: number; fetchedAt: number }> = {};

export async function getEthPrice(): Promise<number> {
  return getNativeAssetPrice('ethereum');
}

export async function getNativeAssetPrice(chain: string): Promise<number> {
  const metadata = CHAIN_DISPLAY_MAP[chain as ChainId];
  if (!metadata) throw new Error(`Unsupported chain: ${chain}`);

  const id = `coingecko:${metadata.coingeckoId}`;
  const cached = priceCache[id];
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) return cached.price;

  const price = (await fetchTokenPrices([id]))[id];
  if (price === undefined) throw new Error(`Failed to fetch price for ${id}`);

  priceCache[id] = { price, fetchedAt: Date.now() };
  return price;
}
