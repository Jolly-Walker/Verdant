import 'server-only';
import { encodeFunctionData, parseAbi } from 'viem';
import { SUPPORTED_TOKENS } from '@/constants/tokens';
import { findPoolApy } from '@/lib/data/defillama';
import { fetchMerklClaims, MERKL_DISTRIBUTOR_ADDRESS } from '@/lib/data/merkl';
import { fetchTokenPrices } from '@/lib/data/prices';
import { CHAIN_REGISTRY } from '@/lib/plugins/chains';
import { getPublicClient } from '@/lib/server/rpc';
import { readableAmount, toBaseUnits } from '@/lib/utils/units';
import type { ChainId, RawPosition, Reward, TxBuildParams, UnsignedTx } from '@/types/shared';
import type { ClaimParams, ProtocolPlugin, RewardFetcher } from '../types/protocol-plugin';
import { PROTOCOL_DISPLAY_MAP } from './metadata';

const EULER_VAULT_ABI = parseAbi([
  'function deposit(uint256 assets, address receiver) returns (uint256)',
  'function withdraw(uint256 assets, address receiver, address owner) returns (uint256)',
  'function redeem(uint256 shares, address receiver, address owner) returns (uint256)',
  'function borrow(uint256 amount, address receiver)',
  'function repay(uint256 amount, address receiver)',
  'function balanceOf(address account) view returns (uint256)',
  'function asset() view returns (address)',
  'function debtOf(address account) view returns (uint256)',
  'function convertToAssets(uint256 shares) view returns (uint256)',
]);

const ERC20_ABI = parseAbi([
  'function balanceOf(address owner) view returns (uint256)',
  'function decimals() view returns (uint8)',
  'function approve(address spender, uint256 amount) returns (bool)',
]);

/**
 * Vault per token symbol on Ethereum. Empty on purpose: nothing Euler publishes says
 * which of a token's vaults is meant, and a deposit to a wrong address is lost. Fill it
 * only from a source that names the vault, then drop `unavailableReason`.
 */
export const EULER_CURATED_VAULTS: Record<string, string> = {};

/**
 * Merkl Distributor ABI for claiming Euler incentive rewards.
 * Source: https://docs.merkl.xyz/merkl-mechanisms/distributor
 */
const MERKL_DISTRIBUTOR_ABI = parseAbi([
  'function claim(address[] users, address[] tokens, uint256[] amounts, bytes32[][] proofs) external',
]);

const DEFILLAMA_SLUG = 'euler-v2';

const EVM_CHAIN_IDS: Record<string, number> = {
  ethereum: 1,
  arbitrum: 42161,
  base: 8453,
};

