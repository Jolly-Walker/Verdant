import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createSequencePlan } from '@/lib/data/sequencePlans';
import { serializeSequencePlan, validatePlan } from '@/lib/sequencer/engine';
import { unsupportedStepReason } from '@/lib/sequencer/stepSupport';
import { enforceRateLimit, RATE_LIMITS } from '@/lib/server/rateLimit';
import { PlanRefusal, TEMPLATE_PLANS } from '@/lib/server/templatePlans';
import { isValidAddress } from '@/lib/utils/chains';
import { buildParamsSchema } from '@/lib/validation/buildParams';
import { jsonError, parseJson } from '@/lib/validation/http';
import { chainSchema } from '@/lib/validation/primitives';
import type { SequencePlan } from '@/types/sequencer';

const CreatePlanSchema = z.object({
  templateId: z.enum([
    'bridgeAndDeposit',
    'repayAndWithdraw',
    'crossChainRebalance',
    'deleverageAave',
    'exitPendle',
    'custom',
  ]),
  params: z.record(z.string(), z.unknown()).optional(),
  customPlan: z
    .object({
      steps: z.array(
        z.object({
          id: z.string(),
          label: z.string(),
          chain: chainSchema,
          pluginId: z.string(),
          dependsOn: z.array(z.string()),
          status: z.enum(['pending', 'simulating', 'ready', 'signing', 'confirmed', 'failed']),
          buildParams: buildParamsSchema,
        }),
      ),
      description: z.string(),
      positionSizeUsd: z.number().optional(),
      totalCostUsd: z.number().default(0),
    })
    .optional(),
  walletAddress: z
    .string()
    .refine((val) => isValidAddress(val), 'Invalid wallet address format for supported chains'),
});

async function planFor({
  templateId,
  params,
  customPlan,
  walletAddress,
}: z.infer<typeof CreatePlanSchema>): Promise<SequencePlan> {
  if (templateId !== 'custom') return TEMPLATE_PLANS[templateId](params, walletAddress);
  if (!customPlan) throw new PlanRefusal('customPlan is required for templateId custom');
  return {
    ...customPlan,
    id: crypto.randomUUID(),
    walletAddress,
    createdAt: new Date(),
    status: 'draft',
    templateId,
  };
}

export async function POST(req: Request) {
  const limited = await enforceRateLimit(req, RATE_LIMITS.createPlan);
  if (limited) return limited;

  const parsed = await parseJson(req, CreatePlanSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const plan = await planFor(parsed.data);
    const { valid, errors } = validatePlan(plan);
    if (!valid) return jsonError(errors.join('. '));

    for (const step of plan.steps) {
      const reason = unsupportedStepReason(step);
      if (reason) return jsonError(reason);
    }

    const savedPlan = await createSequencePlan(plan, parsed.data.templateId);
    if (!savedPlan) return jsonError('Failed to save plan to database', 500);
    return NextResponse.json({ plan: serializeSequencePlan(savedPlan) });
  } catch (error) {
    if (error instanceof PlanRefusal) {
      const { message, details, status } = error;
      return NextResponse.json({ error: message, details }, { status });
    }
    console.error('Error in /api/sequencer/plan:', error);
    return jsonError('Internal server error', 500);
  }
}
