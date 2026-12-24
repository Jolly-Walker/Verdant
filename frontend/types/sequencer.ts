import type { Warning } from './quote';
import type {
  BridgeId,
  BridgeQuoteParams,
  ChainId,
  ProtocolId,
  TxBuildParams,
  UnsignedTx,
} from './shared';

export type TemplateId =
  | 'bridgeAndDeposit'
  | 'repayAndWithdraw'
  | 'crossChainRebalance'
  | 'deleverageAave'
  | 'exitPendle'
  | 'custom';

/**
 * `signing` runs from the wallet prompt until the transaction is mined.
 * `bridging` means every transaction of a bridge step is mined and the funds are
 * on their way. A step with more to sign goes back to `pending`, so each
 * signature passes the simulation gate.
 */
export type StepStatus =
  | 'pending'
  | 'simulating'
  | 'ready'
  | 'signing'
  | 'bridging'
  | 'confirmed'
  | 'failed';

/** One wallet confirmation of a step, such as an approval or the deposit after it. */
export interface StepTransaction {
  unsignedTx: UnsignedTx;
  /** Set as soon as the wallet broadcasts it. A transaction with a hash is never sent again. */
  txHash?: string;
  /** The wallet's next nonce when it was asked to sign: while that is unused, nothing was sent. */
  nonce?: number;
  /** Mined and successful. */
  confirmed?: boolean;
}

/** The bridge quote the current transactions of a bridge step were built from. */
export interface BridgeRoute {
  bridgeId: BridgeId;
  feeUsd: number;
  estimatedTimeSeconds: number;
  /** ISO time. */
  expiresAt: string;
  /** The amount the bridge delivers at least, in base units. The next step spends no more. */
  outputAmount?: string;
  /** NEAR Intents tracks delivery by this, not by transaction hash. */
  depositAddress?: string;
  /** Across tracks delivery by this. */
  orderId?: string;
}

export interface StateChange {
  asset: string;
  assetAddress: string;
  /** Signed, in the token's base units. */
  change: string;
  type: 'balance' | 'allowance' | 'position';
  decimals: number;
  chainId: string;
}

export interface SimulationResult {
  success: boolean;
  revertReason?: string;
  revertData?: string;
  gasEstimate?: bigint;
  gasCostUsd?: number;
  simulatedAt: Date;
  stateChanges?: StateChange[];
  warnings?: Warning[];
}

export interface SerializedSimulationResult
  extends Omit<SimulationResult, 'gasEstimate' | 'simulatedAt'> {
  gasEstimate?: string;
  simulatedAt: string;
}

export interface SequenceStep {
  id: string;
  label: string;
  chain: ChainId;
  /** Everything the step has the wallet sign, in order. Built when it is first simulated. */
  transactions?: StepTransaction[];
  route?: BridgeRoute;
  simulation?: SimulationResult;
  status: StepStatus;
  /** The transaction that completed the step: the last one. */
  txHash?: string;
  dependsOn: string[];
  pluginId: ProtocolId | BridgeId;
  buildParams: TxBuildParams | BridgeQuoteParams;
  projectedHealthFactor?: number;
}

export interface SerializedUnsignedTx extends Omit<UnsignedTx, 'value' | 'gasLimit'> {
  value: string;
  gasLimit?: string;
}

export interface SerializedStepTransaction extends Omit<StepTransaction, 'unsignedTx'> {
  unsignedTx: SerializedUnsignedTx;
}

export interface SerializedSequenceStep extends Omit<SequenceStep, 'transactions' | 'simulation'> {
  transactions?: SerializedStepTransaction[];
  simulation?: SerializedSimulationResult;
  projectedHealthFactor?: number;
}

export interface SequencePlan {
  id: string;
  walletAddress: string;
  createdAt: Date;
  steps: SequenceStep[];
  status: 'draft' | 'in-progress' | 'complete' | 'failed';
  totalCostUsd: number;
  positionSizeUsd?: number;
  description: string;
  templateId?: TemplateId;
}

export interface SerializedSequencePlan
  extends Omit<SequencePlan, 'steps' | 'createdAt' | 'templateId'> {
  createdAt: string;
  steps: SerializedSequenceStep[];
  templateId?: TemplateId;
}

/** Every token amount in the template params is in base units. Forms convert what the user types. */
export interface BridgeAndDepositParams {
  asset: string;
  amount: string;
  amountUsd: number;
  fromChain: ChainId;
  toChain: ChainId;
  fromProtocol: ProtocolId | 'wallet';
  toProtocol: ProtocolId;
  /** The vault to deposit into, for Morpho. */
  toVaultAddress?: string;
  walletAddress: string;
  preferredBridgeId?: BridgeId;
  slippagePercent: number;
}

export interface RepayAndWithdrawParams {
  borrowAsset: string;
  borrowAmount: string;
  amountUsd: number;
  collateralAsset: string;
  collateralAmount: string;
  protocol: ProtocolId;
  chain: ChainId;
  walletAddress: string;
}

export interface CrossChainRebalanceParams {
  asset: string;
  amount: string;
  amountUsd: number;
  fromProtocol: ProtocolId;
  fromChain: ChainId;
  toProtocol: ProtocolId;
  /** The vaults to withdraw from and deposit into, for Morpho. */
  fromVaultAddress?: string;
  toVaultAddress?: string;
  toChain: ChainId;
  walletAddress: string;
  preferredBridgeId?: BridgeId;
  slippagePercent: number;
}

export interface DeleverageAaveParams {
  borrowAsset: string;
  collateralAsset: string;
  totalDebt: string;
  totalCollateral: string;
  totalDebtUsd: number;
  totalCollateralUsd: number;
  initialHealthFactor: number;
  amountUsd: number;
  cycles?: number;
  protocol: ProtocolId;
  chain: ChainId;
  walletAddress: string;
}

export interface ExitPendleParams {
  ptAsset: string; // e.g. 'PT-eETH'
  ptAddress: string;
  amount: string; // in atomic units
  amountUsd: number;
  underlyingAsset: string; // e.g. 'ETH'
  fromChain: ChainId;
  toChain: ChainId;
  toProtocol: ProtocolId;
  walletAddress: string;
  preferredBridgeId?: BridgeId;
  slippagePercent: number;
}

export type TemplateParams =
  | BridgeAndDepositParams
  | RepayAndWithdrawParams
  | CrossChainRebalanceParams
  | DeleverageAaveParams
  | ExitPendleParams
  | Record<string, unknown>;
