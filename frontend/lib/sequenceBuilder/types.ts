import type { BridgeId, ChainId, ProtocolId } from '@/types/shared';

/** An amount of one token at one point in the sequence, in token units. */
export type TokenState = {
  token: string;
  chain: ChainId;
  amount: number;
  amountUsd: number;
  /** Unset for a wallet balance. */
  sourcePositionId?: string;
  positionType?: 'wallet' | 'supply';
};

/** A market to deposit into. Rates and changes are decimals: 0.068 is 6.8%. */
export interface DepositDestination {
  /** DefiLlama pool id. */
  id: string;
  protocol: ProtocolId;
  chain: ChainId;
  token: string;
  apy: number;
  apyMean30d: number | null;
  apyBase: number | null;
  apyReward: number | null;
  displayName: string;
  outputTokenSymbol: string;
  apyType: 'variable' | 'fixed';
  tvlUsd: number;
  vaultAddress?: string;
  vaultHistory?: { shareValueChange30d: number; depositsChange90d: number };
  rewardTokens: string[];
  lockPeriodDays: number | null;
  lockDescription: string | null;
}

export type TerminalStep =
  | { kind: 'deposit'; tokenIn: TokenState; destination: DepositDestination }
  | { kind: 'repay'; tokenIn: TokenState; targetPositionId: string };

export type TransitStep =
  | { kind: 'withdraw'; tokenIn: TokenState; tokenOut: TokenState }
  | {
      kind: 'repayAndWithdraw';
      tokenIn: TokenState;
      targetPositionId: string;
      tokenOut: TokenState;
    }
  | {
      kind: 'bridge';
      tokenIn: TokenState;
      bridgeId: BridgeId;
      feeUsd: number;
      tokenOut: TokenState;
    }
  | { kind: 'swap'; tokenIn: TokenState; feeUsd: number; tokenOut: TokenState };

export type ActionStep = TransitStep | TerminalStep;
export type ActionType = ActionStep['kind'];

export type SourceStep = { kind: 'source'; tokenOut: TokenState | null };

/** An action the user has added and not filled in. */
export type UnsetStep = { kind: 'unset'; action: ActionType; tokenIn: TokenState };

export type BuilderStep =
  | SourceStep
  | { kind: 'action-select'; tokenIn: TokenState }
  | UnsetStep
  | ActionStep;

/** A sequence with every step filled in, as `checkSteps` returns it. */
export interface ReadySequence {
  source: TokenState;
  transit: TransitStep[];
  end: TerminalStep;
}
