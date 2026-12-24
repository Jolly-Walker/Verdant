export function dailyGain(amountUsd: number, currentApy: number, targetApy: number): number {
  return ((targetApy - currentApy) * amountUsd) / 365;
}

export function breakEvenDays(dailyGainUsd: number, costUsd: number): number | null {
  return dailyGainUsd > 0 ? costUsd / dailyGainUsd : null;
}

export function formatPayback(days: number): string {
  const hours = days * 24;
  if (hours <= 1) return 'under an hour';
  if (hours <= 48) return `about ${Math.ceil(hours)} hours`;
  if (days <= 90) return `about ${Math.ceil(days)} days`;
  if (days <= 1095) return `about ${Math.ceil((days * 12) / 365)} months`;
  return `about ${Math.ceil(days / 365)} years`;
}

export const OUTLOOK_MONTHS = [1, 3, 12] as const;

export function gainAfter(months: number, dailyGainUsd: number, costUsd: number): number {
  return (dailyGainUsd * 365 * months) / 12 - costUsd;
}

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
