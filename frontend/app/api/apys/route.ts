import 'server-only';
import { type NextRequest, NextResponse } from 'next/server';
import { findPoolApyByIds } from '@/lib/data/poolApyLookup';
import { PROTOCOL_REGISTRY } from '@/lib/plugins/protocols';
import { jsonError } from '@/lib/validation/http';
import { chainSchema } from '@/lib/validation/primitives';

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const protocol = searchParams.get('protocol');
  const chainName = searchParams.get('chain');
  const asset = searchParams.get('asset');

  if (!protocol || !chainName || !asset) {
    return jsonError('Missing required params: protocol, chain, asset');
  }

  const parsedChain = chainSchema.safeParse(chainName);
  if (!PROTOCOL_REGISTRY[protocol] || !parsedChain.success) {
    return jsonError('Unknown protocol or chain');
  }
  const chain = parsedChain.data;

  try {
    const result = await findPoolApyByIds(protocol, chain, asset);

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
