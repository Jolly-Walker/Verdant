/** What a move changes in a day, and how long that takes to cover what the move cost. */
export interface Payback {
  /** Negative when the funds earn less after the move. */
  dailyGainUsd: number;
  costUsd: number;
  /** `null` when the move never earns its cost back. */
  days: number | null;
}

export function payback(move: {
  amountUsd: number;
  currentApy: number;
  targetApy: number;
  costUsd: number;
}): Payback {
  const dailyGainUsd = ((move.targetApy - move.currentApy) * move.amountUsd) / 365;
  const { costUsd } = move;
  return { dailyGainUsd, costUsd, days: dailyGainUsd > 0 ? costUsd / dailyGainUsd : null };
}

/**
 * A payback time in words, rounded up so it never promises too soon.
 * @example formatPayback(0.273) => "about 7 hours"
 * @example formatPayback(12.2) => "about 13 days"
 */
export function formatPayback(days: number): string {
  const hours = days * 24;
  if (hours <= 1) return 'under an hour';
  if (hours <= 48) return `about ${Math.ceil(hours)} hours`;
  if (days <= 60) return `about ${Math.ceil(days)} days`;
  if (days <= 730) return `about ${Math.ceil((days * 12) / 365)} months`;
  return `about ${Math.ceil(days / 365)} years`;
}

export const OUTLOOK_MONTHS = [1, 3, 12] as const;

/** How far ahead of staying put the move is after some months, its cost taken off. */
export function gainAfter(months: number, dailyGainUsd: number, costUsd: number): number {
  return (dailyGainUsd * 365 * months) / 12 - costUsd;
}

/**
 * A gain or loss with its sign, in whole dollars once cents stop mattering.
 * @example formatGain(1166.5) => "+$1,167"
 * @example formatGain(-3.5) => "-$3.50"
 */
export function formatGain(usd: number): string {
  const digits = Math.abs(usd) >= 100 ? 0 : 2;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    signDisplay: 'exceptZero',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(usd);
}
