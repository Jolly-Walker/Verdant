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
import type { ChainId, UnsignedTx } from '@/types/shared';
import { getPublicClient } from './rpc';

const RECEIPT_TIMEOUT_MS = 15_000;
const APPROVE_SELECTOR = '0x095ea7b3';

interface Approval {
  token: Hex;
  spender: Hex;
  amount: bigint;
}

function readApproval(tx: UnsignedTx): Approval | null {
  if (!tx.data.startsWith(APPROVE_SELECTOR)) return null;
  try {
    const { functionName, args } = decodeFunctionData({ abi: erc20Abi, data: tx.data as Hex });
    if (functionName !== 'approve') return null;
    return { token: tx.to as Hex, spender: args[0], amount: args[1] };
  } catch {
    return null;
  }
}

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

/** Reads at `minedBlock`, because a node that lags behind it then fails instead of giving the old allowance. */
async function readAllowance(
  client: PublicClient,
  walletAddress: string,
  { token, spender }: Approval,
  minedBlock: Promise<bigint | undefined>,
): Promise<bigint | null> {
  try {
    return await client.readContract({
      address: token,
      abi: erc20Abi,
      functionName: 'allowance',
      args: [walletAddress as Hex, spender],
      blockNumber: await minedBlock,
    });
  } catch (err) {
    console.warn('Could not read the allowance:', err);
    return null;
  }
}

/** USDT on Ethereum refuses to change one non-zero allowance into another. */
function mustResetFirst(chain: ChainId, { token }: Approval, allowance: bigint | null): boolean {
  const usdt = SUPPORTED_TOKENS.USDT.addresses.ethereum;
  return !!allowance && chain === 'ethereum' && token.toLowerCase() === usdt?.toLowerCase();
}

export async function remainingTransactions(
  step: SequenceStep,
  built: UnsignedTx[],
  walletAddress: string,
): Promise<UnsignedTx[]> {
  if (step.chain === 'solana' || !built.some(readApproval)) return built;
  const client = getPublicClient(step.chain);
  const minedBlock = lastMinedBlock(client, step);
  const alreadyMined = (tx: UnsignedTx) =>
    confirmedTransactions(step).some(
      ({ unsignedTx }) => unsignedTx.to === tx.to && unsignedTx.data === tx.data,
    );

  const remaining: UnsignedTx[] = [];
  for (const tx of built) {
    const approval = readApproval(tx);
    if (!approval) {
      remaining.push(tx);
      continue;
    }

    const allowance = await readAllowance(client, walletAddress, approval, minedBlock);
    const isGiven = allowance === null ? alreadyMined(tx) : allowance >= approval.amount;
    if (isGiven) continue;
    if (mustResetFirst(step.chain, approval, allowance)) {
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
