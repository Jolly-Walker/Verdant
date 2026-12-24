import type { PositionType, RawPosition } from '@/types/shared';

export type { PositionType };

export interface Position extends RawPosition {
  priceUsd: number;
  healthFactor?: number;
  liquidationPrice?: number;
  borrowApy?: number;
  maturityDate?: string;
  fixedApy?: number;
  underlyingAsset?: string;
}
