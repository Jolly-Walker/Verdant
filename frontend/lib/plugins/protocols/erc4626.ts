import 'server-only';
import { erc4626Abi, type Hex } from 'viem';
import { SUPPORTED_TOKENS } from '@/constants/tokens';
import { findListedVault, LISTED_VAULTS, type ListedVault } from '@/constants/vaults';
import { fetchPoolApys } from '@/lib/data/defillama';
import { fetchTokenPrices } from '@/lib/data/prices';
import { BuildRefusal } from '@/lib/plugins/errors';
import { UNLISTED_VAULT } from '@/lib/sequencer/stepSupport';
import { getPublicClient } from '@/lib/server/rpc';
import { checkVault } from '@/lib/server/vaultChecks';
import { getChainId } from '@/lib/utils/chains';
import { readableAmount } from '@/lib/utils/units';
import type { ChainId, RawPosition, TxBuildParams, UnsignedTx } from '@/types/shared';
import { approveTx } from '../erc20';
import type { ProtocolPlugin } from '../types/protocol-plugin';
import { PROTOCOL_DISPLAY_MAP } from './metadata';
import { readAmount } from './stepParams';
import { depositCall, redeemCall, withdrawCall } from './vaultCalls';

/** The most a vault earns between showing a balance and withdrawing it, as 1 part in this many. */
const NEW_INTEREST_FRACTION = 1000n;

interface Holding {
  vault: ListedVault;
  shares: bigint;
  /** In the token's base units. */
  assets: bigint;
}

/** The ones of `vaults` the user has money in. All of them must be on `chain`. */
async function readHoldings(
  vaults: ListedVault[],
  chain: ChainId,
  user: string,
): Promise<Holding[]> {
  const client = getPublicClient(chain);
  const balances = await client.multicall({
    allowFailure: false,
    contracts: vaults.map(
      (v) =>
        ({
          address: v.address as Hex,
          abi: erc4626Abi,
          functionName: 'balanceOf',
          args: [user as Hex],
        }) as const,
    ),
  });
  const held = vaults
    .map((vault, i) => ({ vault, shares: balances[i] }))
    .filter(({ shares }) => shares > 0n);
  if (held.length === 0) return [];
  const worth = await client.multicall({
    allowFailure: false,
    contracts: held.map(
      ({ vault, shares }) =>
        ({
          address: vault.address as Hex,
          abi: erc4626Abi,
          functionName: 'convertToAssets',
          args: [shares],
        }) as const,
    ),
  });
  return held.map((h, i) => ({ ...h, assets: worth[i] }));
}

async function fetchPositions(address: string, chain: ChainId): Promise<RawPosition[]> {
  const vaults = LISTED_VAULTS.filter((v) => v.chain === chain);
  if (vaults.length === 0) return [];
  const holdings = await readHoldings(vaults, chain, address);
  if (holdings.length === 0) return [];

  const priceId = (v: ListedVault) => `coingecko:${SUPPORTED_TOKENS[v.asset].coingeckoId}`;
  const [prices, pools] = await Promise.all([
    // Without its price or rate a holding must still show, or it could not be withdrawn.
    fetchTokenPrices([...new Set(holdings.map((h) => priceId(h.vault)))]).catch(
      (err): Record<string, number> => {
        console.error('[vaults] the prices did not load:', err);
        return {};
      },
    ),
    fetchPoolApys().catch((err) => {
      console.error('[vaults] the rates did not load:', err);
      return [];
    }),
  ]);

  return holdings.map(({ vault, shares, assets }) => {
    const token = SUPPORTED_TOKENS[vault.asset];
    const amount = Number(assets) / 10 ** token.decimals;
    return {
      id: `erc4626-supply-${chain}-${vault.address}`,
      protocol: 'erc4626',
      chain,
      asset: vault.asset,
      assetAddress: token.addresses[chain] ?? '',
      amount,
      amountUsd: amount * (prices[priceId(vault)] ?? 0),
      currentApy: (pools.find((p) => p.pool === vault.poolId)?.apy ?? 0) / 100,
      positionType: 'supply',
      claimableRewards: [],
      metadata: {
        vaultAddress: vault.address,
        vaultName: vault.name,
        shares: shares.toString(),
      },
    };
  });
}

async function buildTx(params: TxBuildParams): Promise<UnsignedTx[]> {
  const { action, chain, asset, userAddress, extraParams } = params;
  const vault = findListedVault(chain, extraParams?.vaultAddress);
  const token = SUPPORTED_TOKENS[asset];
  const tokenAddress = token?.addresses[chain];
  if (!vault || vault.asset !== asset || !tokenAddress) throw new BuildRefusal(UNLISTED_VAULT);

  const { isMax, units, shown } = readAmount(params, token.decimals);
  const chainId = getChainId(chain);
  const user = userAddress as Hex;
  const callVault = (data: Hex, description: string): UnsignedTx => ({
    chainId,
    to: vault.address,
    data,
    value: 0n,
    description,
  });

  switch (action) {
    case 'supply': {
      if (isMax) throw new BuildRefusal('A vault deposit needs an exact amount.');
      const check = await checkVault(vault, { fresh: true });
      if (!check.ok) throw new BuildRefusal(check.problem);
      return [
        approveTx({
          chainId,
          token: tokenAddress,
          spender: vault.address,
          amount: units,
          description: `Approve ${vault.name} to spend ${shown}`,
        }),
        callVault(depositCall(units, user), `Deposit ${shown} into ${vault.name}`),
      ];
    }
    case 'withdraw': {
      const [holding] = await readHoldings([vault], chain, userAddress);
      if (!holding) throw new BuildRefusal(`You have nothing in ${vault.name} to withdraw.`);

      const { shares, assets } = holding;
      const newInterest = assets / NEW_INTEREST_FRACTION;
      if (!isMax && units > assets + newInterest) {
        const held = readableAmount(assets.toString(), asset, true);
        throw new BuildRefusal(
          `You have ${held} ${asset} in ${vault.name}, which is less than this step withdraws. Start a new sequence with that amount.`,
        );
      }
      const wantsAll = units >= assets - newInterest;
      return [
        wantsAll
          ? callVault(redeemCall(shares, user), `Withdraw all your ${asset} from ${vault.name}`)
          : callVault(withdrawCall(units, user), `Withdraw ${shown} from ${vault.name}`),
      ];
    }
    default:
      throw new Error(`Vaults do not support ${action}`);
  }
}

export const erc4626Plugin: ProtocolPlugin = {
  id: 'erc4626',
  displayName: PROTOCOL_DISPLAY_MAP.erc4626.displayName,
  supportedChains: ['ethereum', 'base'],
  fetcher: { fetchPositions },
  builder: { buildTx },
};
