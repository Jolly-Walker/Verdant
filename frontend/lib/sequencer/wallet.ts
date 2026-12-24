import { Connection, VersionedTransaction } from '@solana/web3.js';
import type { Hex } from 'viem';
import type { Config } from 'wagmi';
import { getAccount, getPublicClient } from 'wagmi/actions';
import { getChainDisplayName } from '@/lib/utils/chains';
import type { ChainId, UnsignedTx } from '@/types/shared';

/** What the sequencer asks of a wallet and the chain behind it. Browser only. */

type EvmChain = Exclude<ChainId, 'solana'>;

export const EVM_CHAIN_IDS = {
  ethereum: 1,
  arbitrum: 42161,
  base: 8453,
} as const satisfies Record<EvmChain, number>;

type EvmChainId = (typeof EVM_CHAIN_IDS)[EvmChain];

/** `voided` says why the transaction did nothing, when it did nothing. */
export type MinedOutcome =
  | { txHash: string; voided?: undefined }
  | { voided: string; txHash?: undefined };

/** Asks the wallet to move to the step's network, if it is on another one. */
export async function requireNetwork(
  config: Config,
  chain: EvmChain,
  switchChain: (args: { chainId: EvmChainId }) => Promise<unknown>,
): Promise<void> {
  const chainId = EVM_CHAIN_IDS[chain];
  if (getAccount(config).chainId === chainId) return;
  try {
    await switchChain({ chainId });
  } catch (err) {
    console.error('Network switch failed:', err);
    const name = getChainDisplayName(chain);
    throw new Error(
      isUserRejection(err)
        ? `This step runs on ${name}, and your wallet stayed on another network. Nothing was sent. Sign again and accept the switch.`
        : `Your wallet could not switch to ${name}. Nothing was sent. Switch it to ${name} yourself, then sign again.`,
    );
  }
}

/** Waits for a transaction, following it if the wallet speeds it up or cancels it. */
export async function waitUntilMined(
  config: Config,
  chainId: EvmChainId,
  txHash: string,
): Promise<MinedOutcome> {
  const client = getPublicClient(config, { chainId });
  if (!client) throw new Error(`No client for chain ${chainId}`);
  let replaced: 'cancelled' | 'replaced' | 'repriced' | undefined;
  const receipt = await client.waitForTransactionReceipt({
    hash: txHash as Hex,
    onReplaced: ({ reason }) => {
      replaced = reason;
    },
  });
  if (replaced === 'cancelled') {
    return { voided: 'You cancelled this transaction in your wallet, so it moved no funds.' };
  }
  if (replaced === 'replaced') {
    return { voided: 'Your wallet sent a different transaction in place of this one.' };
  }
  if (receipt.status === 'reverted') {
    return { voided: 'The transaction failed on-chain. It moved no funds, but its gas was spent.' };
  }
  return { txHash: receipt.transactionHash };
}

const solanaConnection = () =>
  new Connection(process.env.NEXT_PUBLIC_SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com');

export async function sendOnSolana(
  tx: UnsignedTx,
  sign: ((tx: VersionedTransaction) => Promise<VersionedTransaction>) | undefined,
): Promise<string> {
  if (!sign) throw new NotSentError('Connect a Solana wallet that can sign transactions.');
  const signed = await sign(VersionedTransaction.deserialize(Buffer.from(tx.data, 'base64')));
  return solanaConnection().sendRawTransaction(signed.serialize());
}

export async function waitUntilMinedOnSolana(txHash: string): Promise<MinedOutcome> {
  const { value } = await solanaConnection().confirmTransaction(txHash);
  return value?.err
    ? { voided: 'The transaction failed on-chain. It moved no funds.' }
    : { txHash };
}

/** Thrown before anything reached the wallet's send. */
class NotSentError extends Error {}

/** wagmi raises these before it asks the wallet to send. */
const RAISED_BEFORE_SENDING = [
  'ConnectorAccountNotFoundError',
  'ConnectorChainMismatchError',
  'ConnectorNotConnectedError',
];

/**
 * Why a failed send is certain to have sent nothing, or `null` if it is not
 * certain. A wallet that times out or loses its connection may have sent it.
 */
export function whyNothingWasSent(err: unknown, chain: ChainId): string | null {
  if (err instanceof NotSentError) return err.message;
  if (isUserRejection(err)) return 'Transaction cancelled by user. Nothing was sent.';
  const name = causes(err).find((c) => RAISED_BEFORE_SENDING.includes(c.name ?? ''))?.name;
  if (!name) return null;
  return name === 'ConnectorChainMismatchError'
    ? `Your wallet is not on ${getChainDisplayName(chain)}. Nothing was sent. Switch it, then sign again.`
    : 'The wallet that owns this plan is not connected. Nothing was sent. Connect it, then sign again.';
}

interface ErrorLike {
  name?: string;
  code?: unknown;
  message?: string;
  cause?: unknown;
}

/** An error and everything it wraps. */
function causes(err: unknown): ErrorLike[] {
  const found: ErrorLike[] = [];
  let next: unknown = err;
  while (typeof next === 'object' && next !== null && found.length < 10) {
    const current: ErrorLike = next;
    found.push(current);
    next = current.cause;
  }
  return found;
}

function isUserRejection(err: unknown): boolean {
  return causes(err).some(
    (c) =>
      c.code === 4001 ||
      c.name === 'UserRejectedRequestError' ||
      /user (rejected|denied)/i.test(c.message ?? ''),
  );
}
