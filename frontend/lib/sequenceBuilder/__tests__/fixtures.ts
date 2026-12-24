import type { Position } from '@/types/position';
import { checkSteps } from '../steps';
import type {
  ActionType,
  BuilderStep,
  DepositDestination,
  ReadySequence,
  SourceStep,
  TerminalStep,
  TokenState,
  TransitStep,
} from '../types';

export const mockPositions: Position[] = [
  {
    id: 'aave-supply-usdc-arb',
    protocol: 'aave',
    chain: 'arbitrum',
    asset: 'USDC',
    assetAddress: '0x123',
    amount: 1000,
    amountUsd: 1000,
    currentApy: 0.04,
    positionType: 'supply',
    claimableRewards: [],
    priceUsd: 1,
    metadata: {},
  },
  {
    id: 'aave-borrow-usdc-arb',
    protocol: 'aave',
    chain: 'arbitrum',
    asset: 'USDC',
    assetAddress: '0x123',
    amount: 500,
    amountUsd: 500,
    currentApy: 0.05,
    positionType: 'borrow',
    claimableRewards: [],
    priceUsd: 1,
    healthFactor: 2.0,
    metadata: {},
  },
];

export const ALL_ACTION_TYPES: ActionType[] = [
  'deposit',
  'repay',
  'withdraw',
  'repayAndWithdraw',
  'bridge',
  'swap',
];

export const usdcArb: TokenState = {
  token: 'USDC',
  chain: 'arbitrum',
  amount: 1000,
  amountUsd: 1000,
  positionType: 'wallet',
};

export const usdcBase: TokenState = {
  token: 'USDC',
  chain: 'base',
  amount: 998.8,
  amountUsd: 998.8,
};

export const wethBase: TokenState = { token: 'WETH', chain: 'base', amount: 0.4, amountUsd: 995 };

export const supplyUsdcArb: TokenState = {
  ...usdcArb,
  sourcePositionId: 'aave-supply-usdc-arb',
  positionType: 'supply',
};

export const destination: DepositDestination = {
  id: 'pool-1',
  protocol: 'morpho',
  chain: 'base',
  token: 'USDC',
  apy: 0.068,
  apyMean30d: 0.065,
  apyBase: 0.05,
  apyReward: 0.018,
  displayName: 'Morpho — Gauntlet USDC',
  outputTokenSymbol: 'gauntletUSDC',
  apyType: 'variable',
  tvlUsd: 278_800_000,
  rewardTokens: [],
  lockPeriodDays: null,
  lockDescription: null,
};

export const emptySource: SourceStep = { kind: 'source', tokenOut: null };
export const source: SourceStep = { kind: 'source', tokenOut: usdcArb };
export const actionSelect: BuilderStep = { kind: 'action-select', tokenIn: usdcArb };
export const bridge: TransitStep = {
  kind: 'bridge',
  tokenIn: usdcArb,
  bridgeId: 'across',
  feeUsd: 1.2,
  tokenOut: usdcBase,
};
export const swap: TransitStep = {
  kind: 'swap',
  tokenIn: usdcBase,
  feeUsd: 0.5,
  tokenOut: wethBase,
};
export const deposit: TerminalStep = { kind: 'deposit', tokenIn: usdcBase, destination };
export const repay: TerminalStep = {
  kind: 'repay',
  tokenIn: usdcArb,
  targetPositionId: 'aave-borrow-usdc-arb',
};
export const withdraw: TransitStep = {
  kind: 'withdraw',
  tokenIn: supplyUsdcArb,
  tokenOut: usdcArb,
};
export const repayAndWithdraw: TransitStep = {
  kind: 'repayAndWithdraw',
  tokenIn: usdcArb,
  targetPositionId: 'aave-borrow-usdc-arb',
  tokenOut: wethBase,
};
export const unsetDeposit: BuilderStep = { kind: 'unset', action: 'deposit', tokenIn: usdcBase };
export const unsetWithdraw: BuilderStep = { kind: 'unset', action: 'withdraw', tokenIn: usdcArb };

export function readySequence(steps: BuilderStep[]): ReadySequence {
  const { ready, missing } = checkSteps(steps);
  if (!ready) throw new Error(missing);
  return ready;
}
