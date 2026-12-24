import { type Hex, maxUint256 } from 'viem';
import { SUPPORTED_TOKENS } from '@/constants/tokens';
import { readableAmount, toBaseUnits } from '@/lib/utils/units';
import type { ChainId, TxBuildParams } from '@/types/shared';

export function resolveToken(asset: string, chain: ChainId): { address: Hex; decimals: number } {
  const token = SUPPORTED_TOKENS[asset];
  if (!token) throw new Error(`Token config not found for asset ${asset}`);
  const address = token.addresses[chain];
  if (!address) throw new Error(`Token address not found for asset ${asset} on chain ${chain}`);
  return { address: address as Hex, decimals: token.decimals };
}

export function readAmount({ amount, asset, extraParams }: TxBuildParams, decimals: number) {
  const isMax = amount === 'max';
  const isWei = extraParams?.isWei === true;
  return {
    isMax,
    units: isMax ? maxUint256 : isWei ? BigInt(amount) : toBaseUnits(amount, decimals),
    shown: `${readableAmount(amount, asset, isWei)} ${asset}`,
  };
}
