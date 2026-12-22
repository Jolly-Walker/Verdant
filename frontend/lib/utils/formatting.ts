/**
 * Formatting utilities for USD, token amounts, percentages, and addresses.
 */
import { formatUnits } from 'viem';
import { getTokenDecimals } from '@/constants/tokens';

/**
 * Format a number as USD currency. Sub-cent values keep four decimals so they
 * don't collapse to "$0.00"; both paths go through `Intl` so the sign always
 * lands outside the currency symbol.
 * @example formatUsd(1234.5) => "$1,234.50"
 * @example formatUsd(0.003) => "$0.0030"
 * @example formatUsd(-0.005) => "-$0.0050"
 */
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

/**
 * Format a token amount with appropriate precision.
 * @example formatToken(1234.5678) => "1,234.5678"
 * @example formatToken(0.000001, 6) => "0.000001"
 */
export function formatToken(value: number, decimals: number = 4): string {
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  }).format(value);
}

/**
 * Format an atomic-unit amount string in token units. An amount that is not an
 * integer string, or a token with unknown decimals, is returned unchanged
 * rather than scaled by a guess.
 * @example formatAtomicToken("180000000000", "USDC") => "180,000"
 */
export function formatAtomicToken(amount: string, symbol: string): string {
  const decimals = getTokenDecimals(symbol);
  if (decimals === undefined || !/^\d+$/.test(amount)) return amount;
  return formatToken(Number(formatUnits(BigInt(amount), decimals)), 6);
}

/**
 * Format a decimal as a percentage.
 * @example formatPercent(0.065) => "6.50%"
 * @example formatPercent(0.1234) => "12.34%"
 */
export function formatPercent(decimal: number): string {
  return `${(decimal * 100).toFixed(2)}%`;
}

/**
 * Truncate an Ethereum address for display.
 * @example truncateAddress("0x1234567890abcdef1234567890abcdef12345678") => "0x1234...5678"
 */
export function truncateAddress(address: string): string {
  if (!address || address.length < 10) return address;
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

/**
 * Format a large number with K/M/B suffixes.
 * @example formatCompact(1500000) => "$1.50M"
 */
export function formatCompactUsd(value: number): string {
  if (value >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(2)}B`;
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(2)}K`;
  return formatUsd(value);
}

/**
 * An estimated wait in words.
 * @example formatDuration(30) => "about 30 seconds"
 * @example formatDuration(60) => "about 1 minute"
 */
export function formatDuration(seconds: number): string {
  if (seconds < 60) return `about ${seconds} seconds`;
  const minutes = Math.round(seconds / 60);
  return `about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
}
