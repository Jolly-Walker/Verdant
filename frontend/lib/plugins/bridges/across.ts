import 'server-only';
import {
  encodeFunctionData,
  formatUnits,
  type Hex,
  isAddressEqual,
  parseAbi,
  zeroAddress,
} from 'viem';
import { z } from 'zod';
import { SUPPORTED_TOKENS } from '@/constants/tokens';
import { getServerEnvOrWarn } from '@/lib/server/env';
import { getChainDisplayName, getExplorerTxUrl } from '@/lib/utils/chains';
import { fetchWithTimeout } from '@/lib/utils/fetch';
import { evmAddressSchema } from '@/lib/validation/primitives';
import {
  ALL_CHAINS,
  type BridgeQuote,
  type BridgeQuoteParams,
  type BridgeStatus,
  type ChainId,
  type UnsignedTx,
} from '@/types/shared';
import type { BridgePlugin, BridgeStatusContext } from '../types/bridge-plugin';
import { buildBridgeApproval } from './approval';

const API_URL = 'https://api.across.to/v1';
const TIMEOUT_MS = 8000;

const CHAIN_IDS: Partial<Record<ChainId, number>> = {
  ethereum: 1,
  arbitrum: 42161,
  base: 8453,
};

/**
 * Where a deposit paid for by an approval goes, on all three networks
 * (https://docs.across.to/contracts). Across may move it. Quotes are then refused
 * until this is updated, which is safer than approving whatever a response names.
 */
const DEPOSIT_CONTRACT = '0xC3C54DEB984E847949CB0400e0baDA8103e1F069';
const DEPOSIT_ABI = parseAbi([
  'function store(bytes32 orderId, address token, uint256 amount) payable',
]);

/**
 * Room for the flat part of the cost, such as destination gas, on top of the
 * user's slippage. Without it a small transfer would never get a quote.
 */
const FLAT_COST_LIMIT_USD = '10';

const orderIdSchema = z.string().regex(/^0x[0-9a-f]{64}$/i);
const amountSchema = z.string().regex(/^\d+$/);
const tokenSchema = z.object({ chainId: z.number(), address: evmAddressSchema });
const accountSchema = z.object({
  address: evmAddressSchema,
  chain: z.object({ chainId: z.number() }),
});

/** The parts of a quote Verdant reads. Any other kind of action fails to parse. */
const quoteSchema = z.object({
  orderId: orderIdSchema,
  expiresAt: z.coerce.date(),
  expectedFillTimeMs: z.number().nonnegative(),
  refundTo: z.array(z.object({ refundAddress: accountSchema })),
  origin: z.object({
    token: tokenSchema,
    amount: amountSchema,
    maxAmount: amountSchema,
    depositor: accountSchema,
  }),
  destination: z.object({
    token: tokenSchema,
    amount: amountSchema,
    minAmount: amountSchema,
    recipient: accountSchema,
  }),
  fee: z.object({
    totalFee: z.object({ amountUsd: z.string().regex(/^\d+(\.\d+)?$/) }),
  }),
  nextActions: z.array(
    z.discriminatedUnion('kind', [
      z.object({
        kind: z.literal('approve_token'),
        chainId: z.number(),
        tokenAddress: evmAddressSchema,
        spender: evmAddressSchema,
      }),
      z.object({
        kind: z.literal('send_transaction'),
        id: z.literal('prefunded-store'),
        chainId: z.number(),
        to: evmAddressSchema,
        data: z.string(),
        value: amountSchema,
      }),
    ]),
  ),
});
type AcrossQuote = z.infer<typeof quoteSchema>;

const transferSchema = z.object({
  status: z.object({
    state: z.enum(['pending', 'completed', 'refunded', 'failed']),
    reason: z.string().nullish(),
  }),
  transactions: z
    .array(
      z.object({
        type: z.string(),
        transaction: z.object({ txnRef: z.string(), chainId: z.number() }),
      }),
    )
    .default([]),
});

/** What the deposit is built from. It is stored as JSON, so amounts are strings. */
const rawQuoteSchema = z.object({
  orderId: orderIdSchema,
  originChainId: z.number(),
  recipientAddress: evmAddressSchema,
  tokenSymbol: z.string(),
  inputToken: evmAddressSchema,
  inputAmount: amountSchema,
  deposit: z.object({ to: evmAddressSchema, data: z.string(), value: amountSchema }),
});
type AcrossRawQuote = z.infer<typeof rawQuoteSchema>;

interface Side {
  chainId: number;
  address: string;
}

const isSameAddress = (a: string, b: string) => isAddressEqual(a as Hex, b as Hex);
const isSame = (a: Side, b: Side) => a.chainId === b.chainId && isSameAddress(a.address, b.address);

