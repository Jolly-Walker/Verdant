import 'server-only';
import { type NextRequest, NextResponse } from 'next/server';
import { findPoolApyByIds } from '@/lib/data/poolApyLookup';
import { CHAIN_REGISTRY } from '@/lib/plugins/chains';
import { PROTOCOL_REGISTRY } from '@/lib/plugins/protocols';
import { jsonError } from '@/lib/validation/http';
import type { ChainId, ProtocolId } from '@/types/shared';

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const protocol = searchParams.get('protocol');
  const chain = searchParams.get('chain');
  const asset = searchParams.get('asset');

  if (!protocol || !chain || !asset) {
    return jsonError('Missing required params: protocol, chain, asset');
  }

  if (!PROTOCOL_REGISTRY[protocol as ProtocolId] || !CHAIN_REGISTRY[chain as ChainId]) {
    return jsonError('Unknown protocol or chain');
  }

  try {
    const result = await findPoolApyByIds(protocol as ProtocolId, chain as ChainId, asset);

    if (!result) {
      return jsonError(`No APY data found for ${protocol}/${chain}/${asset}`, 404);
    }

    return NextResponse.json(result, {
      headers: {
        'Cache-Control': 's-maxage=300, stale-while-revalidate=600',
      },
    });
  } catch (error) {
    console.error('APY fetch error:', error);
    return jsonError('Failed to fetch APY data', 500);
  }
}
