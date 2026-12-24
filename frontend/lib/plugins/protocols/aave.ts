import 'server-only';
import {
  encodeFunctionData,
  erc20Abi,
  type Hex,
  type PublicClient,
  parseAbi,
  zeroAddress,
} from 'viem';
import { SUPPORTED_TOKENS } from '@/constants/tokens';
import type { DefillamaPool } from '@/lib/data/defillama';
import { fetchTokenPrices } from '@/lib/data/prices';
import { getPublicClient } from '@/lib/server/rpc';
import { getChainId } from '@/lib/utils/chains';
import type { ChainId, RawPosition, Reward, TxBuildParams, UnsignedTx } from '@/types/shared';
import { approveTx } from '../erc20';
import type { DepositTarget, ProtocolPlugin } from '../types/protocol-plugin';
import { readAmount, resolveToken } from './stepParams';

const POOL_ABI = parseAbi([
  'function getUserAccountData(address user) view returns (uint256 totalCollateralBase, uint256 totalDebtBase, uint256 availableBorrowsBase, uint256 currentLiquidationThreshold, uint256 ltv, uint256 healthFactor)',
  'struct Reserve { uint256 configuration; uint128 liquidityIndex; uint128 currentLiquidityRate; uint128 variableBorrowIndex; uint128 currentVariableBorrowRate; uint128 currentStableBorrowRate; uint40 lastUpdateTimestamp; uint16 id; address aTokenAddress; address stableDebtTokenAddress; address variableDebtTokenAddress; address interestRateStrategyAddress; uint128 accruedToTreasury; uint128 unbacked; uint128 isolationModeTotalDebt; }',
  'function getReserveData(address asset) view returns (Reserve)',
  'function getUserConfiguration(address user) view returns (uint256)',
  'function supply(address asset, uint256 amount, address onBehalfOf, uint16 referralCode)',
  'function withdraw(address asset, uint256 amount, address to) returns (uint256)',
  'function borrow(address asset, uint256 amount, uint256 interestRateMode, uint16 referralCode, address onBehalfOf)',
  'function repay(address asset, uint256 amount, uint256 interestRateMode, address onBehalfOf) returns (uint256)',
]);

const ORACLE_ABI = parseAbi(['function getAssetPrice(address asset) view returns (uint256)']);

const REWARDS_ABI = parseAbi([
  'function getRewardsByAsset(address asset) view returns (address[])',
  'function getUserRewards(address[] assets, address user, address reward) view returns (uint256)',
  'function claimAllRewards(address[] assets, address to) returns (address[] rewardsList, uint256[] claimedAmounts)',
]);

interface Market {
  pool: Hex;
  oracle: Hex;
  rewards: Hex;
}

/** Each chain's main market, from github.com/bgd-labs/aave-address-book. */
const MARKETS: Partial<Record<ChainId, Market>> = {
  ethereum: {
    pool: '0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2',
    oracle: '0x54586bE62E3c3580375aE3723C145253060Ca0C2',
    rewards: '0x8164Cc65827dcFe994AB23944CBC90e0aa80bFcb',
  },
  arbitrum: {
    pool: '0x794a61358D6845594F94dc1DB02A252b5b4814aD',
    oracle: '0xb56c2F0B653B2e0b10C9b928C8580Ac5Df02C7C7',
    rewards: '0x929EC64c34a17401F460460D4B9390518E5B473e',
  },
  base: {
    pool: '0xA238Dd80C259a72e81d7e4664a9801593F98d1c5',
    oracle: '0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156',
    rewards: '0xf9cc4F0D883F1a1eb2c253bdb46c254Ca51E1F44',
  },
};

const REFERRAL_CODE = 0;
const VARIABLE_RATE = 2n;

export const MIN_HEALTH_FACTOR = 1.05;

/** What decides a borrower's health factor. Money is in the unit the pool's oracle prices in. */
interface Account {
  collateral: bigint;
  debt: bigint;
  liquidationThresholdBps: bigint;
}

type RiskyAction = 'withdraw' | 'borrow';

export function healthFactorAfter(
  action: RiskyAction,
  moved: bigint,
  { collateral, debt, liquidationThresholdBps }: Account,
): number {
  const newDebt = action === 'borrow' ? debt + moved : debt;
  const newCollateral =
    action === 'borrow' ? collateral : collateral > moved ? collateral - moved : 0n;
  if (newDebt === 0n) return Infinity;

  const PRECISION = 1_000_000n;
  return (
    Number((newCollateral * liquidationThresholdBps * PRECISION) / (newDebt * 10_000n)) /
    Number(PRECISION)
  );
}

