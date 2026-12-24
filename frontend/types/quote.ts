import type { BridgeQuote, ChainId, ProtocolId } from './shared';

export interface CostPreviewInput {
  asset: string;
  amountUsd: number;
  sourceProtocol: ProtocolId;
  sourceChain: ChainId;
  destProtocol: ProtocolId;
  destChain: ChainId;
  /** Unix ms timestamp of Pendle maturity, if source is a Pendle position */
  pendleMaturityMs?: number;
}

export interface Warning {
  type: string;
  message: string;
}

export interface StepCost {
  /**
   * ID of the SequencePlan step this cost belongs to. Lets consumers pair costs
   * to plan steps by identity rather than array index (which mis-attributes
   * staleness when steps are reordered or the cost API returns fewer entries).
   * Optional because the single-quote preview path has no plan step.
   */
  stepId?: string;
  stepLabel: string;
  chain: ChainId;
  gasCostUsd: number;
  bridgeFeeUsd?: number;
  swapFeeUsd?: number;
  slippageUsd?: number;
  /** ISO string of when the bridge quote expires — for staleness tracking */
  quoteExpiresAt?: string;
}

/** Optional de-leverage context for Aave loop unwind break-even calculation */
export interface DeleverageBreakEvenInfo {
  /** Annual USD savings from removing the borrow interest cost */
  annualInterestSavingsUsd: number;
  /** Annual USD opportunity cost from removing the collateral supply APY */
  annualCollateralCostUsd: number;
  /** Net annualised yield uplift (savings - cost) */
  netAnnualUpliftUsd: number;
  breakEvenDays: number;
}

export interface CostPreviewResult {
  steps: StepCost[];
  totalCostUsd: number;
  /** Subtotals */
  totalGasUsd: number;
  totalBridgeFeeUsd: number;
  totalSwapFeeUsd?: number;
  totalSlippageUsd: number;
  /** Null when the rate is unknown. */
  currentApyDecimal: number | null;
  targetApyDecimal: number | null;
  netUpliftDecimal: number | null;
  dailyYieldGainUsd: number | null;
  breakEvenDays: number | null;
  /** Target pool utilisation as decimal (e.g. 0.95 = 95%). Null if unavailable. */
  targetUtilisationDecimal: number | null;
  quoteFetchedAt: Date;
  warnings: Warning[];
  bridgeOptions?: BridgeQuote[];
  /** Present only for de-leverage sequences */
  deleverageBreakEven?: DeleverageBreakEvenInfo;
}
