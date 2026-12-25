import { NextResponse } from 'next/server';
import type { Hex, Transaction } from 'viem';
import { z } from 'zod';
import { findListedVault } from '@/constants/vaults';
import { updateSequencePlanStep } from '@/lib/data/sequencePlans';
import {
  applyStepUpdate,
  beginSigning,
  computePlanStatus,
  confirmedTransactions,
  currentTransaction,
  isBridgeParams,
  isRouteExpired,
  recordBroadcast,
  recordMined,
  recordVoided,
  serializeSequencePlan,
} from '@/lib/sequencer/engine';
import { UNLISTED_VAULT } from '@/lib/sequencer/stepSupport';
import { checkDeposit } from '@/lib/server/listedVaults';
import { getOwnedPlan } from '@/lib/server/ownedPlan';
import { getPublicClient } from '@/lib/server/rpc';
import { jsonError, parseJson } from '@/lib/validation/http';
import type { SequenceStep, StepTransaction } from '@/types/sequencer';
import type { ChainId } from '@/types/shared';

const UpdateStepSchema = z.object({
  status: z.enum(['pending', 'ready', 'signing', 'confirmed', 'failed']),
  walletAddress: z.string(),
  txHash: z.string().optional(),
  acknowledged: z.boolean().optional(),
  replaces: z.string().optional(),
  verify: z.boolean().optional(),
});
type UpdateStep = z.infer<typeof UpdateStepSchema>;

class Refusal extends Error {}

async function nextStep(
  step: SequenceStep,
  { status, txHash, replaces, acknowledged, verify }: UpdateStep,
  walletAddress: string,
): Promise<Partial<SequenceStep>> {
  const alreadyMined = confirmedTransactions(step).some((tx) => tx.txHash === txHash);
  if (txHash && alreadyMined && !verify) return {};

  const sent = currentTransaction(step)?.txHash;
  const transition = `${step.status} -> ${status}` as const;
  switch (transition) {
    case 'ready -> signing':
      if (!acknowledged) throw new Refusal('Simulation must be acknowledged before signing');
      return startSigning(step, walletAddress);
    case 'signing -> signing':
      if (!txHash) break;
      if (verify) return settleByHash(step, txHash, walletAddress);
      if (sent && sent !== txHash) {
        throw new Refusal('This step already has a transaction under way.');
      }
      return recordBroadcast(step, txHash);
    case 'signing -> confirmed':
      if (!txHash || (sent && sent !== (replaces ?? txHash))) break;
      return recordMined(step, txHash);
    case 'signing -> failed':
      if (!txHash || (sent && sent !== txHash)) break;
      return recordVoided(step);
    case 'signing -> ready':
      if (sent) throw new Refusal('This step was already sent, so it cannot be signed again.');
      return { status: 'ready' };
    case 'signing -> pending':
      await assertNothingSent(step, walletAddress);
      return { status: 'pending' };
    case 'bridging -> confirmed':
      if (txHash) break;
      return { status: 'confirmed' };
    case 'confirmed -> confirmed':
      if (txHash) break;
      return {};
  }
  throw new Refusal(`Invalid status transition from ${step.status} to ${status}`);
}

async function startSigning(
  step: SequenceStep,
  walletAddress: string,
): Promise<Partial<SequenceStep>> {
  if (!currentTransaction(step) || step.simulation?.success !== true) {
    throw new Refusal('This step must pass simulation before it can be signed.');
  }
  if (isRouteExpired(step)) {
    throw new Refusal('The bridge quote has expired. Get a new one before signing.');
  }
  await assertVaultTakesDeposits(step);
  return beginSigning(step, await readNonceBeforeSigning(step, walletAddress));
}

async function assertVaultTakesDeposits({ pluginId, buildParams }: SequenceStep): Promise<void> {
  if (pluginId !== 'erc4626' || isBridgeParams(buildParams)) return;
  if (buildParams.action !== 'supply') return;
  const vault = findListedVault(buildParams.chain, buildParams.extraParams?.vaultAddress);
  if (!vault) throw new Refusal(UNLISTED_VAULT);
  const check = await checkDeposit(vault, { fresh: true });
  if (!check.ok) throw new Refusal(check.problem);
}

