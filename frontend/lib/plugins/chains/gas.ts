import { getEthPrice } from '@/lib/data/prices';
import { fetchGasPrice } from '@/lib/server/rpc';
import type { ChainId } from '@/types/shared';

export async function ethGasCostUsd(chain: ChainId, gasLimit: bigint): Promise<number> {
  const [gwei, ethPrice] = await Promise.all([fetchGasPrice(chain), getEthPrice()]);
  const costWei = gasLimit * BigInt(Math.floor(gwei * 1e9));
  return (Number(costWei) / 1e18) * ethPrice;
}
