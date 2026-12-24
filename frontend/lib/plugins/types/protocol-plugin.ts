import type {
  ChainId,
  PositionType,
  ProtocolId,
  RawPosition,
  Reward,
  TxBuildParams,
  UnsignedTx,
} from '@/types/shared';

export interface ClaimParams {
  address: string;
  chain: ChainId;
  // Additional params if needed
}

export interface PositionFetcher {
  fetchPositions(address: string, chain: ChainId): Promise<RawPosition[]>;
}

export interface TxBuilder {
  buildTx(params: TxBuildParams): Promise<UnsignedTx[]>;
  describeAction(params: TxBuildParams): string;
}

export interface RewardFetcher {
  fetchRewards(address: string, chain: ChainId): Promise<Reward[]>;
  buildClaimTx(params: ClaimParams): Promise<UnsignedTx[]>;
}

export interface ProtocolAddresses {
  poolAddress?: string;
  [key: string]: string | undefined;
}

export interface ProtocolPlugin {
  id: ProtocolId;
  displayName: string;
  supportedChains: ChainId[];
  supportedPositionTypes: PositionType[];
  /** Its project in DefiLlama's feed. Left out when each vault is looked up by its own pool. */
  defillamaSlug?: string;
  addresses: Partial<Record<ChainId, ProtocolAddresses>>;
  fetcher: PositionFetcher;
  builder: TxBuilder;
  /** Why live mode cannot use it yet, from `PROTOCOL_DISPLAY_MAP`. */
  unavailableReason?: string;
  rewards?: RewardFetcher;
}
