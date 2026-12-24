import type { DefillamaPool } from '@/lib/data/defillama';
import type {
  ChainId,
  ProtocolId,
  RawPosition,
  Reward,
  TxBuildParams,
  UnsignedTx,
} from '@/types/shared';

interface PositionFetcher {
  fetchPositions(address: string, chain: ChainId): Promise<RawPosition[]>;
}

interface TxBuilder {
  buildTx(params: TxBuildParams): Promise<UnsignedTx[]>;
}

export interface RewardFetcher {
  fetchRewards(address: string, chain: ChainId): Promise<Reward[]>;
  buildClaimTx(params: { address: string; chain: ChainId }): Promise<UnsignedTx[]>;
}

/** A pool in DefiLlama's feed whose rate a deposit through the plugin would earn. */
export interface DepositTarget {
  pool: DefillamaPool;
  token: string;
  /** Tells it apart from the protocol's other pools. */
  name: string;
  receiptToken: string;
  vaultAddress?: string;
}

export interface RewardSource {
  supportedChains: ChainId[];
  rewards?: RewardFetcher;
}

export interface ProtocolPlugin extends RewardSource {
  id: ProtocolId;
  displayName: string;
  /** Its project in DefiLlama's feed. Left out when each vault is looked up by its own pool. */
  defillamaSlug?: string;
  /**
   * Which of `pools` a deposit can go to. They are all of the project's pools on `chain`,
   * including ones too small to offer. Left out when the project's pools take no deposits.
   */
  findDepositTargets?(pools: DefillamaPool[], chain: ChainId): Promise<DepositTarget[]>;
  fetcher: PositionFetcher;
  builder: TxBuilder;
  /** Why live mode cannot use it yet, from `PROTOCOL_DISPLAY_MAP`. */
  unavailableReason?: string;
}
