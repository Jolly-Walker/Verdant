import 'server-only';
import { getSequencePlan } from '@/lib/data/sequencePlans';
import { jsonError, type Parsed } from '@/lib/validation/http';
import type { SequencePlan } from '@/types/sequencer';

/** The plan, or the 404 or 403 to answer when it is missing or another wallet's. */
export async function getOwnedPlan(
  planId: string,
  walletAddress: string,
): Promise<Parsed<SequencePlan>> {
  const plan = await getSequencePlan(planId);
  if (!plan) return { ok: false, response: jsonError('Plan not found', 404) };
  if (plan.walletAddress.toLowerCase() !== walletAddress.toLowerCase()) {
    return { ok: false, response: jsonError('Forbidden', 403) };
  }
  return { ok: true, data: plan };
}
