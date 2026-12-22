import type { Position } from '@/types/position';

export interface PortfolioTotals {
  assetsUsd: number;
  /** Outstanding debt as a positive number. */
  debtUsd: number;
  /** Assets minus debt; negative when debt exceeds assets. */
  netUsd: number;
  rewardsUsd: number;
}

export function computePortfolioTotals(positions: readonly Position[]): PortfolioTotals {
  let assetsUsd = 0;
  let debtUsd = 0;
  let rewardsUsd = 0;

  for (const position of positions) {
    if (position.positionType === 'borrow') debtUsd += position.amountUsd;
    else assetsUsd += position.amountUsd;
    for (const reward of position.claimableRewards) rewardsUsd += reward.amountUsd;
  }

  return { assetsUsd, debtUsd, netUsd: assetsUsd - debtUsd, rewardsUsd };
}
