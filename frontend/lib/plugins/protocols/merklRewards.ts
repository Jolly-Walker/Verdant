import 'server-only';
import { encodeFunctionData, type Hex, parseAbi } from 'viem';
import { fetchMerklClaims, MERKL_DISTRIBUTOR_ADDRESS } from '@/lib/data/merkl';
import type { ChainId } from '@/types/shared';
import { evmChainId } from '../chains/metadata';
import type { RewardFetcher } from '../types/protocol-plugin';

const DISTRIBUTOR_ABI = parseAbi([
  'function claim(address[] users, address[] tokens, uint256[] amounts, bytes32[][] proofs)',
]);

/** By lower-case token address. A token without a price is missing. */
async function fetchPrices(tokens: string[], chain: ChainId): Promise<Record<string, number>> {
  const ids = tokens.map((token) => `${chain}:${token.toLowerCase()}`).join(',');
  try {
    const res = await fetch(`https://coins.llama.fi/prices/current/${ids}`, {
      next: { revalidate: 120 },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return {};
    const { coins = {} }: { coins?: Record<string, { price: number }> } = await res.json();
    return Object.fromEntries(
      Object.entries(coins).map(([id, { price }]) => [id.split(':')[1].toLowerCase(), price]),
    );
  } catch {
    return {};
  }
}

/** Rewards for a protocol that pays them out through Merkl. */
export function merklRewards(protocolName: string): RewardFetcher {
  return {
    async fetchRewards(address, chain) {
      const claims = await fetchMerklClaims(address, chain);
      if (claims.length === 0) return [];

      const prices = await fetchPrices(
        claims.map((claim) => claim.token),
        chain,
      );
      return claims.map((claim) => {
        const amount = Number(claim.claimableAmount) / 10 ** claim.decimals;
        return {
          token: claim.symbol,
          amount: amount.toFixed(8),
          amountUsd: amount * (prices[claim.token.toLowerCase()] ?? 0),
        };
      });
    },

    async buildClaimTx({ address, chain }) {
      const chainId = evmChainId(chain);
      if (!chainId) throw new Error(`${protocolName} rewards not supported on ${chain}`);

      const claims = await fetchMerklClaims(address, chain);
      if (claims.length === 0) return [];

      return [
        {
          chainId,
          to: MERKL_DISTRIBUTOR_ADDRESS,
          data: encodeFunctionData({
            abi: DISTRIBUTOR_ABI,
            functionName: 'claim',
            args: [
              claims.map(() => address as Hex),
              claims.map((claim) => claim.token as Hex),
              claims.map((claim) => BigInt(claim.claimableAmount)),
              claims.map((claim) => claim.proof as Hex[]),
            ],
          }),
          value: 0n,
          description: `Claim ${protocolName} rewards on ${chain}`,
        },
      ];
    },
  };
}
