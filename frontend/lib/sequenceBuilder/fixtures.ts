import type { Position } from '@/types/position';
import type { BridgeId } from '@/types/shared';
import type { DepositDestination } from './types';

export const DEMO_BRIDGE_QUOTES: Record<
  string,
  { bridgeId: BridgeId; label: string; feeUsd: number; timeSeconds: number }[]
> = {
  arbitrum: [
    { bridgeId: 'across', label: 'Across V3', feeUsd: 1.2, timeSeconds: 45 },
    { bridgeId: 'layerzero', label: 'LayerZero CCTP', feeUsd: 0.8, timeSeconds: 120 },
  ],
  base: [
    { bridgeId: 'across', label: 'Across V3', feeUsd: 0.9, timeSeconds: 30 },
    { bridgeId: 'chainlink', label: 'Chainlink CCIP', feeUsd: 1.5, timeSeconds: 900 },
  ],
  ethereum: [
    { bridgeId: 'across', label: 'Across V3', feeUsd: 3.4, timeSeconds: 120 },
    { bridgeId: 'layerzero', label: 'LayerZero CCTP', feeUsd: 2.9, timeSeconds: 180 },
  ],
};

/** Flat gas estimate per transaction, shared by the builder summary and the demo receipt. */
export const SAMPLE_GAS_PER_STEP_USD = 1.3;

export function estimateDemoSwapFee(amountUsd: number): number {
  return Math.min(amountUsd * 0.0004, 20);
}

/** Sample prices for tokens the user holds no position in. */
const SAMPLE_TOKEN_PRICES: Record<string, number> = {
  USDC: 1.0,
  USDT: 1.0,
  WETH: 2500.0,
  ETH: 2500.0,
  WBTC: 65000.0,
  SOL: 140.0,
  LINK: 15.0,
};

const ETH_SYMBOLS = ['ETH', 'WETH'];

/**
 * USD price for a sample swap: the user's own position price, so the swap agrees
 * with the dashboard, else the sample table. ETH and WETH price each other.
 * `null` when neither knows the token, so a caller never invents an amount.
 */
export function estimateDemoTokenPrice(symbol: string, positions: Position[]): number | null {
  const priced = positions.filter((p) => p.priceUsd > 0);
  const held =
    priced.find((p) => p.asset === symbol) ??
    (ETH_SYMBOLS.includes(symbol) ? priced.find((p) => ETH_SYMBOLS.includes(p.asset)) : undefined);
  return held?.priceUsd ?? SAMPLE_TOKEN_PRICES[symbol] ?? null;
}

/**
 * A destination's name without the trailing token ("Aave V3 — USDC" -> "Aave V3").
 * Step labels name the token already, and the demo receipt finds the market a
 * step deposits into by this name.
 */
export function depositTargetName({ displayName, token }: DepositDestination): string {
  const suffix = ` — ${token}`;
  return displayName.endsWith(suffix) ? displayName.slice(0, -suffix.length) : displayName;
}
