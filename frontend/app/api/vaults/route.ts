import 'server-only';
import { type NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { findListedVault } from '@/constants/vaults';
import { fetchMorphoVaultFacts } from '@/lib/data/morphoApi';
import { evmChainId } from '@/lib/plugins/chains/metadata';
import { readListedVaultFacts } from '@/lib/server/listedVaults';
import { jsonError, parseQuery } from '@/lib/validation/http';
import { chainSchema, evmAddressSchema } from '@/lib/validation/primitives';
import type { ChainId } from '@/types/shared';

const QuerySchema = z.object({ chain: chainSchema, address: evmAddressSchema });

async function readFacts(chain: ChainId, address: string) {
  const listed = findListedVault(chain, address);
  if (listed) return readListedVaultFacts(listed);
  const chainId = evmChainId(chain);
  return chainId ? fetchMorphoVaultFacts(address, chainId) : null;
}

export async function GET(request: NextRequest) {
  const parsed = parseQuery(request.nextUrl.searchParams, QuerySchema);
  if (!parsed.ok) return parsed.response;
  const { chain, address } = parsed.data;

  try {
    const facts = await readFacts(chain, address);
    if (!facts) return jsonError('Verdant does not offer this vault.', 404);
    return NextResponse.json(
      { facts },
      { headers: { 'Cache-Control': 's-maxage=300, stale-while-revalidate=900' } },
    );
  } catch (error) {
    console.error('Vault facts error:', error);
    return jsonError('The facts about this vault did not load.', 502);
  }
}
