import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getSequencePlan, updateSequencePlanStep } from '@/lib/data/sequencePlans';
import { BRIDGE_REGISTRY } from '@/lib/plugins/bridges';
import { PROTOCOL_REGISTRY } from '@/lib/plugins/protocols';
import { remainingTransactions } from '@/lib/server/remainingTransactions';
import { simulateTransactions } from '@/lib/simulation/simulate';
import type { SequencePlan, SequenceStep } from '@/types/sequencer';
import type { BridgeQuote, BridgeQuoteParams, UnsignedTx } from '@/types/shared';
import { POST } from '../route';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/data/sequencePlans', () => ({
  getSequencePlan: vi.fn(),
  updateSequencePlanStep: vi.fn(),
}));
vi.mock('@/lib/simulation/simulate', () => ({ simulateTransactions: vi.fn() }));
vi.mock('@/lib/data/prices', () => ({ getNativeAssetPrice: async () => 3000 }));
vi.mock('@/lib/server/rateLimit', () => ({ enforceRateLimit: async () => null }));
vi.mock('@/lib/server/rpc', () => ({
  getPublicClient: () => ({ getGasPrice: async () => 10n ** 9n }),
}));
vi.mock('@/lib/server/remainingTransactions', () => ({ remainingTransactions: vi.fn() }));
vi.mock('@/lib/plugins/protocols', () => ({
  PROTOCOL_REGISTRY: {
    aave: { builder: { buildTx: vi.fn() } },
    pendle: { builder: { buildTx: vi.fn() } },
    euler: { displayName: 'Euler', unavailableReason: 'No verified vaults.' },
  },
}));
vi.mock('@/lib/plugins/bridges', () => ({
  BRIDGE_REGISTRY: {
    across: { displayName: 'Across', getQuote: vi.fn(), buildBridgeTx: vi.fn() },
    layerzero: { displayName: 'CCTP', getQuote: vi.fn(), unavailableReason: 'No delivery yet.' },
  },
}));

const WALLET = '0x1234567890123456789012345678901234567890';
const tx = (description: string, data = '0xda7a'): UnsignedTx => ({
  chainId: 1,
  to: '0xTo',
  data,
  value: 0n,
  description,
});

const BRIDGE: BridgeQuoteParams = {
  fromChain: 'ethereum',
  toChain: 'base',
  token: 'USDC',
  amount: '100',
  recipientAddress: WALLET,
  slippagePercent: 0.5,
};
const QUOTE: BridgeQuote = {
  bridgeId: 'across',
  feeUsd: 0.9,
  estimatedTimeSeconds: 30,
  expectedOutputAmount: '99',
  minOutputAmount: '98',
  slippagePercent: 0.5,
  expiresAt: new Date('2099-01-01'),
  rawQuote: { depositAddress: '0xdep', orderId: '0xorder' },
};

/** Puts one step in the plan, and keeps what the route saves over it. */
let step: SequenceStep;
const given = (fields: Partial<SequenceStep> = {}, others: SequenceStep[] = []) => {
  step = {
    id: 's',
    label: 'Supply',
    chain: 'ethereum',
    pluginId: 'aave',
    status: 'pending',
    dependsOn: [],
    buildParams: {
      action: 'supply',
      protocol: 'aave',
      chain: 'ethereum',
      asset: 'USDC',
      amount: '100',
      userAddress: WALLET,
    },
    ...fields,
  };
  vi.mocked(getSequencePlan).mockImplementation(
    async () =>
      ({ id: 'p', walletAddress: WALLET, steps: [step, ...others] }) as unknown as SequencePlan,
  );
};

async function simulate(body: Record<string, unknown> = {}) {
  const res = await POST(
    new Request('http://localhost/x', {
      method: 'POST',
      body: JSON.stringify({
        planId: '00000000-0000-0000-0000-000000000000',
        stepId: 's',
        walletAddress: WALLET,
        ...body,
      }),
    }),
  );
  return { status: res.status, body: await res.json() };
}
const simulated = () => vi.mocked(simulateTransactions).mock.lastCall?.[0].transactions;
const saved = () => step.transactions?.map((t) => t.unsignedTx.description);

