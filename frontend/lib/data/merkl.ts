import 'server-only';
import { evmChainId } from '@/lib/plugins/chains/metadata';
import type { ChainId } from '@/types/shared';

/** The same contract on every EVM chain. */
export const MERKL_DISTRIBUTOR_ADDRESS = '0x3Ef3D8bA38EBe18DB133cEc108f4D14CE00Dd9Ae';

/** One reward token. Amounts are in base units. */
export interface MerklClaim {
  token: string;
  symbol: string;
  decimals: number;
  cumulativeAmount: string;
  claimableAmount: string;
  proof: string[];
}

interface MerklEntry {
  accumulated?: string;
  claimed?: string;
  token?: { symbol: string; decimals: number };
  proof?: string[];
}

export async function fetchMerklClaims(user: string, chain: ChainId): Promise<MerklClaim[]> {
  const chainId = evmChainId(chain);
  if (!chainId) return [];

  try {
    const res = await fetch(`https://api.merkl.xyz/v4/claim?user=${user}&chainId=${chainId}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(30_000),
      next: { revalidate: 60 },
    });
    if (!res.ok) {
      console.warn(`[merkl] API returned ${res.status} for ${user} on ${chain}`);
      return [];
    }

    const entries: Record<string, MerklEntry> | null = await res.json();
    return Object.entries(entries ?? {}).flatMap(([token, entry]) => {
      const cumulative = BigInt(entry.accumulated ?? 0);
      const claimable = cumulative - BigInt(entry.claimed ?? 0);
      if (claimable <= 0n) return [];
      return {
        token,
        symbol: entry.token?.symbol ?? token.slice(0, 6),
        decimals: entry.token?.decimals ?? 18,
        cumulativeAmount: cumulative.toString(),
        claimableAmount: claimable.toString(),
        proof: entry.proof ?? [],
      };
    });
  } catch (err) {
    console.error(`[merkl] Failed to fetch claims for ${user} on ${chain}:`, err);
    return [];
  }
}
