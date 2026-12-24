import { NextResponse } from 'next/server';
import type { Hex } from 'viem';
import { z } from 'zod';
import { findListedVault } from '@/constants/vaults';
import { getSequencePlan, updateSequencePlanStep } from '@/lib/data/sequencePlans';
import {
  applyStepUpdate,
  beginSigning,
  computePlanStatus,
  confirmedTransactions,
  currentTransaction,
  isRouteExpired,
  recordBroadcast,
  recordMined,
  recordVoided,
  serializeSequencePlan,
} from '@/lib/sequencer/engine';
import { UNLISTED_VAULT } from '@/lib/sequencer/stepSupport';
import { getPublicClient } from '@/lib/server/rpc';
import { checkVault } from '@/lib/server/vaultChecks';
import { parseJson } from '@/lib/validation/http';
import type { SequenceStep } from '@/types/sequencer';

const UpdateStepSchema = z.object({
  status: z.enum(['pending', 'ready', 'signing', 'confirmed', 'failed']),
  walletAddress: z.string(),
  txHash: z.string().optional(),
  acknowledged: z.boolean().optional(),
  /** The hash this one took the place of, when the wallet sped it up. */
  replaces: z.string().optional(),
  /** The user typed this hash in, so check it is this step's transaction. */
  verify: z.boolean().optional(),
});
type UpdateStep = z.infer<typeof UpdateStepSchema>;

/** Why an update was turned down. */
class Refusal extends Error {}

/**
 * What a reported event does to a step.
 *
 *   ready    -> signing     the wallet is about to be asked
 *   signing  -> signing     it sent the transaction: `txHash`
 *   signing  -> confirmed   that was mined; recorded as pending or bridging if the step has more to do
 *   signing  -> ready       the user declined, so nothing was sent
 *   signing  -> failed      it reverted or was replaced: `txHash`
 *   signing  -> pending     the wallet's answer was lost, and nothing was sent
 *   bridging -> confirmed   the funds arrived, so there is no `txHash`
 *
 * Tabs and retries can report the same event twice. A transaction that is already
 * recorded as mined changes nothing, so it can never stand for the one after it.
 */
async function nextStep(
  step: SequenceStep,
  { status, txHash, replaces, acknowledged, verify }: UpdateStep,
  walletAddress: string,
): Promise<Partial<SequenceStep>> {
  if (txHash && !verify && confirmedTransactions(step).some((tx) => tx.txHash === txHash)) {
    return {};
  }
  if (status === 'confirmed' && !txHash) {
    if (step.status === 'confirmed') return {};
    if (step.status === 'bridging') return { status: 'confirmed' };
  }

  if (step.status === 'ready' && status === 'signing') {
    if (!acknowledged) throw new Refusal('Simulation must be acknowledged before signing');
    if (!currentTransaction(step) || step.simulation?.success !== true) {
      throw new Refusal('This step must pass simulation before it can be signed.');
    }
    if (isRouteExpired(step)) {
      throw new Refusal('The bridge quote has expired. Get a new one before signing.');
    }
    await assertVaultStillPasses(step);
    return beginSigning(step, await nextNonce(step, walletAddress));
  }

  if (step.status === 'signing') {
    const sent = currentTransaction(step)?.txHash;
    switch (status) {
      case 'signing':
        if (!txHash) break;
        if (verify) return settleByHash(step, txHash, walletAddress);
        if (sent && sent !== txHash) {
          throw new Refusal('This step already has a transaction under way.');
        }
        return recordBroadcast(step, txHash);
      case 'confirmed':
        if (!txHash || (sent && sent !== (replaces ?? txHash))) break;
        return recordMined(step, txHash);
      case 'failed':
        if (!txHash || (sent && sent !== txHash)) break;
        return recordVoided(step);
      case 'ready':
        if (sent) throw new Refusal('This step was already sent, so it cannot be signed again.');
        return { status: 'ready' };
      case 'pending':
        await assertNothingSent(step, walletAddress);
        return { status: 'pending' };
    }
  }
  throw new Refusal(`Invalid status transition from ${step.status} to ${status}`);
}

/** A step can stay ready for days, and a vault can go bad in that time. */
async function assertVaultStillPasses({ pluginId, buildParams }: SequenceStep): Promise<void> {
  if (pluginId !== 'erc4626' || 'fromChain' in buildParams) return;
  if (buildParams.action !== 'supply') return;
  const vault = findListedVault(buildParams.chain, buildParams.extraParams?.vaultAddress);
  if (!vault) throw new Refusal(UNLISTED_VAULT);
  const check = await checkVault(vault, { fresh: true });
  if (!check.ok) throw new Refusal(check.problem);
}