export const eulerPlugin: ProtocolPlugin = {
  id: 'euler',
  displayName: 'Euler',
  supportedChains: ['ethereum'],
  supportedPositionTypes: ['supply', 'borrow'],
  defillamaSlug: DEFILLAMA_SLUG,
  unavailableReason: PROTOCOL_DISPLAY_MAP.euler.unavailableReason,
  addresses: {
    ethereum: { poolAddress: '0x0C9a3dd6b8F28529d72d7f9cE918D493519EE383' }, // EVC address
  },
  fetcher: {
    fetchPositions: async (address: string, chain: ChainId): Promise<RawPosition[]> => {
      if (chain !== 'ethereum') return [];

      const client = getPublicClient(chain);
      const positions: RawPosition[] = [];

      try {
        const tokensToQuery = Object.values(SUPPORTED_TOKENS).filter(
          (t) => t.addresses[chain] && EULER_CURATED_VAULTS[t.symbol],
        );

        // Fetch prices in parallel
        const priceIds = tokensToQuery.map((t) => `coingecko:${t.coingeckoId}`);
        const priceMap = await fetchTokenPrices(priceIds).catch(
          () => ({}) as Record<string, number>,
        );

        const promises = tokensToQuery.map(async (token) => {
          const vaultAddress = EULER_CURATED_VAULTS[token.symbol];
          const tokenPositions: RawPosition[] = [];
          const price = priceMap[`coingecko:${token.coingeckoId}`] || 0;

          // Real APYs from Defillama (the app's canonical yield source), with a
          // safe fallback to 0 if the pool can't be matched. Uses its own slug
          // directly (not the shared `findPoolApyByIds`) — euler is inside the
          // PROTOCOL_REGISTRY graph, so importing that helper would be circular.
          const poolData = await findPoolApy(
            DEFILLAMA_SLUG,
            CHAIN_REGISTRY[chain].defillamaChain,
            token.symbol,
          ).catch(() => null);
          const supplyApy = poolData?.apy ?? 0;
          const borrowApy = poolData?.borrowApyDecimal ?? 0;

          try {
            // 1. Check supply balance (balanceOf on vault shares)
            const shares = (await client.readContract({
              address: vaultAddress as `0x${string}`,
              abi: EULER_VAULT_ABI,
              functionName: 'balanceOf',
              args: [address as `0x${string}`],
            })) as bigint;

            if (shares > 0n) {
              const assets = (await client.readContract({
                address: vaultAddress as `0x${string}`,
                abi: EULER_VAULT_ABI,
                functionName: 'convertToAssets',
                args: [shares],
              })) as bigint;

              const amount = Number(assets) / 10 ** token.decimals;
              tokenPositions.push({
                id: `euler-supply-${chain}-${token.symbol}`,
                protocol: 'euler',
                chain,
                asset: token.symbol,
                assetAddress: token.addresses[chain]!,
                amount,
                amountUsd: amount * price,
                currentApy: supplyApy,
                positionType: 'supply',
                claimableRewards: [],
                metadata: { vaultAddress, shares: shares.toString() },
              });
            }

            // 2. Check borrow balance (debtOf on vault)
            const debt = (await client.readContract({
              address: vaultAddress as `0x${string}`,
              abi: EULER_VAULT_ABI,
              functionName: 'debtOf',
              args: [address as `0x${string}`],
            })) as bigint;

            if (debt > 0n) {
              const amount = Number(debt) / 10 ** token.decimals;
              tokenPositions.push({
                id: `euler-borrow-${chain}-${token.symbol}`,
                protocol: 'euler',
                chain,
                asset: token.symbol,
                assetAddress: token.addresses[chain]!,
                amount,
                amountUsd: amount * price,
                currentApy: borrowApy,
                positionType: 'borrow',
                claimableRewards: [],
                metadata: { vaultAddress },
              });
            }
          } catch (e) {
            console.error(`Failed to fetch Euler details for ${token.symbol}:`, e);
          }

          return tokenPositions;
        });

        const results = await Promise.all(promises);
        for (const res of results) {
          positions.push(...res);
        }
      } catch (e) {
        console.error('Error fetching Euler positions:', e);
      }

      return positions;
    },
  },
  builder: {
    buildTx: async (params: TxBuildParams): Promise<UnsignedTx[]> => {
      const { action, chain, asset, amount, userAddress, extraParams } = params;
      if (chain !== 'ethereum')
        throw new Error(`Euler V2 is only supported on Ethereum in this plugin`);

      const tokenConfig = SUPPORTED_TOKENS[asset];
      if (!tokenConfig) throw new Error(`Token config not found for asset ${asset}`);

      const assetAddress = tokenConfig.addresses[chain];
      if (!assetAddress)
        throw new Error(`Token address not found for asset ${asset} on chain ${chain}`);

      const vaultAddress = (extraParams?.vaultAddress as string) || EULER_CURATED_VAULTS[asset];
      if (!vaultAddress) throw new Error(`Euler EVault address not resolved for asset ${asset}`);

      const decimals = tokenConfig.decimals;
      const isMax = amount === 'max';
      const isWei = params.extraParams?.isWei === true;
      const amountBigInt = isMax
        ? 0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffn
        : isWei
          ? BigInt(amount)
          : toBaseUnits(amount, decimals);

      const chainId = 1; // Ethereum mainnet
      const shown = readableAmount(amount, asset, isWei);
      const txs: UnsignedTx[] = [];

      if (action === 'supply') {
        // 1. Approve
        const approveData = encodeFunctionData({
          abi: ERC20_ABI,
          functionName: 'approve',
          args: [vaultAddress as `0x${string}`, amountBigInt],
        });
        txs.push({
          chainId,
          to: assetAddress,
          data: approveData,
          value: 0n,
          description: `Approve Euler EVault to spend ${shown} ${asset}`,
        });

        // 2. Deposit (Supply)
        const depositData = encodeFunctionData({
          abi: EULER_VAULT_ABI,
          functionName: 'deposit',
          args: [amountBigInt, userAddress as `0x${string}`],
        });
        txs.push({
          chainId,
          to: vaultAddress,
          data: depositData,
          value: 0n,
          description: `Supply ${shown} ${asset} to Euler EVault`,
        });
      } else if (action === 'withdraw') {
        if (isMax) {
          // If max, call redeem(shares, receiver, owner)
          // For offline buildTx, we pass max uint256 shares to burn
          const redeemData = encodeFunctionData({
            abi: EULER_VAULT_ABI,
            functionName: 'redeem',
            args: [
              0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffn,
              userAddress as `0x${string}`,
              userAddress as `0x${string}`,
            ],
          });
          txs.push({
            chainId,
            to: vaultAddress,
            data: redeemData,
            value: 0n,
            description: `Redeem all shares from Euler EVault for ${asset}`,
          });
        } else {
          // Otherwise, call withdraw(assets, receiver, owner)
          const withdrawData = encodeFunctionData({
            abi: EULER_VAULT_ABI,
            functionName: 'withdraw',
            args: [amountBigInt, userAddress as `0x${string}`, userAddress as `0x${string}`],
          });
          txs.push({
            chainId,
            to: vaultAddress,
            data: withdrawData,
            value: 0n,
            description: `Withdraw ${shown} ${asset} from Euler EVault`,
          });
        }
      } else if (action === 'borrow') {
        const borrowData = encodeFunctionData({
          abi: EULER_VAULT_ABI,
          functionName: 'borrow',
          args: [amountBigInt, userAddress as `0x${string}`],
        });
        txs.push({
          chainId,
          to: vaultAddress,
          data: borrowData,
          value: 0n,
          description: `Borrow ${shown} ${asset} from Euler EVault`,
        });
      } else if (action === 'repay') {
        // 1. Approve
        const approveData = encodeFunctionData({
          abi: ERC20_ABI,
          functionName: 'approve',
          args: [vaultAddress as `0x${string}`, amountBigInt],
        });
        txs.push({
          chainId,
          to: assetAddress,
          data: approveData,
          value: 0n,
          description: `Approve Euler EVault to spend ${isMax ? 'unlimited' : `${shown} ${asset}`}`,
        });

        // 2. Repay
        const repayData = encodeFunctionData({
          abi: EULER_VAULT_ABI,
          functionName: 'repay',
          args: [amountBigInt, userAddress as `0x${string}`],
        });
        txs.push({
          chainId,
          to: vaultAddress,
          data: repayData,
          value: 0n,
          description: `Repay ${isMax ? 'all' : `${shown} ${asset}`} borrow position on Euler EVault`,
        });
      } else {
        throw new Error(`Unsupported action ${action} on Euler plugin`);
      }

      return txs;
    },
    describeAction: (params: TxBuildParams) => {
      const { action, amount, asset } = params;
      if (action === 'supply') return `Supply ${amount} ${asset} to Euler EVault`;
      if (action === 'withdraw')
        return `Withdraw ${amount === 'max' ? 'all' : `${amount} ${asset}`} from Euler EVault`;
      if (action === 'borrow') return `Borrow ${amount} ${asset} from Euler EVault`;
      if (action === 'repay')
        return `Repay ${amount === 'max' ? 'all' : `${amount} ${asset}`} borrow position on Euler EVault`;
      return `Euler EVault Action`;
    },
  },
  rewards: {
    fetchRewards: async (address: string, chain: ChainId): Promise<Reward[]> => {
      // Euler V2 incentive rewards are distributed via Merkl
      const claims = await fetchMerklClaims(address, chain);
      if (claims.length === 0) return [];

      // Resolve prices via DeFiLlama
      const chainPrefix = chain === 'ethereum' ? 'ethereum' : chain;
      const coinsParam = claims.map((c) => `${chainPrefix}:${c.token.toLowerCase()}`).join(',');

      const priceMap: Record<string, number> = {};
      try {
        const res = await fetch(`https://coins.llama.fi/prices/current/${coinsParam}`, {
          next: { revalidate: 120 },
          signal: AbortSignal.timeout(10_000),
        });
        if (res.ok) {
          const data = await res.json();
          for (const [key, val] of Object.entries(data.coins ?? {})) {
            const addr = key.split(':')[1];
            if (addr) priceMap[addr.toLowerCase()] = (val as { price: number }).price ?? 0;
          }
        }
      } catch {
        // silently fall back to $0 prices
      }

      return claims.map((claim) => {
        const amount = Number(BigInt(claim.claimableAmount)) / 10 ** claim.decimals;
        const price = priceMap[claim.token.toLowerCase()] ?? 0;
        return {
          token: claim.symbol,
          amount: amount.toFixed(8),
          amountUsd: amount * price,
        };
      });
    },

    buildClaimTx: async (params: ClaimParams): Promise<UnsignedTx[]> => {
      const { address, chain } = params;
      const chainId = EVM_CHAIN_IDS[chain];
      if (!chainId) throw new Error(`Euler rewards not supported on ${chain}`);

      const claims = await fetchMerklClaims(address, chain);
      if (claims.length === 0) return [];

      // Merkl claim(users[], tokens[], amounts[], proofs[][])
      // proofs[i] = the bytes32[] merkle path proving users[i] can claim tokens[i]
      // We expand users to match 1-per-token so proofs is N entries, each a bytes32[] path
      const claimData = encodeFunctionData({
        abi: MERKL_DISTRIBUTOR_ABI,
        functionName: 'claim',
        args: [
          claims.map(() => address as `0x${string}`),
          claims.map((c) => c.token as `0x${string}`),
          claims.map((c) => BigInt(c.claimableAmount)),
          claims.map((c) => c.proof as `0x${string}`[]),
        ],
      });

      return [
        {
          chainId,
          to: MERKL_DISTRIBUTOR_ADDRESS,
          data: claimData,
          value: 0n,
          description: `Claim Euler rewards on ${chain}`,
        },
      ];
    },
  } satisfies RewardFetcher,
};