/** The token on both networks. Across writes ETH as the zero address. */
function tokenSides({ token, fromChain, toChain }: BridgeQuoteParams): [Side, Side] | null {
  const [from, to] = [fromChain, toChain].map((chain) => {
    const chainId = CHAIN_IDS[chain];
    const address = token === 'ETH' ? zeroAddress : SUPPORTED_TOKENS[token]?.addresses[chain];
    return chainId && address ? { chainId, address } : null;
  });
  return from && to ? [from, to] : null;
}

/** Why this deposit is not exactly the one asked for, or null. */
function depositMismatch(raw: AcrossRawQuote): string | null {
  const { orderId, inputToken, inputAmount, deposit } = raw;
  const isNative = isSameAddress(inputToken, zeroAddress);
  if (!isSameAddress(deposit.to, DEPOSIT_CONTRACT)) return 'an unknown deposit contract';
  if (deposit.value !== (isNative ? inputAmount : '0')) return 'another ETH value';

  // For ETH the value is the amount, and the calldata may leave its own at zero.
  const amounts = isNative ? [0n, BigInt(inputAmount)] : [BigInt(inputAmount)];
  const isExpected = amounts.some(
    (amount) =>
      deposit.data.toLowerCase() ===
      encodeFunctionData({
        abi: DEPOSIT_ABI,
        functionName: 'store',
        args: [orderId as Hex, inputToken as Hex, amount],
      }).toLowerCase(),
  );
  return isExpected ? null : 'calldata for another deposit';
}

/**
 * Why a quote is not for the transfer asked for, or null. The calldata names only
 * the order, so who receives what is checked in the quote's own terms.
 */
function quoteMismatch(
  quote: AcrossQuote,
  params: BridgeQuoteParams,
  from: Side,
  to: Side,
): string | null {
  const { origin, destination, nextActions } = quote;
  const user = params.recipientAddress;
  const isUserOn = (a: z.infer<typeof accountSchema>, chainId: number) =>
    isSame({ chainId: a.chain.chainId, address: a.address }, { chainId, address: user });

  if (!isSame(origin.token, from)) return 'another token to send';
  if (!isSame(destination.token, to)) return 'another token to receive';
  if (origin.amount !== params.amount || origin.maxAmount !== params.amount)
    return 'another amount';
  if (!isUserOn(origin.depositor, from.chainId)) return 'another payer';
  if (!isUserOn(destination.recipient, to.chainId)) return 'another recipient';
  if (!quote.refundTo.every((r) => isSameAddress(r.refundAddress.address, user)))
    return 'a refund to another address';

  const least = BigInt(destination.minAmount);
  if (least <= 0n || least > BigInt(destination.amount)) return 'no usable guaranteed amount';

  if (nextActions.some((a) => a.chainId !== from.chainId)) return 'a step on another network';
  for (const a of nextActions) {
    if (a.kind !== 'approve_token') continue;
    if (!isSameAddress(a.tokenAddress, from.address) || !isSameAddress(a.spender, DEPOSIT_CONTRACT))
      return 'an approval for something else';
  }
  return null;
}

/** Calls Across with the key. Null when there is no key, so Across is left out. */
async function callAcross(path: string, body?: object): Promise<Response | null> {
  const key = getServerEnvOrWarn(
    'ACROSS_API_KEY',
    'Across is not offered as a bridge, and its transfers cannot be followed.',
  );
  if (!key) return null;
  return fetchWithTimeout(`${API_URL}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${key}`,
      ...(body && { 'Content-Type': 'application/json' }),
    },
    body: body && JSON.stringify(body),
    cache: 'no-store',
    timeout: TIMEOUT_MS,
  });
}

