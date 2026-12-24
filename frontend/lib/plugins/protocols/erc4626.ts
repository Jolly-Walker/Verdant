import 'server-only';
import { encodeFunctionData, erc20Abi, erc4626Abi, type Hex } from 'viem';
import { SUPPORTED_TOKENS } from '@/constants/tokens';
import { findListedVault, LISTED_VAULTS, type ListedVault } from '@/constants/vaults';
import { fetchPoolApys } from '@/lib/data/defillama';
import { fetchTokenPrices } from '@/lib/data/prices';
import { BuildRefusal } from '@/lib/plugins/errors';
import { UNLISTED_VAULT } from '@/lib/sequencer/stepSupport';
import { getPublicClient } from '@/lib/server/rpc';
import { checkVault } from '@/lib/server/vaultChecks';
import { getChainId } from '@/lib/utils/chains';
import { readableAmount, toBaseUnits } from '@/lib/utils/units';
import type { ChainId, RawPosition, TxBuildParams, UnsignedTx } from '@/types/shared';
import type { ProtocolPlugin } from '../types/protocol-plugin';
import { PROTOCOL_DISPLAY_MAP } from './metadata';

/**
 * Asking for all but this fraction of a holding means asking for all of it: a
 * vault earns between reading the balance and withdrawing it.
 */
const LEFTOVER_FRACTION = 1000n;

interface Holding {
  vault: ListedVault;
  shares: bigint;
  /** What the shares are worth, in the token's base units. */
  assets: bigint;
}

/** Which of `vaults`, all on one chain, the user has money in. */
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
    const pool = pools.find((p) => p.pool === vault.poolId);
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
      currentApy: pool ? pool.apy / 100 : null,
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
  const { action, chain, asset, amount, userAddress, extraParams } = params;
  const vault = findListedVault(chain, extraParams?.vaultAddress);
  const token = SUPPORTED_TOKENS[asset];
  const tokenAddress = token?.addresses[chain];
  if (!vault || vault.asset !== asset || !tokenAddress) throw new BuildRefusal(UNLISTED_VAULT);

  const isMax = amount === 'max';
  const isWei = extraParams?.isWei === true;
  const units = isMax ? 0n : isWei ? BigInt(amount) : toBaseUnits(amount, token.decimals);
  const chainId = getChainId(chain);
  const user = userAddress as Hex;
  const toVault = (data: Hex, description: string): UnsignedTx => ({
    chainId,
    to: vault.address,
    data,
    value: 0n,
    description,
  });

  if (action === 'supply') {
    if (isMax) throw new BuildRefusal('A vault deposit needs an exact amount.');
    const check = await checkVault(vault, { fresh: true });
    if (!check.ok) throw new BuildRefusal(check.problem);

    const shown = `${readableAmount(amount, asset, isWei)} ${asset}`;
    return [
      {
        chainId,
        to: tokenAddress,
        data: encodeFunctionData({
          abi: erc20Abi,
          functionName: 'approve',
          args: [vault.address as Hex, units],
        }),
        value: 0n,
        description: `Approve ${vault.name} to spend ${shown}`,
      },
      toVault(
        encodeFunctionData({ abi: erc4626Abi, functionName: 'deposit', args: [units, user] }),
        `Deposit ${shown} into ${vault.name}`,
      ),
    ];
  }

  if (action === 'withdraw') {
    // The checks above guard new money. Getting money out must never wait on them.
    const [holding] = await readHoldings([vault], chain, userAddress);
    if (!holding) throw new BuildRefusal(`You have nothing in ${vault.name} to withdraw.`);

    const { shares, assets } = holding;
    const leftover = assets / LEFTOVER_FRACTION;
    // The steps after this one spend what was asked for, so less must not pass for it.
    if (!isMax && units > assets + leftover) {
      const held = readableAmount(assets.toString(), asset, true);
      throw new BuildRefusal(
        `You have ${held} ${asset} in ${vault.name}, which is less than this step withdraws. Start a new sequence with that amount.`,
      );
    }
    if (isMax || units >= assets - leftover) {
      return [
        toVault(
          encodeFunctionData({
            abi: erc4626Abi,
            functionName: 'redeem',
            args: [shares, user, user],
          }),
          `Withdraw all your ${asset} from ${vault.name}`,
        ),
      ];
    }
    return [
      toVault(
        encodeFunctionData({
          abi: erc4626Abi,
          functionName: 'withdraw',
          args: [units, user, user],
        }),
        `Withdraw ${readableAmount(amount, asset, isWei)} ${asset} from ${vault.name}`,
      ),
    ];
  }

  throw new Error(`Vaults do not support ${action}`);
}

/**
 * One connector for every standard ERC-4626 vault in `LISTED_VAULTS`. To offer
 * another, check it and add it to that list.
 */
export const erc4626Plugin: ProtocolPlugin = {
  id: 'erc4626',
  displayName: PROTOCOL_DISPLAY_MAP.erc4626.displayName,
  supportedChains: ['ethereum', 'base'],
  supportedPositionTypes: ['supply'],
  addresses: {},
  fetcher: { fetchPositions },
  builder: {
    buildTx,
    describeAction: ({ action, asset, chain, extraParams }) => {
      const name = findListedVault(chain, extraParams?.vaultAddress)?.name ?? 'a vault';
      return action === 'withdraw'
        ? `Withdraw ${asset} from ${name}`
        : `Deposit ${asset} into ${name}`;
    },
  },
};
