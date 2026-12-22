'use client';

import { Badge } from '@/components/ui/Badge';
import type { AggregatedReward } from '@/hooks/useRewards';
import { formatUsd } from '@/lib/utils/formatting';

const PROTOCOL_LABELS: Record<string, string> = {
  aave: 'Aave V3',
  morpho: 'Morpho',
  euler: 'Euler',
  pendle: 'Pendle',
};

const CHAIN_LABELS: Record<string, string> = {
  ethereum: 'Ethereum',
  arbitrum: 'Arbitrum',
  base: 'Base',
};

interface RewardsListProps {
  rewards: AggregatedReward[];
  isLoading?: boolean;
}

function RewardRow({ reward }: { reward: AggregatedReward }) {
  const protocolLabel = PROTOCOL_LABELS[reward.protocol] ?? reward.protocol;
  const chainLabel = CHAIN_LABELS[reward.chain] ?? reward.chain;

  return (
    <div className="flex items-center justify-between py-3 px-4 bg-floor-wet border border-floor-step rounded-xl hover:border-lichen-soft/40 transition-all">
      <div className="flex items-center gap-3">
        <div className="flex flex-col gap-1">
          <span className="text-lichen font-semibold text-sm">{reward.token}</span>
          <div className="flex items-center gap-2">
            <Badge variant="default" className="text-sm">
              {protocolLabel}
            </Badge>
            <Badge variant="default" className="text-sm">
              {chainLabel}
            </Badge>
          </div>
        </div>
      </div>
      <div className="text-right">
        <p className="text-lichen font-semibold text-sm">{Number(reward.amount).toFixed(6)}</p>
        <p className="text-lichen-soft text-sm">{formatUsd(reward.amountUsd)}</p>
      </div>
    </div>
  );
}

export function RewardsList({ rewards, isLoading }: RewardsListProps) {
  if (isLoading) {
    return (
      <div className="flex flex-col gap-2">
        {[1, 2, 3].map((i) => (
          <div
            key={i}
            className="h-16 bg-floor-bank/60 border border-floor-step rounded-xl animate-pulse"
          />
        ))}
      </div>
    );
  }

  if (rewards.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-center">
        <div className="text-4xl mb-3">🌱</div>
        <p className="text-lichen-soft text-sm font-medium">No claimable rewards found</p>
        <p className="text-lichen-soft text-sm mt-1">
          Rewards will appear here once your positions start accruing
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {rewards.map((r) => (
        <RewardRow key={`${r.protocol}-${r.chain}-${r.token}`} reward={r} />
      ))}
    </div>
  );
}
