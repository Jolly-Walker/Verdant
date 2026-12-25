import type {
  BridgeId,
  BridgeQuote,
  BridgeQuoteParams,
  BridgeStatus,
  ChainId,
  TokenSymbol,
  UnsignedTx,
} from '@/types/shared';

/**
 * Optional context for status polling. Some bridges (e.g. NEAR Intents) track
 * delivery by a deposit address or an order id rather than the source tx hash. Callers pass
 * what they have; plugins that don't need it ignore it.
 */
export interface BridgeStatusContext {
  depositAddress?: string;
  /** Across. */
  orderId?: string;
}

export interface BridgePlugin {
  id: BridgeId;
  displayName: string;
  supportedTokens: TokenSymbol[];
  supportedRoutes: Array<{ from: ChainId; to: ChainId }>;
  /**
   * Why Verdant cannot yet see a transfer through to the end. Such a bridge is
   * never offered or signed: a step on it would take the funds and not finish.
   */
  unavailableReason?: string;
  getQuote(params: BridgeQuoteParams): Promise<BridgeQuote | null>;
  /** Every transaction the bridge needs, in order: any token approval, then the transfer. */
  buildBridgeTx(quote: BridgeQuote): Promise<UnsignedTx[]>;
  pollStatus(
    txHash: string,
    fromChain: ChainId,
    context?: BridgeStatusContext,
  ): Promise<BridgeStatus>;
}