beforeEach(() => {
  vi.resetAllMocks();
  given();
  vi.mocked(PROTOCOL_REGISTRY.aave.builder.buildTx).mockResolvedValue([
    tx('Approve', '0xa1'),
    tx('Supply', '0xb2'),
  ]);
  vi.mocked(BRIDGE_REGISTRY.across.getQuote).mockResolvedValue(QUOTE);
  vi.mocked(BRIDGE_REGISTRY.across.buildBridgeTx).mockResolvedValue([tx('Approve'), tx('Bridge')]);
  vi.mocked(remainingTransactions).mockImplementation(async (_step, built) => built);
  vi.mocked(simulateTransactions).mockResolvedValue({
    success: true,
    gasEstimate: 21000n,
    simulatedAt: new Date(),
  });
  vi.mocked(updateSequencePlanStep).mockImplementation(async (_plan, _step, steps) => {
    step = steps[0];
    return true;
  });
});

describe('Simulate API Route', () => {
  it('should return 403 if wallet addresses do not match (auth failure)', async () => {
    expect((await simulate({ walletAddress: '0xOther' })).status).toBe(403);
  });

  it('simulates and keeps every transaction of a step, in order', async () => {
    const res = await simulate();
    expect(res.status).toBe(200);
    expect(res.body.simulation.success).toBe(true);
    expect(simulated()?.map((t) => t.data)).toEqual(['0xa1', '0xb2']);
    expect(saved()).toEqual(['Approve', 'Supply']);
    expect(step.status).toBe('ready');
  });

  it('keeps what is mined and simulates only the rest', async () => {
    given({ transactions: [{ unsignedTx: tx('Approve'), txHash: '0xa', confirmed: true }] });
    vi.mocked(remainingTransactions).mockResolvedValue([tx('Supply', '0xb2')]);
    await simulate();
    expect(simulated()?.map((t) => t.data)).toEqual(['0xb2']);
    expect(saved()).toEqual(['Approve', 'Supply']);
    expect(step.transactions?.[0]).toMatchObject({ txHash: '0xa', confirmed: true });
  });

  it.each([
    'signing',
    'bridging',
    'confirmed',
  ] as const)('refuses a step that is %s, which could send it twice', async (status) => {
    given({ status });
    expect((await simulate()).status).toBe(409);
    expect(updateSequencePlanStep).not.toHaveBeenCalled();
  });

  it('refuses a step whose dependencies are not confirmed', async () => {
    given({ dependsOn: ['before'] }, [{ ...step, id: 'before', status: 'bridging' }]);
    expect((await simulate()).status).toBe(409);
  });

  it('should handle a failed simulation', async () => {
    vi.mocked(simulateTransactions).mockResolvedValue({
      success: false,
      revertReason: 'Insufficient funds',
      simulatedAt: new Date(),
    });
    const res = await simulate();
    expect(res.status).toBe(200);
    expect(res.body.simulation.revertReason).toBe('Insufficient funds');
    expect(step.status).toBe('failed');
  });

  it('should return 400 if buildTx returns an empty array', async () => {
    vi.mocked(PROTOCOL_REGISTRY.aave.builder.buildTx).mockResolvedValue([]);
    const res = await simulate();
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('failed to build one');
  });

  it('should detect Pendle stub data and return 400', async () => {
    given({ pluginId: 'pendle' });
    vi.mocked(PROTOCOL_REGISTRY.pendle.builder.buildTx).mockResolvedValue([tx('Stub', '0x')]);
    const res = await simulate();
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('stub data');
  });

  it('should return 500 if updateSequencePlanStep fails', async () => {
    vi.mocked(updateSequencePlanStep).mockResolvedValue(false);
    const res = await simulate();
    expect(res.status).toBe(500);
    expect(res.body.error).toContain('Failed to save simulation result');
  });
});