async function readNonceBeforeSigning(
  step: SequenceStep,
  walletAddress: string,
): Promise<number | undefined> {
  if (step.chain === 'solana') return undefined;
  try {
    return await getPublicClient(step.chain).getTransactionCount({
      address: walletAddress as Hex,
      blockTag: 'pending',
    });
  } catch (err) {
    console.error('Could not read the wallet nonce:', err);
    throw new Refusal('Verdant could not reach the network. Nothing was sent. Please try again.');
  }
}

async function assertNothingSent(step: SequenceStep, walletAddress: string): Promise<void> {
  const tx = currentTransaction(step);
  const unsure = new Refusal(
    'Verdant cannot rule out that your wallet sent this. Look in your wallet’s activity, and enter the transaction hash if it is there. If it is not, start a new sequence for the steps that are left.',
  );
  if (!tx || tx.txHash || tx.nonce === undefined || step.chain === 'solana') throw unsure;
  const { nextNonce, provesWhatWasSent } = await readNonce(step.chain, walletAddress);
  if (nextNonce !== tx.nonce || !provesWhatWasSent) throw unsure;
}

/** A smart account can act without using its nonce, so only a plain account's nonce is proof. */
async function readNonce(chain: ChainId, walletAddress: string) {
  const client = getPublicClient(chain);
  const address = walletAddress as Hex;
  const [nextNonce, code] = await Promise.all([
    client.getTransactionCount({ address, blockTag: 'pending' }),
    client.getCode({ address }),
  ]);
  return { nextNonce, provesWhatWasSent: !code || code === '0x' };
}

async function settleByHash(
  step: SequenceStep,
  txHash: string,
  walletAddress: string,
): Promise<Partial<SequenceStep>> {
  const expected = currentTransaction(step);
  if (!expected || step.chain === 'solana') {
    throw new Refusal('Verdant cannot check this transaction.');
  }
  const found = await getPublicClient(step.chain)
    .getTransaction({ hash: txHash as Hex })
    .catch(() => null);
  if (!found) throw new Refusal('No transaction with that hash was found on this network.');

  const isFromWallet = found.from.toLowerCase() === walletAddress.toLowerCase();
  if (isFromWallet && isStepTransaction(found, expected)) return recordBroadcast(step, txHash);

  const tookItsNonce = found.blockNumber !== null && found.nonce === expected.nonce;
  if (isFromWallet && tookItsNonce) {
    const { nextNonce, provesWhatWasSent } = await readNonce(step.chain, walletAddress);
    const nothingSentSince = nextNonce === found.nonce + 1;
    if (nothingSentSince && provesWhatWasSent) return recordVoided(step);
  }
  throw new Refusal(
    'That transaction is not the one this step asked for. If you cannot find it, start a new sequence for the steps that are left.',
  );
}

function isStepTransaction(found: Transaction, { unsignedTx, nonce }: StepTransaction): boolean {
  const isSameCall =
    found.to?.toLowerCase() === unsignedTx.to.toLowerCase() &&
    found.input.toLowerCase() === unsignedTx.data.toLowerCase() &&
    found.value === unsignedTx.value;
  const isNotOlder = nonce !== undefined && found.nonce >= nonce;
  return isSameCall && isNotOlder;
}

export async function PATCH(
  req: Request,
  { params }: { params: { planId: string; stepId: string } },
) {
  const parsed = await parseJson(req, UpdateStepSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const owned = await getOwnedPlan(params.planId, parsed.data.walletAddress);
    if (!owned.ok) return owned.response;
    const plan = owned.data;

    const step = plan.steps.find((s) => s.id === params.stepId);
    if (!step) return jsonError('Step not found', 404);

    const update = await nextStep(step, parsed.data, plan.walletAddress);
    const updatedPlan = applyStepUpdate(plan, params.stepId, update);
    const newPlanStatus = computePlanStatus(updatedPlan);

    const success = await updateSequencePlanStep(
      params.planId,
      params.stepId,
      updatedPlan.steps,
      newPlanStatus,
    );

    if (!success) return jsonError('Failed to update plan in database', 500);

    return NextResponse.json({
      success: true,
      plan: serializeSequencePlan({ ...updatedPlan, status: newPlanStatus }),
    });
  } catch (error) {
    if (error instanceof Refusal) return jsonError(error.message, 409);
    console.error('Error updating step:', error);
    return jsonError('Internal server error', 500);
  }
}