async function assertStaysHealthy(
  action: RiskyAction,
  { chain, userAddress }: TxBuildParams,
  { pool, oracle }: Market,
  token: { address: Hex; decimals: number },
  { isMax, units }: { isMax: boolean; units: bigint },
): Promise<void> {
  let account: Account;
  let price: bigint;
  try {
    const client = getPublicClient(chain);
    const [collateral, debt, , liquidationThresholdBps] = await client.readContract({
      address: pool,
      abi: POOL_ABI,
      functionName: 'getUserAccountData',
      args: [userAddress as Hex],
    });
    if (debt === 0n) return;
    account = { collateral, debt, liquidationThresholdBps };
    price = await client.readContract({
      address: oracle,
      abi: ORACLE_ABI,
      functionName: 'getAssetPrice',
      args: [token.address],
    });
  } catch (e) {
    console.warn(
      `[aave] HF guard could not verify ${action} on ${chain}; allowing build (simulation will still gate):`,
      e,
    );
    return;
  }
  const hasNoOraclePrice = price === 0n;
  if (hasNoOraclePrice) return;

  if (isMax) {
    throw new Error(
      `Cannot safely build a max ${action} while a borrow position is open. Specify an explicit amount so the health factor can be verified.`,
    );
  }
  const moved = (units * price) / 10n ** BigInt(token.decimals);
  const healthFactor = healthFactorAfter(action, moved, account);
  if (healthFactor < MIN_HEALTH_FACTOR) {
    throw new Error(
      `This ${action} would bring your Aave health factor to ${healthFactor.toFixed(2)}, below the safe minimum of ${MIN_HEALTH_FACTOR}. Reduce the amount and try again.`,
    );
  }
}

type Token = (typeof SUPPORTED_TOKENS)[string];

const tokensOn = (chain: ChainId) =>
  Object.values(SUPPORTED_TOKENS).filter((token) => token.addresses[chain]);

const priceId = (token: Token) => `coingecko:${token.coingeckoId}`;

const fetchPrices = (ids: string[]) =>
  fetchTokenPrices(ids).catch((): Record<string, number> => ({}));

const fractionOfRay = (rate: bigint) => Number(rate) / 1e27;

/** `null` when the market does not list the asset. */
async function readReserve(client: PublicClient, pool: Hex, asset: string) {
  const reserve = await client.readContract({
    address: pool,
    abi: POOL_ABI,
    functionName: 'getReserveData',
    args: [asset as Hex],
  });
  return reserve.aTokenAddress === zeroAddress ? null : reserve;
}

/** Aave keeps two bits per reserve: the lower says it is borrowed, the upper that it is collateral. */
const isCollateral = (userConfiguration: bigint, reserveId: number) =>
  ((userConfiguration >> BigInt(2 * reserveId + 1)) & 1n) === 1n;

const readBalance = (client: PublicClient, token: Hex, owner: string) =>
  client.readContract({
    address: token,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: [owner as Hex],
  });

function toPosition(
  positionType: 'supply' | 'borrow',
  token: Token,
  chain: ChainId,
  units: bigint,
  price: number,
  currentApy: number | null,
  healthFactor: number,
  metadata: Record<string, unknown>,
): RawPosition {
  const amount = Number(units) / 10 ** token.decimals;
  return {
    id: `aave-${positionType}-${chain}-${token.symbol}`,
    protocol: 'aave',
    chain,
    asset: token.symbol,
    assetAddress: token.addresses[chain] ?? '',
    amount,
    amountUsd: amount * price,
    currentApy,
    positionType,
    healthFactor,
    claimableRewards: [],
    metadata,
  };
}

