import { formatUnits } from 'viem';
import { getTokenDecimals } from '@/constants/tokens';

export function formatUsd(value: number): string {
  const subCent = Math.abs(value) < 0.01 && value !== 0;
  const digits = subCent ? 4 : 2;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

export function formatToken(value: number, decimals: number = 4): string {
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  }).format(value);
}

export function formatAtomicToken(amount: string, symbol: string): string {
  const decimals = getTokenDecimals(symbol);
  if (decimals === undefined || !/^\d+$/.test(amount)) return amount;
  return formatToken(Number(formatUnits(BigInt(amount), decimals)), 6);
}

export function formatCompactToken(value: number, symbol: string): string {
  const digits = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 });
  return `${digits.format(value)} ${symbol}`;
}

export function formatPercent(decimal: number): string {
  return `${(decimal * 100).toFixed(2)}%`;
}

export function truncateAddress(address: string): string {
  if (!address || address.length < 10) return address;
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

export function formatCompactUsd(value: number): string {
  if (value >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(2)}B`;
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(2)}K`;
  return formatUsd(value);
}

export function formatDuration(seconds: number): string {
  if (seconds < 60) return `about ${seconds} seconds`;
  const minutes = Math.round(seconds / 60);
  return `about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
}
