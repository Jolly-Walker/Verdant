import 'server-only';
import { PROTOCOL_DISPLAY_MAP } from '@/lib/plugins/protocols/metadata';
import { getServerEnv } from '@/lib/server/env';
import type { Position } from '@/types/position';
import type { ChainId, ProtocolId } from '@/types/shared';

export interface ZerionPosition {
  type: 'positions';
  id: string;
  attributes: {
    name: string;
    protocol: string | null;
    position_type: 'wallet' | 'deposit' | 'loan' | 'locked' | 'staked' | 'reward' | 'investment';
    value: number | null;
    quantity: {
      decimals: number;
      float: number;
      numeric: string;
    };
    apy: number | null;
    fungible_info?: {
      symbol: string;
      name: string;
      implementations: Array<{
        chain_id: string;
        address: string | null;
        decimals: number;
      }>;
    };
  };
  relationships: {
    chain: { data: { id: string } };
  };
}

/** Zerion uses the same ids for these. */
const CHAINS: ChainId[] = ['ethereum', 'arbitrum', 'base'];

const ZERION_BASE = 'https://api.zerion.io/v1';

function authHeader(): string {
  const { ZERION_API_KEY: apiKey } = getServerEnv();
  if (!apiKey) throw new Error('ZERION_API_KEY is missing from environment variables');
  return `Basic ${Buffer.from(`${apiKey}:`).toString('base64')}`;
}

/** Zerion leaves out the protocol of some receipt tokens, so their names are read too. */
export function getVerdantProtocol(
  protocol: string | null,
  symbol: string,
  name: string,
): ProtocolId | null {
  const p = (protocol ?? '').toLowerCase();
  const s = symbol.toLowerCase();
  const n = name.toLowerCase();

  const named = Object.values(PROTOCOL_DISPLAY_MAP).find(({ zerionIds }) =>
    zerionIds.some((id) => p.includes(id)),
  );
  if (named) return named.id;

  if (p.includes('aave') || (s.startsWith('a') && n.includes('aave'))) return 'aave';
  if (n.includes('morpho') || s.includes('morpho') || s === 'hyperusdc') return 'morpho';
  if (n.includes('pendle')) return 'pendle';
  if (p.includes('euler') || n.includes('euler')) return 'euler';
  return null;
}

export async function fetchZerionPositions(address: string): Promise<Position[]> {
  const params = new URLSearchParams({
    'filter[chain_ids]': CHAINS.join(','),
    'filter[position_types]': 'wallet,deposited,borrowed,staked',
    currency: 'usd',
  });
  const res = await fetch(`${ZERION_BASE}/wallets/${address}/positions/?${params}`, {
    headers: { Authorization: authHeader(), Accept: 'application/json' },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    console.error('[zerion] refused the request:', await res.text());
    throw new Error(`Zerion API error: ${res.status} ${res.statusText}`);
  }
  const json: { data?: ZerionPosition[] } = await res.json();
  return normaliseZerionPositions(json.data ?? []);
}

const POSITION_TYPES: Partial<
  Record<ZerionPosition['attributes']['position_type'], Position['positionType']>
> = { wallet: 'wallet', loan: 'borrow', staked: 'lp', locked: 'lp' };

export function normaliseZerionPositions(raw: ZerionPosition[]): Position[] {
  return raw.flatMap(({ id, attributes, relationships }): Position[] => {
    const { fungible_info: token, position_type, quantity, value } = attributes;
    const zerionChain = relationships?.chain?.data?.id;
    const chain = CHAINS.find((c) => c === zerionChain);
    if (!chain) return [];

    const asset = token ? token.symbol : attributes.name;
    const protocol =
      getVerdantProtocol(attributes.protocol, asset, token ? token.name : attributes.name || '') ??
      (position_type === 'wallet' ? 'wallet' : null);
    if (!protocol) return [];

    return [
      {
        id,
        protocol,
        chain,
        asset,
        assetAddress:
          token?.implementations?.find((impl) => impl.chain_id === zerionChain)?.address || '',
        amount: quantity?.float ?? 0,
        amountUsd: value ?? 0,
        currentApy: attributes.apy ?? null,
        claimableRewards: [],
        positionType: POSITION_TYPES[position_type] ?? 'supply',
        metadata: {},
        priceUsd: (value ?? 0) / (quantity?.float || 1),
      },
    ];
  });
}
