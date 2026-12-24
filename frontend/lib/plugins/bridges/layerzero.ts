import 'server-only';
import { encodeFunctionData, formatUnits, type Hex, pad, parseAbi } from 'viem';
import { BRIDGE_QUOTE_TTL_MS } from '@/constants/bridges';
import { SUPPORTED_TOKENS } from '@/constants/tokens';
import { fetchTokenPrices } from '@/lib/data/prices';
import { getExplorerTxUrl } from '@/lib/utils/chains';
import { fetchWithTimeout } from '@/lib/utils/fetch';
import type {
  BridgeQuote,
  BridgeQuoteParams,
  BridgeStatus,
  ChainId,
  UnsignedTx,
} from '@/types/shared';
import { evmChainId } from '../chains/metadata';
import type { BridgePlugin } from '../types/bridge-plugin';
import { buildBridgeApproval } from './approval';

/** Circle's CCTP v2 contract, at the same address on every EVM chain. */
const TOKEN_MESSENGER_V2 = '0x28b5a0e9C621a5BadaA536219b3a228C8168cf5d';

const CIRCLE_IRIS_API = 'https://iris-api.circle.com';

/** Circle's own number for each chain. */
const CIRCLE_DOMAINS: Partial<Record<ChainId, number>> = {
  ethereum: 0,
  arbitrum: 3,
  base: 6,
};

/** Circle's code for a transfer that waits until the source chain cannot undo it. */
const STANDARD_FINALITY_THRESHOLD = 2000;
const STANDARD_TRANSFER_SECONDS = 19 * 60;

const ANYONE_MAY_MINT = pad('0x', { size: 32 });

const TOKEN_MESSENGER_V2_ABI = parseAbi([
  'function depositForBurn(uint256 amount, uint32 destinationDomain, bytes32 mintRecipient, address burnToken, bytes32 destinationCaller, uint256 maxFee, uint32 minFinalityThreshold)',
]);

interface LayerZeroRawQuote {
  destDomain: number;
  fromChain: ChainId;
  toChain: ChainId;
  amount: string;
  recipientAddress: string;
  /** In USDC base units. */
  maxFee: string;
  minFinalityThreshold: number;
}

interface CircleFee {
  finalityThreshold: number;
  /** In basis points. */
  minimumFee: number;
}

/** Zero, the usual fee of a standard transfer, when Circle does not answer. */
async function fetchFeeBps(fromDomain: number, toDomain: number): Promise<number> {
  try {
    const res = await fetchWithTimeout(
      `${CIRCLE_IRIS_API}/v2/burn/USDC/fees/${fromDomain}/${toDomain}`,
      { timeout: 8000 },
    );
    if (!res.ok) return 0;
    const fees: CircleFee[] = await res.json();
    const standard =
      fees.find((f) => f.finalityThreshold >= STANDARD_FINALITY_THRESHOLD) ?? fees[0];
    return Number.isFinite(standard?.minimumFee) ? standard.minimumFee : 0;
  } catch (e) {
    console.warn('[layerzero] CCTP fee lookup failed, assuming 0 bps:', e);
    return 0;
  }
}

