import { getTokenDecimals } from '@/constants/tokens';
import { formatAtomicToken } from './formatting';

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

/** A float holds 15 decimal digits faithfully. Later ones are noise, or a rounding up of a longer balance. */
function decimalText(amount: number): string {
  const [shortest] = String(Math.abs(amount)).split('e');
  const digits = shortest.replace('.', '').replace(/^0+/, '');
  if (digits.length <= 15) return String(amount);
  const rounded = amount.toExponential(14);
  const cutOff = amount.toExponential(16).replace(/(\.\d{14})\d+/, '$1');
  const isNoise = /0000e/.test(rounded);
  return isNoise ? rounded : cutOff;
}

export function toTokenBaseUnits(amount: string | number, symbol: string): string {
  const decimals = getTokenDecimals(symbol);
  if (decimals === undefined) {
    throw new Error(`Verdant does not know how many decimals ${symbol} has, so it cannot size it.`);
  }
  return toBaseUnits(amount, decimals).toString();
}

export function readableAmount(amount: string, symbol: string, isWei: boolean): string {
  return isWei ? formatAtomicToken(amount, symbol) : amount;
}