/** Needed before the wallet is asked: it is how a lost answer is told apart from a sent one. */
async function nextNonce(step: SequenceStep, walletAddress: string): Promise<number | undefined> {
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

/** Signing again is only safe while the nonce the wallet would have used is still free. */
async function assertNothingSent(step: SequenceStep, walletAddress: string): Promise<void> {
  const tx = currentTransaction(step);
  const unsure = new Refusal(
    'Verdant cannot rule out that your wallet sent this. Look in your wallet’s activity, and enter the transaction hash if it is there. If it is not, start a new sequence for the steps that are left.',
  );
  if (!tx || tx.txHash || tx.nonce === undefined || step.chain === 'solana') throw unsure;

  const client = getPublicClient(step.chain);
  const address = walletAddress as Hex;
  const [nonce, code] = await Promise.all([
    client.getTransactionCount({ address, blockTag: 'pending' }),
    client.getCode({ address }),
  ]);
  // A smart account can act without using the nonce, so its nonce proves nothing.
  if (nonce !== tx.nonce || (code && code !== '0x')) throw unsure;
}

/**
 * What a hash the user found says about the step. It is the step's transaction, or
 * the one that took its place. The second is only certain when it is mined and is
 * the only thing the wallet has sent since it was asked.
 */
async function settleByHash(
  step: SequenceStep,
  txHash: string,
  walletAddress: string,
): Promise<Partial<SequenceStep>> {
  const expected = currentTransaction(step);
  if (!expected || step.chain === 'solana') {
    throw new Refusal('Verdant cannot check this transaction.');
  }
  const client = getPublicClient(step.chain);
  const address = walletAddress as Hex;
  const found = await client.getTransaction({ hash: txHash as Hex }).catch(() => null);
  if (!found) throw new Refusal('No transaction with that hash was found on this network.');

  const { to, data, value } = expected.unsignedTx;
  const isFromWallet = found.from.toLowerCase() === walletAddress.toLowerCase();
  const isThisOne =
    isFromWallet &&
    found.to?.toLowerCase() === to.toLowerCase() &&
    found.input.toLowerCase() === data.toLowerCase() &&
    found.value === value &&
    // An older transfer of the same amount looks the same but for this.
    expected.nonce !== undefined &&
    found.nonce >= expected.nonce;
  if (isThisOne) return recordBroadcast(step, txHash);

  if (isFromWallet && found.blockNumber !== null && found.nonce === expected.nonce) {
    const [nonce, code] = await Promise.all([
      client.getTransactionCount({ address, blockTag: 'pending' }),
      client.getCode({ address }),
    ]);
    if (nonce === found.nonce + 1 && (!code || code === '0x')) return recordVoided(step);
  }
  throw new Refusal(
    'That transaction is not the one this step asked for. If you cannot find it, start a new sequence for the steps that are left.',
  );
}

export async function PATCH(
  req: Request,
  { params }: { params: { planId: string; stepId: string } },
) {
  const parsed = await parseJson(req, UpdateStepSchema);
  if (!parsed.ok) return parsed.response;
  const data = parsed.data;

  try {
    const plan = await getSequencePlan(params.planId);
    if (!plan) {
      return NextResponse.json({ error: 'Plan not found' }, { status: 404 });
    }

    // Verify ownership
    if (plan.walletAddress.toLowerCase() !== data.walletAddress.toLowerCase()) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const step = plan.steps.find((s) => s.id === params.stepId);
    if (!step) {
      return NextResponse.json({ error: 'Step not found' }, { status: 404 });
    }

    const update = await nextStep(step, data, plan.walletAddress);
    const updatedPlan = applyStepUpdate(plan, params.stepId, update);
    const newPlanStatus = computePlanStatus(updatedPlan);

    const success = await updateSequencePlanStep(
      params.planId,
      params.stepId,
      updatedPlan.steps,
      newPlanStatus,
    );

    if (!success) {
      return NextResponse.json({ error: 'Failed to update plan in database' }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      plan: serializeSequencePlan({ ...updatedPlan, status: newPlanStatus }),
    });
  } catch (error) {
    if (error instanceof Refusal) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    console.error('Error updating step:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
