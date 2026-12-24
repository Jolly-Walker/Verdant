import type { BridgeQuote, ChainId, ProtocolId } from './shared';

export interface CostPreviewInput {
  asset: string;
  amountUsd: number;
  sourceProtocol: ProtocolId;
  sourceChain: ChainId;
  destProtocol: ProtocolId;
  destChain: ChainId;
  pendleMaturityMs?: number;
}

export interface Warning {
  type: string;
  message: string;
}

export interface StepCost {
  stepId?: string;
  stepLabel: string;
  chain: ChainId;
  gasCostUsd: number;
  bridgeFeeUsd?: number;
  swapFeeUsd?: number;
  slippageUsd?: number;
  quoteExpiresAt?: string;
}

export interface DeleverageBreakEvenInfo {
  annualInterestSavingsUsd: number;
  annualCollateralCostUsd: number;
  netAnnualUpliftUsd: number;
  breakEvenDays: number;
}

export interface CostPreviewResult {
  steps: StepCost[];
  totalCostUsd: number;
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
  targetUtilisationDecimal: number | null;
  quoteFetchedAt: Date;
  warnings: Warning[];
  bridgeOptions?: BridgeQuote[];
  deleverageBreakEven?: DeleverageBreakEvenInfo;
}
