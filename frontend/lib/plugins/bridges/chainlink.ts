import 'server-only';
import {
  concat,
  encodeAbiParameters,
  encodeFunctionData,
  formatUnits,
  type Hex,
  parseAbi,
  parseAbiParameters,
  zeroAddress,
} from 'viem';
import { BRIDGE_QUOTE_TTL_MS } from '@/constants/bridges';
import { SUPPORTED_TOKENS } from '@/constants/tokens';
import { getNativeAssetPrice } from '@/lib/data/prices';
import { getPublicClient } from '@/lib/server/rpc';
import { getChainId } from '@/lib/utils/chains';
import type {
  BridgeQuote,
  BridgeQuoteParams,
  BridgeStatus,
  ChainId,
  UnsignedTx,
} from '@/types/shared';
import type { BridgePlugin } from '../types/bridge-plugin';
import { buildBridgeApproval } from './approval';

/** From docs.chain.link/ccip/directory/mainnet, like the selectors. */
const CCIP_ROUTERS: Partial<Record<ChainId, string>> = {
  ethereum: '0x80226fc0Ee2b096224EeAc085Bb9a8cba1146f7D',
  arbitrum: '0x141fa059441E0ca23ce184B6A78bafD2A517DdE8',
  base: '0x881e3A65B4d4a04dD529061dd0071cf975F58bCD',
};

const CCIP_SELECTORS: Partial<Record<ChainId, bigint>> = {
  ethereum: 5009297550715157269n,
  arbitrum: 4949039107694359620n,
  base: 15971525489660198786n,
};

const ROUTER_ABI = parseAbi([
  'struct TokenAmount { address token; uint256 amount; }',
  'struct Message { bytes receiver; bytes data; TokenAmount[] tokenAmounts; address feeToken; bytes extraArgs; }',
  'function getFee(uint64 destinationChainSelector, Message message) view returns (uint256 fee)',
  'function ccipSend(uint64 destinationChainSelector, Message message) payable returns (bytes32)',
]);

const EVM_EXTRA_ARGS_V1_TAG = '0x97a65719';
const DESTINATION_GAS_LIMIT = 200_000n;
const PAY_FEE_IN_NATIVE = zeroAddress;

function buildMessage(amount: string, recipientAddress: string, tokenAddress: string) {
  return {
    receiver: encodeAbiParameters(parseAbiParameters('address'), [recipientAddress as Hex]),
    data: '0x' as const,
    tokenAmounts: [{ token: tokenAddress as Hex, amount: BigInt(amount) }],
    feeToken: PAY_FEE_IN_NATIVE,
    extraArgs: concat([
      EVM_EXTRA_ARGS_V1_TAG,
      encodeAbiParameters(parseAbiParameters('uint256'), [DESTINATION_GAS_LIMIT]),
    ]),
  };
}

const readFee = (
  chain: ChainId,
  router: string,
  selector: bigint,
  message: ReturnType<typeof buildMessage>,
) =>
  getPublicClient(chain).readContract({
    address: router as Hex,
    abi: ROUTER_ABI,
    functionName: 'getFee',
    args: [selector, message],
  });

interface ChainlinkRawQuote {
  /** A uint64 as text, because a quote travels as JSON. */
  destSelector: string;
  fromChain: ChainId;
  toChain: ChainId;
  token: string;
  amount: string;
  recipientAddress: string;
}

export const chainlinkBridgePlugin: BridgePlugin = {
  id: 'chainlink',
  displayName: 'Chainlink CCIP',
  /** Not ETH: the router keeps all the ETH it is sent as its fee. */
  supportedTokens: ['USDC', 'LINK'],
  unavailableReason: 'Verdant cannot tell yet when a Chainlink CCIP transfer has arrived.',
  supportedRoutes: [
    { from: 'ethereum', to: 'arbitrum' },
    { from: 'arbitrum', to: 'ethereum' },
    { from: 'ethereum', to: 'base' },
    { from: 'base', to: 'ethereum' },
    { from: 'arbitrum', to: 'base' },
    { from: 'base', to: 'arbitrum' },
  ],

  async getQuote(params: BridgeQuoteParams): Promise<BridgeQuote | null> {
    const { fromChain, toChain, token, amount, recipientAddress } = params;
    if (!this.supportedTokens.includes(token)) return null;
    const destSelector = CCIP_SELECTORS[toChain];
    if (!destSelector) return null;
    const routerAddress = CCIP_ROUTERS[fromChain];
    if (!routerAddress) return null;

    const tokenConfig = SUPPORTED_TOKENS[token];
    const tokenAddress = tokenConfig?.addresses[fromChain];
    if (!tokenAddress) return null;

    let feeUsd: number;
    try {
      const message = buildMessage(amount, recipientAddress, tokenAddress);
      const fee = await readFee(fromChain, routerAddress, destSelector, message);
      feeUsd = Number(formatUnits(fee, 18)) * (await getNativeAssetPrice(fromChain).catch(() => 0));
    } catch (e) {
      console.error('[chainlink] getFee quote failed:', e);
      return null;
    }

    return {
      bridgeId: 'chainlink',
      feeUsd,
      estimatedTimeSeconds: 15 * 60,
      expectedOutputAmount: amount,
      slippagePercent: params.slippagePercent,
      expiresAt: new Date(Date.now() + BRIDGE_QUOTE_TTL_MS),
      rawQuote: {
        destSelector: destSelector.toString(),
        fromChain,
        toChain,
        token,
        amount,
        recipientAddress,
      },
    };
  },

  async buildBridgeTx(quote: BridgeQuote): Promise<UnsignedTx[]> {
    const raw = quote.rawQuote as ChainlinkRawQuote;
    const { fromChain, token, amount, recipientAddress } = raw;
    const destSelector = BigInt(raw.destSelector);
    const routerAddress = CCIP_ROUTERS[fromChain];
    if (!routerAddress) throw new Error(`No CCIP router for ${fromChain}`);

    const tokenConfig = SUPPORTED_TOKENS[token];
    const tokenAddress = tokenConfig?.addresses[fromChain];
    if (!tokenAddress) throw new Error(`Token ${token} not supported on ${fromChain}`);

    const message = buildMessage(amount, recipientAddress, tokenAddress);
    const fee = await readFee(fromChain, routerAddress, destSelector, message);
    const data = encodeFunctionData({
      abi: ROUTER_ABI,
      functionName: 'ccipSend',
      args: [destSelector, message],
    });

    const chainId = getChainId(fromChain);
    return [
      buildBridgeApproval({
        chainId,
        tokenAddress,
        spender: routerAddress,
        amount: BigInt(amount),
        symbol: token,
        bridgeName: 'Chainlink CCIP',
      }),
      {
        chainId,
        to: routerAddress,
        data,
        value: fee,
        description: `Bridge ${token} via Chainlink CCIP`,
      },
    ];
  },

  /** Sees only a failed send, because CCIP has no public API that tells of a delivery. */
  async pollStatus(txHash: string, fromChain: ChainId): Promise<BridgeStatus> {
    const trackingUrl = `https://ccip.chain.link/tx/${txHash}`;
    try {
      const client = getPublicClient(fromChain);
      const receipt = await client.getTransactionReceipt({ hash: txHash as Hex });
      if (receipt?.status === 'reverted') {
        return {
          status: 'failed',
          errorMessage: 'CCIP send reverted on the source chain',
          trackingUrl,
        };
      }
      return { status: 'pending', trackingUrl };
    } catch {
      return { status: 'pending', trackingUrl };
    }
  },
};
