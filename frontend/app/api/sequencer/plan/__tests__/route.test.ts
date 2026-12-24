import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LISTED_VAULTS } from '@/constants/vaults';
import type { SequencePlan } from '@/types/sequencer';
import { POST } from '../route';

vi.mock('server-only', () => ({}));

vi.mock('@/lib/data/sequencePlans', () => ({
  createSequencePlan: vi.fn(),
}));

const WALLET = '0x8ab71ad4037a06002fdcfbef051f2fa9799df240';

const depositStep = (id: string, dependsOn: string[] = []) => ({
  id,
  label: 'Deposit',
  chain: 'ethereum',
  pluginId: 'aave',
  dependsOn,
  status: 'pending',
  buildParams: {
    action: 'supply',
    protocol: 'aave',
    chain: 'ethereum',
    asset: 'USDC',
    amount: '1',
    userAddress: WALLET,
  },
});

describe('Plan API Route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const createMockRequest = (body: unknown) =>
    new Request('http://localhost/api/sequencer/plan', {
      method: 'POST',
      body: JSON.stringify(body),
    });

  it('should save a custom plan successfully', async () => {
    const { createSequencePlan } = await import('@/lib/data/sequencePlans');

    const mockPlan = {
      id: 'mock-uuid',
      walletAddress: WALLET,
      description: 'Custom sequence: deposit twice',
      steps: [depositStep('first'), depositStep('second', ['first'])],
      totalCostUsd: 0,
      status: 'draft',
      templateId: 'custom',
    };

    vi.mocked(createSequencePlan).mockImplementation(
      async (plan) =>
        ({
          ...plan,
          id: 'saved-id',
          createdAt: new Date('2026-05-23T12:00:00Z'),
        }) as unknown as SequencePlan,
    );

    const req = createMockRequest({
      templateId: 'custom',
      customPlan: mockPlan,
      walletAddress: '0x8ab71ad4037a06002fdcfbef051f2fa9799df240',
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.plan.templateId).toBe('custom');
    expect(data.plan.id).toBe('saved-id');
    expect(createSequencePlan).toHaveBeenCalled();
  });

  it('should fail if customPlan is missing for custom templateId', async () => {
    const req = createMockRequest({
      templateId: 'custom',
      walletAddress: '0x8ab71ad4037a06002fdcfbef051f2fa9799df240',
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toBe('customPlan is required for templateId custom');
  });

  it.each([
    [
      'steps that wait for each other',
      [depositStep('first', ['second']), depositStep('second', ['first'])],
      'Circular dependency detected in steps',
    ],
    [
      'a step that waits for a missing step',
      [depositStep('first'), depositStep('second', ['ghost'])],
      'Step second depends on non-existent step: ghost',
    ],
    ['no steps', [], 'Plan must have at least 1 step'],
  ])('refuses a plan with %s', async (_, steps, error) => {
    const { createSequencePlan } = await import('@/lib/data/sequencePlans');
    const res = await POST(
      createMockRequest({
        templateId: 'custom',
        walletAddress: WALLET,
        customPlan: { description: 'Deposit', steps },
      }),
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error });
    expect(createSequencePlan).not.toHaveBeenCalled();
  });

  it.each([
    ['a Morpho deposit without a vault', 'morpho', {}, 'vault'],
    ['Euler, which is withheld', 'euler', {}, 'Euler'],
    [
      'a listed vault with a token it does not take',
      'erc4626',
      { vaultAddress: LISTED_VAULTS[0].address },
      "Verdant's list",
      'USDT',
    ],
    ['a vault that is not listed', 'erc4626', { vaultAddress: '0x1234' }, "Verdant's list"],
  ])('refuses %s', async (_, pluginId, extraParams, message, asset = 'USDC') => {
    const { createSequencePlan } = await import('@/lib/data/sequencePlans');
    const res = await POST(
      createMockRequest({
        templateId: 'custom',
        walletAddress: '0x8ab71ad4037a06002fdcfbef051f2fa9799df240',
        customPlan: {
          description: 'Deposit',
          steps: [
            {
              id: 'deposit',
              label: 'Deposit',
              chain: 'ethereum',
              pluginId,
              dependsOn: [],
              status: 'pending',
              buildParams: {
                action: 'supply',
                protocol: pluginId,
                chain: 'ethereum',
                asset,
                amount: '1',
                userAddress: '0x8ab71ad4037a06002fdcfbef051f2fa9799df240',
                extraParams,
              },
            },
          ],
        },
      }),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain(message);
    expect(createSequencePlan).not.toHaveBeenCalled();
  });
});
