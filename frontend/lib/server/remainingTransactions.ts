import 'server-only';
import {
  decodeFunctionData,
  encodeFunctionData,
  erc20Abi,
  type Hex,
  type PublicClient,
} from 'viem';
import { SUPPORTED_TOKENS } from '@/constants/tokens';
import { confirmedTransactions } from '@/lib/sequencer/engine';
import type { SequenceStep } from '@/types/sequencer';
import type { UnsignedTx } from '@/types/shared';
import { getPublicClient } from './rpc';

const RECEIPT_TIMEOUT_MS = 15_000;
const APPROVE_SELECTOR = '0x095ea7b3';

function readApproval(tx: UnsignedTx): { spender: Hex; amount: bigint } | null {
  if (!tx.data.startsWith(APPROVE_SELECTOR)) return null;
  try {
    const { functionName, args } = decodeFunctionData({ abi: erc20Abi, data: tx.data as Hex });
    return functionName === 'approve' ? { spender: args[0], amount: args[1] } : null;
  } catch {
    return null;
  }
}

/** The block of the step's last mined transaction, once this RPC has seen it too. */
async function lastMinedBlock(
  client: PublicClient,
  step: SequenceStep,
): Promise<bigint | undefined> {
  const txHash = confirmedTransactions(step).at(-1)?.txHash;
  if (!txHash) return undefined;
  const receipt = await client.waitForTransactionReceipt({
    hash: txHash as Hex,
    timeout: RECEIPT_TIMEOUT_MS,
  });
  return receipt.blockNumber;
}

/**
 * What a step still has to sign, out of everything its plugin built for it: an
 * approval the chain already holds is left out, so a step that is resumed never
 * asks for it twice. Plugins put approvals before the step's one action.
 */
export async function remainingTransactions(
  step: SequenceStep,
  built: UnsignedTx[],
  walletAddress: string,
): Promise<UnsignedTx[]> {
  if (step.chain === 'solana' || !built.some(readApproval)) return built;
  const client = getPublicClient(step.chain);
  const confirmed = confirmedTransactions(step).map((tx) => tx.unsignedTx);

  const remaining: UnsignedTx[] = [];
  let minedBlock: Promise<bigint | undefined> | undefined;
  for (const tx of built) {
    const approval = readApproval(tx);
    if (!approval) {
      remaining.push(tx);
      continue;
    }

    let allowance: bigint;
    try {
      minedBlock ??= lastMinedBlock(client, step);
      allowance = await client.readContract({
        address: tx.to as Hex,
        abi: erc20Abi,
        functionName: 'allowance',
        args: [walletAddress as Hex, approval.spender],
        // A node behind that block fails here rather than answer with the old allowance.
        blockNumber: await minedBlock,
      });
    } catch (err) {
      console.warn('Could not read the allowance:', err);
      // Unknown, so ask, unless this step has already had it mined.
      if (!confirmed.some((c) => c.to === tx.to && c.data === tx.data)) remaining.push(tx);
      continue;
    }

    if (allowance >= approval.amount) continue;
    // USDT on Ethereum refuses to change one non-zero allowance into another.
    const mustReset =
      allowance > 0n &&
      step.chain === 'ethereum' &&
      tx.to.toLowerCase() === SUPPORTED_TOKENS.USDT.addresses.ethereum?.toLowerCase();
    if (mustReset) {
      remaining.push({
        ...tx,
        data: encodeFunctionData({
          abi: erc20Abi,
          functionName: 'approve',
          args: [approval.spender, 0n],
        }),
        description: 'Reset the old USDT approval, which USDT requires first',
      });
    }
    remaining.push(tx);
  }
  return remaining;
}
