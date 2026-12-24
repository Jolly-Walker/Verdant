import { getTokenDecimals } from '@/constants/tokens';
import { formatAtomicToken } from './formatting';

/**
 * Converts token units ("1.5") to base units (1500000n for USDC) without going
 * through a float. Digits the token cannot hold are dropped, never rounded up:
 * an amount must not grow past what the user typed or holds.
 */
export function toBaseUnits(amount: string | number, decimals: number): bigint {
  const text = typeof amount === 'number' ? decimalText(amount) : amount.trim();
  const match = /^(\d*)\.?(\d*)(?:e([+-]?\d+))?$/i.exec(text);
  const digits = match ? match[1] + match[2] : '';
  if (!match || !digits) throw new Error(`"${amount}" is not a token amount.`);
  const scale = match[2].length - Number(match[3] ?? 0);
  return scale <= decimals
    ? BigInt(digits) * 10n ** BigInt(decimals - scale)
    : BigInt(digits) / 10n ** BigInt(scale - decimals);
}

/**
 * A float holds 15 decimal digits faithfully. Digits past those are either noise,
 * so that 42003.4 - 3.4 is 42000, or the rounding of a longer balance, which may
 * be above what is held and is cut off.
 */
function decimalText(amount: number): string {
  const [shortest] = String(Math.abs(amount)).split('e');
  if (shortest.replace('.', '').replace(/^0+/, '').length <= 15) return String(amount);
  const rounded = amount.toExponential(14);
  return /0000e/.test(rounded) ? rounded : amount.toExponential(16).replace(/(\.\d{14})\d+/, '$1');
}

/** `toBaseUnits` for a token by symbol, as a string. Refuses a token whose decimals are unknown. */
export function toTokenBaseUnits(amount: string | number, symbol: string): string {
  const decimals = getTokenDecimals(symbol);
  if (decimals === undefined) {
    throw new Error(`Verdant does not know how many decimals ${symbol} has, so it cannot size it.`);
  }
  return toBaseUnits(amount, decimals).toString();
}

/** A build amount as people read it, whichever unit it came in. */
export function readableAmount(amount: string, symbol: string, isWei: boolean): string {
  return isWei ? formatAtomicToken(amount, symbol) : amount;
}
