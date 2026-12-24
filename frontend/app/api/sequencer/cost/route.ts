import { NextResponse } from 'next/server';
import { z } from 'zod';
import { calculateCostPreview } from '@/lib/costPreview/calculator';
import { getOwnedPlan } from '@/lib/server/ownedPlan';
import { jsonError, parseJson } from '@/lib/validation/http';

const CostRequestSchema = z.object({
  planId: z.uuid(),
  walletAddress: z.string(),
  currentApy: z.number().optional(),
  targetApy: z.number().optional(),
  borrowApy: z.number().optional(),
  supplyApy: z.number().optional(),
  totalCollateralUsd: z.number().optional(),
});

export async function POST(req: Request) {
  const parsed = await parseJson(req, CostRequestSchema);
  if (!parsed.ok) return parsed.response;

  const { planId, walletAddress, currentApy, targetApy, borrowApy, supplyApy, totalCollateralUsd } =
    parsed.data;

  try {
    const owned = await getOwnedPlan(planId, walletAddress);
    if (!owned.ok) return owned.response;

    const costResult = await calculateCostPreview({
      plan: owned.data,
      currentApy,
      targetApy,
      borrowApy,
      supplyApy,
      totalCollateralUsd,
    });

    return NextResponse.json({
      ...costResult,
      quoteFetchedAt: costResult.quoteFetchedAt.toISOString(),
    });
  } catch (error) {
    console.error('Error in /api/sequencer/cost:', error);
    return jsonError('Internal server error', 500);
  }
}
