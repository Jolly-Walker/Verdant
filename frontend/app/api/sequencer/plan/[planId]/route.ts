import { NextResponse } from 'next/server';
import { serializeSequencePlan } from '@/lib/sequencer/engine';
import { getOwnedPlan } from '@/lib/server/ownedPlan';
import { jsonError } from '@/lib/validation/http';

export async function GET(req: Request, { params }: { params: { planId: string } }) {
  try {
    const url = new URL(req.url);
    const walletAddress = url.searchParams.get('wallet');

    if (!walletAddress) {
      return jsonError('wallet query parameter required');
    }

    const owned = await getOwnedPlan(params.planId, walletAddress);
    if (!owned.ok) return owned.response;
    return NextResponse.json({ plan: serializeSequencePlan(owned.data) });
  } catch (error) {
    console.error('Error fetching plan:', error);
    return jsonError('Internal server error', 500);
  }
}
