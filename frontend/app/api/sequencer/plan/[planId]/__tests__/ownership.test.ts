import { beforeEach, expect, it, vi } from 'vitest';
import { calculateCostPreview } from '@/lib/costPreview/calculator';
import { getSequencePlan, updateSequencePlanStep } from '@/lib/data/sequencePlans';
import type { SequencePlan } from '@/types/sequencer';
import { POST as postCost } from '../../../cost/route';
import { GET as getPlan } from '../route';
import { PATCH as patchStep } from '../step/[stepId]/route';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/costPreview/calculator', () => ({ calculateCostPreview: vi.fn() }));
vi.mock('@/lib/data/sequencePlans', () => ({
  getSequencePlan: vi.fn(),
  updateSequencePlanStep: vi.fn(),
}));

const OWNER = '0xAbCdef1234567890abcdef1234567890abcdef12';
const STRANGER = '0x1111111111111111111111111111111111111111';
const PLAN_ID = '4438dabc-7f0c-430b-8136-2722711ae663';
const plan: SequencePlan = {
  id: PLAN_ID,
  walletAddress: OWNER,
  createdAt: new Date(0),
  steps: [],
  status: 'draft',
  totalCostUsd: 0,
  description: '',
};

const withBody = (method: string, body: unknown) =>
  new Request('http://localhost/x', { method, body: JSON.stringify(body) });

const routes: [string, (wallet: string) => Promise<Response>][] = [
  [
    'reading a plan',
    (wallet) =>
      getPlan(new Request(`http://localhost/x?wallet=${wallet}`), { params: { planId: PLAN_ID } }),
  ],
  [
    'updating a step',
    (walletAddress) =>
      patchStep(withBody('PATCH', { status: 'ready', walletAddress }), {
        params: { planId: PLAN_ID, stepId: 's' },
      }),
  ],
  [
    'pricing a plan',
    (walletAddress) => postCost(withBody('POST', { planId: PLAN_ID, walletAddress })),
  ],
];

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getSequencePlan).mockResolvedValue(plan);
});

it.each(routes)('%s is refused to any wallet but its owner', async (_, call) => {
  const res = await call(STRANGER);
  expect(res.status).toBe(403);
  expect(await res.json()).toEqual({ error: 'Forbidden' });
  expect(updateSequencePlanStep).not.toHaveBeenCalled();
  expect(calculateCostPreview).not.toHaveBeenCalled();
});

it.each(routes)('%s answers 404 when there is no such plan', async (_, call) => {
  vi.mocked(getSequencePlan).mockResolvedValue(null);
  const res = await call(OWNER);
  expect(res.status).toBe(404);
  expect(await res.json()).toEqual({ error: 'Plan not found' });
});

it('knows the owner whatever the case of the address', async () => {
  const res = await routes[0][1](OWNER.toLowerCase());
  expect(res.status).toBe(200);
  expect((await res.json()).plan.id).toBe(PLAN_ID);
});

it('needs a wallet to read a plan', async () => {
  const res = await getPlan(new Request('http://localhost/x'), { params: { planId: PLAN_ID } });
  expect(res.status).toBe(400);
  expect(await res.json()).toEqual({ error: 'wallet query parameter required' });
});
