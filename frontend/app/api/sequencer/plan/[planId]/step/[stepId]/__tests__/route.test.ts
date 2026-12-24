import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LISTED_VAULTS } from '@/constants/vaults';
import { getSequencePlan, updateSequencePlanStep } from '@/lib/data/sequencePlans';
import { getPublicClient } from '@/lib/server/rpc';
import { checkVault } from '@/lib/server/vaultChecks';
import type { SequencePlan, SequenceStep } from '@/types/sequencer';
import { PATCH } from '../route';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/data/sequencePlans', () => ({
  getSequencePlan: vi.fn(),
  updateSequencePlanStep: vi.fn(),
}));
vi.mock('@/lib/server/rpc', () => ({ getPublicClient: vi.fn() }));
vi.mock('@/lib/server/vaultChecks', () => ({ checkVault: vi.fn() }));

const WALLET = '0x1234567890123456789012345678901234567890';
const chain = {
  getTransactionCount: vi.fn(),
  getCode: vi.fn(),
  getTransaction: vi.fn(),
};

const tx = (description: string) => ({
  unsignedTx: { chainId: 1, to: '0xAbC', data: '0xF00D', value: 0n, description },
});
const approveThenSupply = () => [tx('Approve'), tx('Supply')];

/** The one step on the server, updated by each PATCH as the database would be. */
let step: SequenceStep;
const given = (fields: Partial<SequenceStep>) => {
  step = {
    id: 's',
    label: 'Supply',
    chain: 'ethereum',
    pluginId: 'aave',
    status: 'ready',
    dependsOn: [],
    simulation: { success: true, simulatedAt: new Date() },
    transactions: [tx('Supply')],
    buildParams: {
      action: 'supply',
      protocol: 'aave',
      chain: 'ethereum',
      asset: 'USDC',
      amount: '1',
      userAddress: WALLET,
    },
    ...fields,
  };
};

async function patch(body: Record<string, unknown>) {
  const res = await PATCH(
    new Request('http://localhost/x', {
      method: 'PATCH',
      body: JSON.stringify({ walletAddress: WALLET, ...body }),
    }),
    { params: { planId: 'p', stepId: 's' } },
  );
  return { status: res.status, error: (await res.json()).error as string | undefined };
}

beforeEach(() => {
  vi.resetAllMocks();
  given({});
  chain.getTransactionCount.mockResolvedValue(5);
  chain.getCode.mockResolvedValue(undefined);
  vi.mocked(getPublicClient).mockReturnValue(
    chain as unknown as ReturnType<typeof getPublicClient>,
  );
  vi.mocked(getSequencePlan).mockImplementation(
    async () =>
      ({
        id: 'p',
        walletAddress: WALLET,
        createdAt: new Date(),
        steps: [step],
      }) as unknown as SequencePlan,
  );
  vi.mocked(updateSequencePlanStep).mockImplementation(async (_plan, _step, steps) => {
    step = steps[0];
    return true;
  });
});

