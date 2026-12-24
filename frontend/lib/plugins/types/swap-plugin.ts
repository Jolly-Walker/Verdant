import 'server-only';
import type { ChainId, UnsignedTx } from '@/types/shared';

export interface SwapQuoteParams {
  fromChain: ChainId;
  fromToken: string;
  toToken: string;
  /** In token units. */
  amount: string;
  userAddress: string;
  slippagePercent: number;
}

export interface SwapQuote {
  aggregator: string;
  fromToken: string;
  toToken: string;
  fromAmount: string;
  /** In token units. */
  toAmount: string;
  feeUsd: number;
  priceImpactPercent: number;
  expiresAt: Date;
  rawQuote: unknown;
}

export interface SwapPlugin {
  id: string;
  displayName: string;
  supportedChains: ChainId[];
  getQuote(params: SwapQuoteParams): Promise<SwapQuote | null>;
  buildSwapTx(quote: SwapQuote, userAddress: string): Promise<UnsignedTx>;
}