async function readPositions(
  client: PublicClient,
  pool: Hex,
  address: string,
  chain: ChainId,
): Promise<RawPosition[]> {
  const user = address as Hex;
  const [[collateral, debt, , , , healthFactorWad], userConfiguration] = await Promise.all([
    client.readContract({
      address: pool,
      abi: POOL_ABI,
      functionName: 'getUserAccountData',
      args: [user],
    }),
    client.readContract({
      address: pool,
      abi: POOL_ABI,
      functionName: 'getUserConfiguration',
      args: [user],
    }),
  ]);
  if (collateral === 0n && debt === 0n) return [];

  const healthFactor = Number(healthFactorWad) / 1e18;
  const tokens = tokensOn(chain);
  const prices = await fetchPrices(tokens.map(priceId));

  const byToken = await Promise.all(
    tokens.map(async (token) => {
      const positions: RawPosition[] = [];
      try {
        const reserve = await readReserve(client, pool, token.addresses[chain]!);
        if (!reserve) return [];
        const { aTokenAddress, variableDebtTokenAddress } = reserve;
        const price = prices[priceId(token)] ?? 0;
        const [supplied, owed] = await Promise.all([
          readBalance(client, aTokenAddress, address),
          readBalance(client, variableDebtTokenAddress, address),
        ]);
        if (supplied > 0n) {
          const supplyApy = fractionOfRay(reserve.currentLiquidityRate);
          positions.push(
            toPosition('supply', token, chain, supplied, price, supplyApy, healthFactor, {
              aTokenAddress,
              isCollateral: isCollateral(userConfiguration, reserve.id),
            }),
          );
        }
        if (owed > 0n) {
          const borrowApy = fractionOfRay(reserve.currentVariableBorrowRate);
          positions.push(
            toPosition('borrow', token, chain, owed, price, borrowApy, healthFactor, {
              variableDebtTokenAddress,
            }),
          );
        }
      } catch (e) {
        console.error(`Failed to get Aave details for ${token.symbol} on ${chain}:`, e);
      }
      return positions;
    }),
  );
  return byToken.flat();
}

async function fetchPositions(address: string, chain: ChainId): Promise<RawPosition[]> {
  const market = MARKETS[chain];
  if (!market) return [];

  try {
    return await readPositions(getPublicClient(chain), market.pool, address, chain);
  } catch (e) {
    console.error('Error fetching Aave positions:', e);
    return [];
  }
}

async function buildTx(params: TxBuildParams): Promise<UnsignedTx[]> {
  const { action, chain, asset, userAddress } = params;
  const market = MARKETS[chain];
  if (!market) throw new Error(`Aave pool address not found for chain ${chain}`);

  const token = resolveToken(asset, chain);
  const amount = readAmount(params, token.decimals);
  const { isMax, units, shown } = amount;
  const { pool } = market;
  const user = userAddress as Hex;
  const chainId = getChainId(chain);

  const approve = (allowance: string) =>
    approveTx({
      chainId,
      token: token.address,
      spender: pool,
      amount: units,
      description: `Approve Aave V3 Pool to spend ${allowance}`,
    });
  const callPool = (data: Hex, description: string): UnsignedTx => ({
    chainId,
    to: pool,
    data,
    value: 0n,
    description,
  });

  switch (action) {
    case 'supply':
      return [
        approve(shown),
        callPool(
          encodeFunctionData({
            abi: POOL_ABI,
            functionName: 'supply',
            args: [token.address, units, user, REFERRAL_CODE],
          }),
          `Supply ${shown} to Aave V3`,
        ),
      ];
    case 'withdraw':
      await assertStaysHealthy(action, params, market, token, amount);
      return [
        callPool(
          encodeFunctionData({
            abi: POOL_ABI,
            functionName: 'withdraw',
            args: [token.address, units, user],
          }),
          `Withdraw ${isMax ? 'all' : shown} from Aave V3`,
        ),
      ];
    case 'borrow':
      await assertStaysHealthy(action, params, market, token, amount);
      return [
        callPool(
          encodeFunctionData({
            abi: POOL_ABI,
            functionName: 'borrow',
            args: [token.address, units, VARIABLE_RATE, REFERRAL_CODE, user],
          }),
          `Borrow ${shown} from Aave V3`,
        ),
      ];
    case 'repay':
      return [
        approve(isMax ? 'unlimited' : shown),
        callPool(
          encodeFunctionData({
            abi: POOL_ABI,
            functionName: 'repay',
            args: [token.address, units, VARIABLE_RATE, user],
          }),
          `Repay ${isMax ? 'all' : shown} borrow position on Aave V3`,
        ),
      ];
    default:
      throw new Error(`Unsupported action ${action} on Aave V3 plugin`);
  }
}

