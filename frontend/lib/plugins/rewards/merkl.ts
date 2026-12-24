import 'server-only';
import { encodeFunctionData, type Hex, parseAbi } from 'viem';
import type { ChainId } from '@/types/shared';
import { evmChainId } from '../chains/metadata';
import type { RewardSource } from '../types/protocol-plugin';

/** The same contract on every EVM chain. */
const DISTRIBUTOR = '0x3Ef3D8bA38EBe18DB133cEc108f4D14CE00Dd9Ae';
const DISTRIBUTOR_ABI = parseAbi([
  'function claim(address[] users, address[] tokens, uint256[] totalsEverEarned, bytes32[][] proofs)',
]);

/** One token's rewards, from everything the wallet has earned it on. Amounts are in base units. */
interface MerklReward {
  /** Ever earned, whether claimed or not. */
  amount: string;
  claimed: string;
  token: { address: Hex; symbol: string; decimals: number; price: number | null };
  proofs: Hex[];
}

const unclaimed = ({ amount, claimed }: MerklReward) => BigInt(amount) - BigInt(claimed);

async function fetchUnclaimed(user: string, chainId: number): Promise<MerklReward[]> {
  const res = await fetch(`https://api.merkl.xyz/v4/users/${user}/rewards?chainId=${chainId}`, {
    signal: AbortSignal.timeout(10_000),
    next: { revalidate: 60 },
  });
  if (!res.ok) throw new Error(`Merkl answered ${res.status}`);
  const chains: { rewards: MerklReward[] }[] = await res.json();
  return chains.flatMap(({ rewards }) => rewards).filter((reward) => unclaimed(reward) > 0n);
}

function requireChainId(chain: ChainId): number {
  const chainId = evmChainId(chain);
  if (!chainId) throw new Error(`Merkl rewards not supported on ${chain}`);
  return chainId;
}

export const merklRewards: RewardSource = {
  supportedChains: ['ethereum', 'arbitrum', 'base'],
  rewards: {
    async fetchRewards(address, chain) {
      const rewards = await fetchUnclaimed(address, requireChainId(chain));
      return rewards.map((reward) => {
        const { symbol, decimals, price } = reward.token;
        const amount = Number(unclaimed(reward)) / 10 ** decimals;
        return { token: symbol, amount: amount.toFixed(8), amountUsd: amount * (price ?? 0) };
      });
    },

    async buildClaimTx({ address, chain }) {
      const chainId = requireChainId(chain);
      const rewards = await fetchUnclaimed(address, chainId);
      if (rewards.length === 0) return [];

      return [
        {
          chainId,
          to: DISTRIBUTOR,
          data: encodeFunctionData({
            abi: DISTRIBUTOR_ABI,
            functionName: 'claim',
            args: [
              rewards.map(() => address as Hex),
              rewards.map(({ token }) => token.address),
              rewards.map(({ amount }) => BigInt(amount)),
              rewards.map(({ proofs }) => proofs),
            ],
          }),
          value: 0n,
          description: `Claim Merkl rewards on ${chain}`,
        },
      ];
    },
  },
};
