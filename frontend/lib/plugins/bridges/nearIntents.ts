import 'server-only';
import { encodeFunctionData, erc20Abi, formatUnits, type Hex } from 'viem';
import { BRIDGE_QUOTE_TTL_MS } from '@/constants/bridges';
import { SUPPORTED_TOKENS } from '@/constants/tokens';
import { fetchTokenPrices } from '@/lib/data/prices';
import { fetchWithTimeout } from '@/lib/utils/fetch';
import type {
  BridgeQuote,
  BridgeQuoteParams,
  BridgeStatus,
  ChainId,
  UnsignedTx,
} from '@/types/shared';
import { evmChainId } from '../chains/metadata';
import type { BridgePlugin, BridgeStatusContext } from '../types/bridge-plugin';

const DEFUSE_RPC_URL = 'https://bridge.chaindefuser.com/rpc';
const ONECLICK_API = 'https://1click.chaindefuser.com';

const DEFUSE_CHAINS: Partial<Record<ChainId, string>> = {
  ethereum: 'eth:1',
  arbitrum: 'eth:42161',
  base: 'eth:8453',
};

/** An estimate, because the service does not say what it charges. */
const ESTIMATED_FEE_BPS = 30n;

interface NearIntentsRawQuote {
  depositAddress: string;
  fromChain: ChainId;
  token: string;
  amount: string;
  recipientAddress: string;
}

const fetchPrice = (id: string) =>
  fetchTokenPrices([id]).then(
    (prices) => prices[id],
    () => null,
  );

export const nearIntentsBridgePlugin: BridgePlugin = {
  id: 'nearIntents',
  displayName: 'NEAR Intents (Defuse)',
  supportedTokens: ['ETH', 'USDC'],
  supportedRoutes: [
    { from: 'ethereum', to: 'solana' },
    { from: 'arbitrum', to: 'solana' },
    { from: 'base', to: 'solana' },
  ],

  async getQuote(params: BridgeQuoteParams): Promise<BridgeQuote | null> {
    const { fromChain, toChain, token, amount, recipientAddress } = params;

    if (!this.supportedTokens.includes(token)) return null;
    if (toChain !== 'solana') return null;
    const defuseChain = DEFUSE_CHAINS[fromChain];
    if (!defuseChain) return null;

    try {
      const response = await fetchWithTimeout(DEFUSE_RPC_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'deposit_address',
          params: [{ account_id: recipientAddress, chain: defuseChain }],
        }),
        timeout: 8000,
      });

      if (!response.ok) return null;
      const data = await response.json();
      if (data.error || !data.result) return null;

      const depositAddress = data.result;

      const listed = SUPPORTED_TOKENS[token];
      const fee = (BigInt(amount) * ESTIMATED_FEE_BPS) / 10000n;
      const feeTokens = Number(formatUnits(fee, listed?.decimals ?? 18));
      const price = listed ? await fetchPrice(`coingecko:${listed.coingeckoId}`) : null;

      return {
        bridgeId: 'nearIntents',
        feeUsd: feeTokens * (price || 1),
        estimatedTimeSeconds: 60,
        expectedOutputAmount: (BigInt(amount) - fee).toString(),
        slippagePercent: params.slippagePercent,
        expiresAt: new Date(Date.now() + BRIDGE_QUOTE_TTL_MS),
        rawQuote: {
          depositAddress,
          fromChain,
          token,
          amount,
          recipientAddress,
        },
      };
    } catch (error) {
      console.error('[nearIntents] getQuote failed:', error);
      return null;
    }
  },

  async buildBridgeTx(quote: BridgeQuote): Promise<UnsignedTx[]> {
    const raw = quote.rawQuote as NearIntentsRawQuote;
    const { depositAddress, fromChain, token, amount } = raw;
    const chainId = evmChainId(fromChain);
    if (!chainId) throw new Error(`Unsupported chain ${fromChain}`);

    if (token === 'ETH') {
      return [
        {
          chainId,
          to: depositAddress,
          data: '0x',
          value: BigInt(amount),
          description: `Bridge ETH to Solana via NEAR Intents`,
        },
      ];
    }

    const tokenConfig = SUPPORTED_TOKENS[token];
    const tokenAddress = tokenConfig?.addresses[fromChain];
    if (!tokenAddress) throw new Error(`Unsupported token ${token} on ${fromChain}`);

    const data = encodeFunctionData({
      abi: erc20Abi,
      functionName: 'transfer',
      args: [depositAddress as Hex, BigInt(amount)],
    });

    return [
      {
        chainId,
        to: tokenAddress,
        data,
        value: BigInt(0),
        description: `Bridge ${token} to Solana via NEAR Intents`,
      },
    ];
  },

  async pollStatus(
    _txHash: string,
    _fromChain: ChainId,
    context?: BridgeStatusContext,
  ): Promise<BridgeStatus> {
    const trackingUrl = 'https://explorer.near-intents.org';
    const depositAddress = context?.depositAddress;

    if (!depositAddress) return { status: 'pending', trackingUrl };

    try {
      const res = await fetchWithTimeout(
        `${ONECLICK_API}/v0/status?depositAddress=${encodeURIComponent(depositAddress)}`,
        { timeout: 8000, cache: 'no-store' },
      );
      if (!res.ok) return { status: 'pending', trackingUrl };

      const data = await res.json();
      switch (data?.status) {
        case 'SUCCESS': {
          const destHash =
            data.swapDetails?.destinationChainTxHashes?.[0]?.hash ??
            data.swapDetails?.destinationTxHash;
          return { status: 'complete', destinationTxHash: destHash, trackingUrl };
        }
        case 'FAILED':
          return { status: 'failed', errorMessage: 'NEAR Intents swap failed', trackingUrl };
        case 'REFUNDED':
          return {
            status: 'failed',
            errorMessage: 'NEAR Intents swap was refunded to origin',
            trackingUrl,
          };
        default:
          return { status: 'pending', trackingUrl };
      }
    } catch (e) {
      console.error('[nearIntents] pollStatus failed:', e);
      return { status: 'pending', trackingUrl };
    }
  },
};