export const layerzeroBridgePlugin: BridgePlugin = {
  id: 'layerzero',
  displayName: 'LayerZero V2 (CCTP)',
  supportedTokens: ['USDC'],
  unavailableReason:
    'Circle releases the USDC only after a second transaction on the destination network, which Verdant does not send yet.',
  supportedRoutes: [
    { from: 'ethereum', to: 'arbitrum' },
    { from: 'arbitrum', to: 'ethereum' },
    { from: 'ethereum', to: 'base' },
    { from: 'base', to: 'ethereum' },
    { from: 'arbitrum', to: 'base' },
    { from: 'base', to: 'arbitrum' },
  ],

  async getQuote(params: BridgeQuoteParams): Promise<BridgeQuote | null> {
    const { fromChain, toChain, token, amount } = params;

    if (token !== 'USDC') return null;
    const srcDomain = CIRCLE_DOMAINS[fromChain];
    const destDomain = CIRCLE_DOMAINS[toChain];
    if (srcDomain === undefined || destDomain === undefined) return null;

    const [feeBps, prices] = await Promise.all([
      fetchFeeBps(srcDomain, destDomain),
      fetchTokenPrices(['coingecko:usd-coin']).catch((): Record<string, number> => ({})),
    ]);
    const sent = BigInt(amount);
    const fee = (sent * BigInt(Math.round(feeBps))) / 10000n;
    const usdcPrice = prices['coingecko:usd-coin'] || 1;

    return {
      bridgeId: 'layerzero',
      feeUsd: Number(formatUnits(fee, SUPPORTED_TOKENS.USDC.decimals)) * usdcPrice,
      estimatedTimeSeconds: STANDARD_TRANSFER_SECONDS,
      expectedOutputAmount: (sent - fee).toString(),
      slippagePercent: params.slippagePercent,
      expiresAt: new Date(Date.now() + BRIDGE_QUOTE_TTL_MS),
      rawQuote: {
        destDomain,
        fromChain,
        toChain,
        amount,
        recipientAddress: params.recipientAddress,
        maxFee: fee.toString(),
        minFinalityThreshold: STANDARD_FINALITY_THRESHOLD,
      },
    };
  },

  async buildBridgeTx(quote: BridgeQuote): Promise<UnsignedTx[]> {
    const raw = quote.rawQuote as LayerZeroRawQuote;
    const { destDomain, fromChain, amount, recipientAddress } = raw;
    const chainId = evmChainId(fromChain);
    if (!chainId) throw new Error(`Unsupported chain ${fromChain}`);

    const tokenConfig = SUPPORTED_TOKENS.USDC;
    const tokenAddress = tokenConfig?.addresses[fromChain];
    if (!tokenAddress) throw new Error(`USDC not supported on ${fromChain}`);

    const mintRecipient = pad(recipientAddress as Hex, { size: 32 });

    const data = encodeFunctionData({
      abi: TOKEN_MESSENGER_V2_ABI,
      functionName: 'depositForBurn',
      args: [
        BigInt(amount),
        destDomain,
        mintRecipient,
        tokenAddress as Hex,
        ANYONE_MAY_MINT,
        BigInt(raw.maxFee ?? '0'),
        raw.minFinalityThreshold ?? STANDARD_FINALITY_THRESHOLD,
      ],
    });

    return [
      buildBridgeApproval({
        chainId,
        tokenAddress,
        spender: TOKEN_MESSENGER_V2,
        amount: BigInt(amount),
        symbol: 'USDC',
        bridgeName: 'Circle CCTP',
      }),
      {
        chainId,
        to: TOKEN_MESSENGER_V2,
        data,
        value: BigInt(0),
        description: `Bridge USDC via LayerZero CCTP`,
      },
    ];
  },

  async pollStatus(txHash: string, fromChain: ChainId): Promise<BridgeStatus> {
    const srcDomain = CIRCLE_DOMAINS[fromChain];
    const trackingUrl = getExplorerTxUrl(fromChain, txHash);
    if (srcDomain === undefined) return { status: 'pending', trackingUrl };

    try {
      const res = await fetchWithTimeout(
        `${CIRCLE_IRIS_API}/v2/messages/${srcDomain}?transactionHash=${txHash}`,
        { timeout: 8000, cache: 'no-store' },
      );
      if (!res.ok) return { status: 'pending', trackingUrl };

      const data = await res.json();
      const message = Array.isArray(data?.messages) ? data.messages[0] : undefined;
      if (!message) return { status: 'pending', trackingUrl };

      if (message.status === 'complete' && message.attestation && message.attestation !== '0x') {
        return {
          status: 'complete',
          destinationTxHash: message.forwardTxHash,
          trackingUrl,
        };
      }

      return { status: 'pending', trackingUrl };
    } catch (e) {
      console.error('[layerzero] pollStatus failed:', e);
      return { status: 'pending', trackingUrl };
    }
  },
};
