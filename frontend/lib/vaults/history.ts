import type { VaultHistory } from '@/types/vaultFacts';

const DAY_S = 86_400;
const NEAR_ENOUGH_DAYS = 4;

export interface VaultSample {
  /** In Unix seconds. */
  at: number;
  /** In any unit, if every sample uses the same one. */
  shareValue: number;
  deposits: number;
}

export function summarizeHistory(samples: VaultSample[]): VaultHistory | null {
  const sorted = samples
    .filter((s) => s.shareValue > 0 && s.deposits > 0)
    .sort((a, b) => a.at - b.at);
  const first = sorted.at(0);
  const now = sorted.at(-1);
  if (!first || !now || first === now) return null;

  const daysBefore = (s: VaultSample) => (now.at - s.at) / DAY_S;
  const changeOver = (days: number, field: 'shareValue' | 'deposits') => {
    const distance = (s: VaultSample) => Math.abs(daysBefore(s) - days);
    const past = sorted.reduce((a, b) => (distance(b) < distance(a) ? b : a));
    return distance(past) <= NEAR_ENOUGH_DAYS ? now[field] / past[field] - 1 : null;
  };

  let high = 0;
  let worstFall = 0;
  for (const { shareValue } of sorted) {
    high = Math.max(high, shareValue);
    worstFall = Math.max(worstFall, 1 - shareValue / high);
  }

  return {
    days: Math.round(daysBefore(first)),
    shareValueChange: now.shareValue / first.shareValue - 1,
    shareValueChange30d: changeOver(30, 'shareValue'),
    worstFall,
    depositsChange90d: changeOver(90, 'deposits'),
  };
}