describe('PATCH /api/sequencer/plan/[planId]/step/[stepId]', () => {
  it('returns 409 if ready -> signing transition lacks acknowledgment', async () => {
    const res = await patch({ status: 'signing' });
    expect(res.status).toBe(409);
    expect(res.error).toContain('Simulation must be acknowledged');
  });

  describe('a vault step that was simulated a while ago', () => {
    const [vault] = LISTED_VAULTS;
    const vaultStep = (action: 'supply' | 'withdraw') =>
      given({
        pluginId: 'erc4626',
        buildParams: {
          action,
          protocol: 'erc4626',
          chain: 'ethereum',
          asset: 'USDC',
          amount: '1',
          userAddress: WALLET,
          extraParams: { vaultAddress: vault.address },
        },
      });
    const sign = () => patch({ status: 'signing', acknowledged: true });

    it('is not signed when the vault no longer passes', async () => {
      vaultStep('supply');
      vi.mocked(checkVault).mockResolvedValue({ ok: false, problem: 'It shrank.' });
      expect(await sign()).toEqual({ status: 409, error: 'It shrank.' });
      expect(step.status).toBe('ready');
      expect(checkVault).toHaveBeenCalledWith(vault, { fresh: true });
    });

    it('is never held up when it takes money out', async () => {
      vaultStep('withdraw');
      expect((await sign()).status).toBe(200);
      expect(checkVault).not.toHaveBeenCalled();
    });
  });

  it('confirms a step only when its last transaction is mined', async () => {
    given({ transactions: approveThenSupply() });
    expect((await patch({ status: 'signing', acknowledged: true })).status).toBe(200);
    expect(step.transactions?.[0].nonce).toBe(5);
    await patch({ status: 'signing', txHash: '0xa' });
    expect(step.transactions?.[0].txHash).toBe('0xa');
    await patch({ status: 'confirmed', txHash: '0xa' });
    expect(step.status).toBe('pending');

    // The rest must pass the simulation gate before it can be signed.
    expect((await patch({ status: 'signing', acknowledged: true })).status).toBe(409);
    step = { ...step, status: 'ready', simulation: { success: true, simulatedAt: new Date() } };
    await patch({ status: 'signing', acknowledged: true });
    await patch({ status: 'signing', txHash: '0xb' });
    await patch({ status: 'confirmed', txHash: '0xb' });
    expect(step).toMatchObject({ status: 'confirmed', txHash: '0xb' });
    expect(step.transactions?.map((t) => t.txHash)).toEqual(['0xa', '0xb']);
  });

  it('never takes a mined report twice, or for the transaction after it', async () => {
    const approved = { ...tx('Approve'), txHash: '0xa', confirmed: true };
    // Another tab is at the wallet with the second transaction.
    given({ status: 'signing', transactions: [approved, { ...tx('Supply'), nonce: 6 }] });
    expect((await patch({ status: 'confirmed', txHash: '0xa' })).status).toBe(200);
    expect(step.status).toBe('signing');
    expect(step.transactions?.[1]).toEqual({ ...tx('Supply'), nonce: 6 });

    given({ status: 'bridging', txHash: '0xa', transactions: [approved] });
    expect((await patch({ status: 'confirmed', txHash: '0xa' })).status).toBe(200);
    expect(step.status).toBe('bridging'); // mined, not arrived
    expect((await patch({ status: 'confirmed', txHash: '0xb' })).status).toBe(409);
  });

  it('takes the hash of a transaction that was sped up, and no other', async () => {
    given({ status: 'signing', transactions: [{ ...tx('Supply'), txHash: '0xa' }] });
    expect((await patch({ status: 'confirmed', txHash: '0xb' })).status).toBe(409);
    expect((await patch({ status: 'confirmed', txHash: '0xb', replaces: '0xa' })).status).toBe(200);
    expect(step).toMatchObject({ status: 'confirmed', txHash: '0xb' });
  });

  it('never lets a step that was sent be signed again', async () => {
    given({ status: 'signing', transactions: [{ ...tx('Supply'), nonce: 5, txHash: '0xa' }] });
    for (const status of ['ready', 'pending'])
      expect((await patch({ status })).status, status).toBe(409);
    expect((await patch({ status: 'signing', acknowledged: true })).status).toBe(409);
    expect((await patch({ status: 'signing', txHash: '0xother' })).status).toBe(409);
    expect(step.transactions?.[0].txHash).toBe('0xa');
    // Reverted on-chain, so it moved nothing.
    expect((await patch({ status: 'failed', txHash: '0xa' })).status).toBe(200);
    expect(step.status).toBe('failed');
  });

  it('goes back to ready when the user declines', async () => {
    given({ status: 'signing' });
    expect((await patch({ status: 'ready' })).status).toBe(200);
    expect(step.status).toBe('ready');
  });

  it('does not ask the wallet when its nonce cannot be read', async () => {
    chain.getTransactionCount.mockRejectedValue(new Error('rpc down'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await patch({ status: 'signing', acknowledged: true })).error).toContain(
      'Nothing was sent',
    );
    expect(step.status).toBe('ready');
  });

  it('refuses an expired bridge quote', async () => {
    given({
      route: { bridgeId: 'across', feeUsd: 1, estimatedTimeSeconds: 1, expiresAt: '2020-01-01' },
    });
    expect((await patch({ status: 'signing', acknowledged: true })).error).toContain('expired');
  });

  it('completes a bridge step only after delivery', async () => {
    given({ status: 'bridging', txHash: '0xa' });
    expect((await patch({ status: 'signing', acknowledged: true })).status).toBe(409);
    expect((await patch({ status: 'confirmed' })).status).toBe(200);
    expect(step).toMatchObject({ status: 'confirmed', txHash: '0xa' });
    expect((await patch({ status: 'confirmed' })).status).toBe(200); // the answer was lost
  });

  describe('when the wallet’s answer was lost', () => {
    const lost = () => given({ status: 'signing', transactions: [{ ...tx('Supply'), nonce: 5 }] });
    const sent = { from: WALLET, to: '0xabc', input: '0xf00d', value: 0n, nonce: 5 };

    it('starts again only if the chain shows nothing was sent', async () => {
      lost();
      chain.getTransactionCount.mockResolvedValue(6);
      expect((await patch({ status: 'pending' })).error).toContain('cannot rule out');
      chain.getTransactionCount.mockResolvedValue(5);
      chain.getCode.mockResolvedValue('0x60'); // a smart account can act without its nonce
      expect((await patch({ status: 'pending' })).status).toBe(409);
      chain.getCode.mockResolvedValue('0x');
      expect((await patch({ status: 'pending' })).status).toBe(200);
      expect(step.status).toBe('pending');
    });

    it.each([
      ['another call', { ...sent, input: '0xbeef' }],
      ['another wallet', { ...sent, from: '0xother' }],
      ['an older transaction', { ...sent, nonce: 4 }],
      ['no transaction', null],
    ])('turns down the hash of %s', async (_, found) => {
      lost();
      chain.getTransaction.mockResolvedValue(found);
      const res = await patch({ status: 'signing', txHash: '0xa', verify: true });
      expect(res.status).toBe(409);
      expect(step.transactions?.[0].txHash).toBeUndefined();
    });

    it('frees the step only if another transaction is all the wallet sent since', async () => {
      const cancel = { ...sent, input: '0x', blockNumber: 9n };
      const release = () => patch({ status: 'signing', txHash: '0xc', verify: true });
      lost();
      chain.getTransaction.mockResolvedValue(cancel);
      chain.getTransactionCount.mockResolvedValue(7); // the step's own could be the next one
      expect((await release()).status).toBe(409);
      chain.getTransactionCount.mockResolvedValue(6);
      chain.getTransaction.mockResolvedValue({ ...cancel, blockNumber: null });
      expect((await release()).status).toBe(409);
      chain.getTransaction.mockResolvedValue(cancel);
      expect((await release()).status).toBe(200);
      expect(step.status).toBe('failed');
    });

    it('takes the hash of the transaction it asked for', async () => {
      lost();
      chain.getTransaction.mockResolvedValue(sent);
      const res = await patch({ status: 'signing', txHash: '0xa', verify: true });
      expect(res.status).toBe(200);
      expect(step.transactions?.[0].txHash).toBe('0xa');
    });
  });
});