describe('a bridge step', () => {
  const bridge = (params: Partial<BridgeQuoteParams> = {}) =>
    given({ pluginId: 'across', buildParams: { ...BRIDGE, ...params } });

  it('quotes the chosen route itself and signs from that one quote', async () => {
    bridge();
    expect((await simulate({ bridgeId: 'across' })).status).toBe(200);
    expect(BRIDGE_REGISTRY.across.getQuote).toHaveBeenCalledTimes(1);
    expect(BRIDGE_REGISTRY.across.getQuote).toHaveBeenCalledWith(BRIDGE);
    expect(saved()).toEqual(['Approve', 'Bridge']);
    expect(step.route).toEqual({
      bridgeId: 'across',
      feeUsd: 0.9,
      estimatedTimeSeconds: 30,
      expiresAt: '2099-01-01T00:00:00.000Z',
      outputAmount: '98',
      depositAddress: '0xdep',
      orderId: '0xorder',
    });
  });

  it('refuses a bridge that cannot finish the step', async () => {
    bridge();
    const res = await simulate({ bridgeId: 'layerzero' });
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('No delivery yet.');
    expect(BRIDGE_REGISTRY.layerzero.getQuote).not.toHaveBeenCalled();
  });

  it.each([
    ['another wallet', { recipientAddress: '0x0000000000000000000000000000000000000001' }],
    ['an EVM address on Solana', { toChain: 'solana' as const }],
  ])('refuses to deliver to %s', async (_, params) => {
    bridge(params);
    expect((await simulate()).status).toBe(400);
    expect(BRIDGE_REGISTRY.across.getQuote).not.toHaveBeenCalled();
  });
});

describe('a step that spends what a bridge delivered', () => {
  const bridged = (outputAmount?: string): SequenceStep => ({
    id: 'bridge',
    label: 'Bridge',
    chain: 'arbitrum',
    pluginId: 'across',
    status: 'confirmed',
    dependsOn: [],
    buildParams: { ...BRIDGE, fromChain: 'arbitrum', toChain: 'ethereum' },
    route: {
      bridgeId: 'across',
      feeUsd: 1,
      estimatedTimeSeconds: 1,
      expiresAt: '2099-01-01T00:00:00.000Z',
      outputAmount,
    },
  });

  it('never asks for more than arrived, and saves the amount it uses', async () => {
    given({ dependsOn: ['bridge'] }, [bridged('98')]);
    expect((await simulate()).status).toBe(200);
    expect(PROTOCOL_REGISTRY.aave.builder.buildTx).toHaveBeenCalledWith(
      expect.objectContaining({ amount: '98' }),
    );
    expect(step.buildParams.amount).toBe('98');
  });

  it('never asks for more than planned either', async () => {
    given({ dependsOn: ['bridge'] }, [bridged('500')]);
    await simulate();
    expect(step.buildParams.amount).toBe('100');
  });

  it('refuses to guess when the delivered amount is unknown', async () => {
    given({ dependsOn: ['bridge'] }, [bridged()]);
    const res = await simulate();
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('how much arrived');
  });
});

it('refuses a step that acts for a wallet other than the plan owner', async () => {
  given();
  given({ buildParams: { ...step.buildParams, userAddress: `0x${'9'.repeat(40)}` } as never });
  const res = await simulate();
  expect(res.status).toBe(400);
  expect(res.body.error).toContain('wallet that owns this plan');
  expect(PROTOCOL_REGISTRY.aave.builder.buildTx).not.toHaveBeenCalled();
});

it('refuses a protocol that is withheld', async () => {
  given({ pluginId: 'euler' });
  const res = await simulate();
  expect(res.status).toBe(400);
  expect(res.body.error).toContain('No verified vaults.');
});
