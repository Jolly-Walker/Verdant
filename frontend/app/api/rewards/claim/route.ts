import 'server-only';
import { type NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { REWARD_SOURCES } from '@/lib/plugins/rewards';
import { serializeUnsignedTx } from '@/lib/sequencer/engine';
import { jsonError, parseJson } from '@/lib/validation/http';
import { chainSchema, evmAddressSchema } from '@/lib/validation/primitives';

const ClaimBodySchema = z.object({
  protocol: z.string().min(1),
  chain: chainSchema,
  address: evmAddressSchema,
});

export async function POST(req: NextRequest) {
  const parsed = await parseJson(req, ClaimBodySchema);
  if (!parsed.ok) return parsed.response;

  const { protocol, chain, address } = parsed.data;

  const plugin = REWARD_SOURCES[protocol];
  if (!plugin) {
    return jsonError(`Unknown protocol: ${protocol}`, 404);
  }

  if (!plugin.rewards) {
    return jsonError(`Protocol ${protocol} does not support reward claiming`);
  }

  if (!plugin.supportedChains.includes(chain)) {
    return jsonError(`Protocol ${protocol} is not supported on ${chain}`);
  }

  try {
    const txs = await plugin.rewards.buildClaimTx({ address, chain });
    return NextResponse.json({ txs: txs.map(serializeUnsignedTx) });
  } catch (err) {
    console.error(`[rewards/claim] buildClaimTx failed for ${protocol} on ${chain}:`, err);
    return jsonError('Failed to build claim transaction. Please try again.', 502);
  }
}
