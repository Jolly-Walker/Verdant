import 'server-only';
import { createPublicClient, http, type PublicClient, type Chain as ViemChain } from 'viem';
import { arbitrum, base, mainnet } from 'viem/chains';
import type { ChainId } from '@/types/shared';
import { getServerEnvOrWarn, type ServerEnv } from './env';

const ALCHEMY_HOSTS: Record<ChainId, string> = {
  ethereum: 'https://eth-mainnet.g.alchemy.com/v2/',
  arbitrum: 'https://arb-mainnet.g.alchemy.com/v2/',
  base: 'https://base-mainnet.g.alchemy.com/v2/',
  solana: 'https://solana-mainnet.g.alchemy.com/v2/',
};

const ALCHEMY_KEY_VARS: Record<ChainId, keyof ServerEnv> = {
  ethereum: 'ALCHEMY_API_KEY_ETHEREUM',
  arbitrum: 'ALCHEMY_API_KEY_ARBITRUM',
  base: 'ALCHEMY_API_KEY_BASE',
  solana: 'ALCHEMY_API_KEY_SOLANA',
};

const VIEM_CHAINS: Partial<Record<ChainId, ViemChain>> = { ethereum: mainnet, arbitrum, base };

const FALLBACK_GAS_PRICE_GWEI: Record<Exclude<ChainId, 'solana'>, number> = {
  ethereum: 25,
  arbitrum: 0.1,
  base: 0.1,
};

export function getRpcUrl(chain: ChainId): string {
  const key = getServerEnvOrWarn(
    ALCHEMY_KEY_VARS[chain],
    `RPC calls for ${chain} will fail with 401`,
  );
  return `${ALCHEMY_HOSTS[chain]}${key ?? ''}`;
}

export function getPublicClient(chain: ChainId): PublicClient {
  const viemChain = VIEM_CHAINS[chain];
  if (!viemChain) throw new Error(`Unsupported EVM chain: ${chain}`);
  return createPublicClient({ chain: viemChain, transport: http(getRpcUrl(chain)) });
}

/** In gwei. */
export async function fetchGasPrice(chain: ChainId): Promise<number> {
  if (chain === 'solana') return 0;

  try {
    const gasPriceWei = await getPublicClient(chain).getGasPrice();
    return Number(gasPriceWei) / 1e9;
  } catch (err) {
    console.warn(`Gas price fetch failed for ${chain}, using fallback:`, err);
    return FALLBACK_GAS_PRICE_GWEI[chain];
  }
}