async function readHeldATokens(
  client: PublicClient,
  pool: Hex,
  address: string,
  chain: ChainId,
): Promise<Hex[]> {
  const held = await Promise.all(
    tokensOn(chain).map(async (token) => {
      try {
        const reserve = await readReserve(client, pool, token.addresses[chain]!);
        if (!reserve) return [];
        const { aTokenAddress } = reserve;
        return (await readBalance(client, aTokenAddress, address)) > 0n ? [aTokenAddress] : [];
      } catch {
        return [];
      }
    }),
  );
  return held.flat();
}

async function fetchRewards(address: string, chain: ChainId): Promise<Reward[]> {
  const market = MARKETS[chain];
  if (!market) return [];

  const client = getPublicClient(chain);
  const aTokens = await readHeldATokens(client, market.pool, address, chain);
  if (aTokens.length === 0) return [];

  const rewardTokens = await Promise.all(
    aTokens.map((aToken) =>
      client
        .readContract({
          address: market.rewards,
          abi: REWARDS_ABI,
          functionName: 'getRewardsByAsset',
          args: [aToken],
        })
        .catch(() => []),
    ),
  );
  const distinct = [...new Set(rewardTokens.flat())];
  if (distinct.length === 0) return [];

  const prices = await fetchPrices(distinct.map((token) => `token:${token}`));
  const rewards = await Promise.all(
    distinct.map(async (rewardToken): Promise<Reward[]> => {
      try {
        const claimable = await client.readContract({
          address: market.rewards,
          abi: REWARDS_ABI,
          functionName: 'getUserRewards',
          args: [aTokens, address as Hex, rewardToken],
        });
        if (claimable <= 0n) return [];

        const known = Object.values(SUPPORTED_TOKENS).find((token) =>
          Object.values(token.addresses).some((a) => a.toLowerCase() === rewardToken.toLowerCase()),
        );
        const amount = Number(claimable) / 10 ** (known?.decimals ?? 18);
        const price = prices[known ? priceId(known) : `token:${rewardToken}`] ?? 0;
        return [
          {
            token: known?.symbol ?? rewardToken.slice(0, 6),
            amount: amount.toFixed(8),
            amountUsd: amount * price,
          },
        ];
      } catch (e) {
        console.error(`[aave] Failed to get rewards for token ${rewardToken}:`, e);
        return [];
      }
    }),
  );
  return rewards.flat();
}

async function buildClaimTx({
  address,
  chain,
}: {
  address: string;
  chain: ChainId;
}): Promise<UnsignedTx[]> {
  const market = MARKETS[chain];
  if (!market) throw new Error(`Aave RewardsController not available on ${chain}`);

  const aTokens = await readHeldATokens(getPublicClient(chain), market.pool, address, chain);
  return [
    {
      chainId: getChainId(chain),
      to: market.rewards,
      data: encodeFunctionData({
        abi: REWARDS_ABI,
        functionName: 'claimAllRewards',
        args: [aTokens, address as Hex],
      }),
      value: 0n,
      description: `Claim all Aave V3 rewards on ${chain}`,
    },
  ];
}

/** DefiLlama writes one token as `USDC`, `DAI+` or `WETH (note)`, and a pair with a dash. */
function singleToken(symbol: string): string | null {
  if (symbol.includes('-')) return null;
  return (
    symbol
      .replace(/\(.*?\)/g, '')
      .replace(/[+*]/g, '')
      .trim()
      .toUpperCase() || null
  );
}

/** DefiLlama names every Aave market in `poolMeta` except the main one, which is the one here. */
const isMainMarket = (pool: DefillamaPool) => !pool.poolMeta;

async function findDepositTargets(pools: DefillamaPool[]): Promise<DepositTarget[]> {
  return pools.filter(isMainMarket).flatMap((pool) => {
    const token = singleToken(pool.symbol);
    return token ? [{ pool, token, name: token, receiptToken: `a${token}` }] : [];
  });
}

export const aavePlugin: ProtocolPlugin = {
  id: 'aave',
  displayName: 'Aave V3',
  supportedChains: ['ethereum', 'arbitrum', 'base'],
  defillamaSlug: 'aave-v3',
  findDepositTargets,
  fetcher: { fetchPositions },
  builder: { buildTx },
  rewards: { fetchRewards, buildClaimTx },
};
