import { DEFAULT_MIN_USD_THRESHOLD } from '@/constants/settings';
import { getVenueName } from '@/lib/plugins/protocols/metadata';
import { formatUsd } from '@/lib/utils/formatting';
import type { Position, PositionType } from '@/types/position';

export const KINDS = ['wallet', 'supply', 'borrow', 'pendle'] as const;
export type Kind = (typeof KINDS)[number];

export const KIND_LABELS: Record<Kind, string> = {
  wallet: 'Wallet',
  supply: 'Supply',
  borrow: 'Borrow',
  pendle: 'Pendle',
};

const KIND_OF: Record<PositionType, Kind> = {
  wallet: 'wallet',
  supply: 'supply',
  lp: 'supply',
  stake: 'supply',
  farm: 'supply',
  borrow: 'borrow',
  'pendle-pt': 'pendle',
  'pendle-yt': 'pendle',
};

const HELD_AS: Record<Exclude<PositionType, 'wallet'>, string> = {
  supply: 'Supplied to',
  borrow: 'Borrowed from',
  lp: 'In a pool on',
  stake: 'Staked with',
  farm: 'Farming on',
  'pendle-pt': 'Fixed rate on',
  'pendle-yt': 'Yield token on',
};

export const kindOf = (p: Position): Kind => KIND_OF[p.positionType];
export const isDebt = (p: Position) => p.positionType === 'borrow';

export function describe(p: Position): string {
  if (p.positionType === 'wallet') return 'In your wallet';
  return `${HELD_AS[p.positionType]} ${getVenueName(p)}`;
}

export function money(value: number): string {
  return formatUsd(value).replace(/\.00$/, '').replace('-', '\u2212');
}

export const worth = (p: Position) => `${isDebt(p) ? '\u2212' : ''}${money(p.amountUsd)}`;

export const rewardsUsd = (p: Position) =>
  p.claimableRewards.reduce((sum, r) => sum + r.amountUsd, 0);

export const canHarvest = (p: Position) => rewardsUsd(p) >= DEFAULT_MIN_USD_THRESHOLD;

export const canDeleverage = (p: Position) => isDebt(p) && p.healthFactor !== undefined;

export function actionName(p: Position): string {
  if (canDeleverage(p)) return 'De-leverage';
  return { wallet: 'Deposit', supply: 'Sequence', borrow: 'Repay', pendle: 'Exit' }[kindOf(p)];
}

const sameMarket = (a: Position, b: Position) => a.chain === b.chain && a.protocol === b.protocol;

export function collateralFor(debt: Position, positions: readonly Position[]) {
  return positions
    .filter((p) => sameMarket(p, debt) && p.positionType === 'supply')
    .sort((a, b) => b.amountUsd - a.amountUsd)[0];
}

const isCollateral = (p: Position) =>
  p.positionType === 'supply' && p.metadata.isCollateral === true;

export function backingOf(debt: Position, positions: readonly Position[]): Position[] {
  if (!isDebt(debt)) return [];
  return positions.filter((p) => sameMarket(p, debt) && isCollateral(p));
}

export function debtsBackedBy(supply: Position, positions: readonly Position[]): Position[] {
  if (!isCollateral(supply)) return [];
  return positions.filter((p) => sameMarket(p, supply) && isDebt(p));
}

export function riskiestDebt(positions: readonly Position[]): Position | undefined {
  const health = (p: Position) => p.healthFactor ?? Number.POSITIVE_INFINITY;
  return positions
    .filter(isDebt)
    .sort((a, b) =>
      health(a) < health(b) ? -1 : health(a) > health(b) ? 1 : b.amountUsd - a.amountUsd,
    )[0];
}
