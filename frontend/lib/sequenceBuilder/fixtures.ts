import type { Position } from '@/types/position';
import type { BridgeId } from '@/types/shared';
import type { DepositDestination } from './types';

export const DEMO_BRIDGE_QUOTES: Record<
  string,
  { bridgeId: BridgeId; label: string; feeUsd: number; timeSeconds: number }[]
> = {
  arbitrum: [
    { bridgeId: 'across', label: 'Across', feeUsd: 1.2, timeSeconds: 45 },
    { bridgeId: 'layerzero', label: 'LayerZero', feeUsd: 0.8, timeSeconds: 120 },
  ],
  base: [
    { bridgeId: 'across', label: 'Across', feeUsd: 0.9, timeSeconds: 30 },
    { bridgeId: 'chainlink', label: 'Chainlink CCIP', feeUsd: 1.5, timeSeconds: 900 },
  ],
  ethereum: [
    { bridgeId: 'across', label: 'Across', feeUsd: 3.4, timeSeconds: 120 },
    { bridgeId: 'layerzero', label: 'LayerZero', feeUsd: 2.9, timeSeconds: 180 },
  ],
};

export const SAMPLE_GAS_PER_STEP_USD = 1.3;

export function estimateDemoSwapFee(amountUsd: number): number {
  return Math.min(amountUsd * 0.0004, 20);
}

const SAMPLE_TOKEN_PRICES: Record<string, number> = {
  USDC: 1.0,
  USDT: 1.0,
  WETH: 2500.0,
  ETH: 2500.0,
  WBTC: 65000.0,
  SOL: 140.0,
  LINK: 15.0,
};

const SAME_PRICE_AS_ETH = ['ETH', 'WETH'];

export function estimateDemoTokenPrice(symbol: string, positions: Position[]): number | null {
  const priced = positions.filter((p) => p.priceUsd > 0);
  const held =
    priced.find((p) => p.asset === symbol) ??
    (SAME_PRICE_AS_ETH.includes(symbol)
      ? priced.find((p) => SAME_PRICE_AS_ETH.includes(p.asset))
      : undefined);
  return held?.priceUsd ?? SAMPLE_TOKEN_PRICES[symbol] ?? null;
}

export function depositTargetName({ displayName, token }: DepositDestination): string {
  const suffix = ` — ${token}`;
  return displayName.endsWith(suffix) ? displayName.slice(0, -suffix.length) : displayName;
}
