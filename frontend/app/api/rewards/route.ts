import 'server-only';
import { type NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { PROTOCOL_REGISTRY } from '@/lib/plugins/protocols';
import { parseQuery } from '@/lib/validation/http';
import { chainSchema, evmAddressSchema } from '@/lib/validation/primitives';
import type { ChainId, Reward } from '@/types/shared';

const RewardsQuerySchema = z.object({
  address: evmAddressSchema,
  chain: chainSchema.optional(),
});

export interface AggregatedReward extends Reward {
  protocol: string;
  chain: ChainId;
}

export async function GET(req: NextRequest) {
  const parsed = parseQuery(new URL(req.url).searchParams, RewardsQuerySchema);
  if (!parsed.ok) return parsed.response;

  const { address, chain: chainFilter } = parsed.data;

  const rewardPromises: Promise<AggregatedReward[]>[] = [];

  for (const [pluginId, plugin] of Object.entries(PROTOCOL_REGISTRY)) {
    if (!plugin.rewards) continue;

    const chains = plugin.supportedChains.filter((c) =>
      chainFilter ? c === chainFilter : c !== 'solana',
    );
    for (const chain of chains) {
      rewardPromises.push(
        plugin.rewards
          .fetchRewards(address, chain)
          .then((rewards: Reward[]) => rewards.map((r) => ({ ...r, protocol: pluginId, chain })))
          .catch((err) => {
            console.error(`[rewards] Failed to fetch rewards for ${pluginId} on ${chain}:`, err);
            return [];
          }),
      );
    }
  }

  const rewardArrays = await Promise.all(rewardPromises);
  const rewards = rewardArrays.flat();
  const totalUsd = rewards.reduce((sum, r) => sum + r.amountUsd, 0);

  return NextResponse.json(
    { rewards, totalUsd },
    {
      headers: {
        'Cache-Control': 's-maxage=30, stale-while-revalidate=60',
      },
    },
  );
}