export const acrossBridgePlugin: BridgePlugin = {
  id: 'across',
  displayName: 'Across Protocol',
  supportedTokens: ['ETH', 'USDC', 'USDT', 'WBTC'],
  supportedRoutes: [
    { from: 'ethereum', to: 'arbitrum' },
    { from: 'arbitrum', to: 'ethereum' },
    { from: 'ethereum', to: 'base' },
    { from: 'base', to: 'ethereum' },
    { from: 'arbitrum', to: 'base' },
    { from: 'base', to: 'arbitrum' },
  ],

  async getQuote(params: BridgeQuoteParams): Promise<BridgeQuote | null> {
    const { token, amount, recipientAddress, slippagePercent } = params;
    const sides = this.supportedTokens.includes(token) && tokenSides(params);
    if (!sides) return null;
    const [from, to] = sides;

    try {
      const response = await callAcross('/quotes', {
        origin: { token: from, amount, depositor: recipientAddress },
        destination: { token: to, recipient: recipientAddress },
        amountType: 'exact_input',
        // An approval and a transaction, both of which can be simulated. Never a signature.
        capabilities: {
          operations: [
            { kind: 'approve_token', ecosystem: 'evm' },
            { kind: 'send_transaction', ecosystem: 'evm' },
          ],
        },
        authorizationPolicy: { allowedTypes: ['approval'], approvalAmount: 'exact' },
        // Between what is sent and the least that may arrive
        maxFee: { bps: Math.round(slippagePercent * 100), fixedUsd: FLAT_COST_LIMIT_USD },
      });
      if (!response) return null;
      if (!response.ok) {
        console.error(`Across did not quote (${response.status}):`, await response.text());
        return null;
      }

      const quote = quoteSchema.parse(await response.json());
      const deposits = quote.nextActions.filter((a) => a.kind === 'send_transaction');
      if (deposits.length !== 1) throw new Error('Across returned a quote without one deposit');
      const [{ to: contract, data, value }] = deposits;
      const rawQuote: AcrossRawQuote = {
        orderId: quote.orderId,
        originChainId: from.chainId,
        recipientAddress,
        tokenSymbol: token,
        inputToken: from.address,
        inputAmount: amount,
        deposit: { to: contract, data, value },
      };
      const mismatch = quoteMismatch(quote, params, from, to) ?? depositMismatch(rawQuote);
      if (mismatch) throw new Error(`Across returned a quote with ${mismatch}`);

      return {
        bridgeId: 'across',
        feeUsd: Number(quote.fee.totalFee.amountUsd),
        estimatedTimeSeconds: Math.ceil(quote.expectedFillTimeMs / 1000),
        expectedOutputAmount: quote.destination.amount,
        minOutputAmount: quote.destination.minAmount,
        slippagePercent,
        expiresAt: quote.expiresAt,
        rawQuote,
      };
    } catch (error) {
      console.error('Error fetching Across quote:', error);
      return null;
    }
  },

  async buildBridgeTx(quote: BridgeQuote): Promise<UnsignedTx[]> {
    // Checked again: since getQuote it may have been through a cache or a client.
    const raw = rawQuoteSchema.parse(quote.rawQuote);
    const mismatch = depositMismatch(raw);
    if (mismatch) throw new Error(`This Across quote has ${mismatch}`);

    const { originChainId: chainId, inputToken, tokenSymbol } = raw;
    const amount = BigInt(raw.inputAmount);
    const decimals = SUPPORTED_TOKENS[tokenSymbol === 'ETH' ? 'WETH' : tokenSymbol].decimals;
    const deposit: UnsignedTx = {
      chainId,
      to: DEPOSIT_CONTRACT,
      data: raw.deposit.data,
      value: BigInt(raw.deposit.value),
      description: `Bridge ${formatUnits(amount, decimals)} ${tokenSymbol} via Across`,
    };
    if (isSameAddress(inputToken, zeroAddress)) return [deposit];
    return [
      buildBridgeApproval({
        chainId,
        tokenAddress: inputToken,
        spender: DEPOSIT_CONTRACT,
        amount,
        symbol: tokenSymbol,
        bridgeName: 'Across',
      }),
      deposit,
    ];
  },

  async pollStatus(
    _txHash: string,
    _fromChain: ChainId,
    context?: BridgeStatusContext,
  ): Promise<BridgeStatus> {
    const orderId = orderIdSchema.safeParse(context?.orderId);
    if (!orderId.success) {
      console.error('Cannot follow an Across transfer without its order id');
      return { status: 'pending' };
    }

    try {
      const response = await callAcross(`/transfers/${orderId.data}`);
      // A new transfer is not listed for a while, so not found means not yet.
      if (!response?.ok) return { status: 'pending' };
      const { status, transactions } = transferSchema.parse(await response.json());
      if (status.state === 'pending') return { status: 'pending' };

      const type = status.state === 'completed' ? 'fill' : 'refund';
      const tx = transactions.find((t) => t.type === type)?.transaction;
      const chain = ALL_CHAINS.find((id) => tx && CHAIN_IDS[id] === tx.chainId);
      const trackingUrl = tx && chain && getExplorerTxUrl(chain, tx.txnRef);

      if (status.state === 'completed') {
        return { status: 'complete', destinationTxHash: tx?.txnRef, trackingUrl };
      }
      // A refund can be paid on either network.
      const where = chain ? ` on ${getChainDisplayName(chain)}` : '';
      return {
        status: 'failed',
        errorMessage:
          status.state === 'refunded'
            ? `Across could not complete this transfer and has returned the funds to your wallet${where}.`
            : 'Across reports that this transfer did not start and that it did not take the funds. Check your wallet before you go on.',
        trackingUrl,
      };
    } catch (error) {
      console.error('Error polling Across bridge status:', error);
      return { status: 'pending' };
    }
  },
};
