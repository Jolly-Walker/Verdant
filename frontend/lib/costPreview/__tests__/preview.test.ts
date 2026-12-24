import { beforeEach, describe, expect, it, vi } from 'vitest';
import { findPoolApyByIds } from '@/lib/data/poolApyLookup';
import { BRIDGE_REGISTRY } from '@/lib/plugins/bridges';
import { CHAIN_REGISTRY } from '@/lib/plugins/chains';
import type { SequencePlan, SequenceStep } from '@/types/sequencer';
import { calculateMoveCost, calculatePlanCost } from '../calculator';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/data/prices', () => ({ getEthPrice: async () => 3000 }));
vi.mock('@/lib/server/rpc', () => ({ fetchGasPrice: async () => 20 }));
vi.mock('@/lib/data/poolApyLookup', () => ({ findPoolApyByIds: vi.fn() }));
vi.mock('@/lib/plugins/chains', () => {
  const chain = (usd: number) => ({ estimateGasCostUsd: vi.fn(async () => usd) });
  return { CHAIN_REGISTRY: { ethereum: chain(15), base: chain(0.5) } };
});
vi.mock('@/lib/plugins/bridges', () => ({
  BRIDGE_REGISTRY: { across: { id: 'across', getQuote: vi.fn() } },
}));

const withdraw: SequenceStep = {
  id: 'withdraw',
  label: 'Withdraw',
  chain: 'ethereum',
  pluginId: 'aave',
  dependsOn: [],
  status: 'pending',
  buildParams: {
    action: 'withdraw',
    protocol: 'aave',
    chain: 'ethereum',
    asset: 'USDC',
    amount: '10000000000',
    userAddress: '0x1',
  },
};
const bridge = (token: string, pluginId = 'across'): SequenceStep => ({
  id: 'bridge',
  label: 'Bridge',
  chain: 'ethereum',
  pluginId,
  dependsOn: ['withdraw'],
  status: 'pending',
  buildParams: {
    fromChain: 'ethereum',
    toChain: 'base',
    token,
    amount: '10000000000',
    recipientAddress: '0x1',
    slippagePercent: 0.5,
  },
});
const plan = (fields: Partial<SequencePlan>): SequencePlan => ({
  id: 'p',
  walletAddress: '0x1',
  createdAt: new Date(),
  steps: [withdraw, bridge('USDC')],
  status: 'draft',
  totalCostUsd: 0,
  positionSizeUsd: 10_000,
  description: '',
  ...fields,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.mocked(BRIDGE_REGISTRY.across.getQuote).mockResolvedValue({
    bridgeId: 'across',
    feeUsd: 4,
    estimatedTimeSeconds: 60,
    expectedOutputAmount: '1',
    slippagePercent: 0.1,
    expiresAt: new Date('2026-12-24T00:00:00Z'),
    rawQuote: {},
  });
});

describe('the cost of a plan', () => {
  it('itemises gas per step and the quoted bridge fee and slippage', async () => {
    const result = await calculatePlanCost({
      plan: plan({}),
      currentApy: 0.04,
      targetApy: 0.0765,
    });
    expect(result).toMatchObject({
      steps: [
        { stepId: 'withdraw', stepLabel: 'Withdraw', chain: 'ethereum', gasCostUsd: 15 },
        {
          stepId: 'bridge',
          gasCostUsd: 15,
          bridgeFeeUsd: 4,
          slippageUsd: 10,
          quoteExpiresAt: '2026-12-24T00:00:00.000Z',
        },
      ],
      totalCostUsd: 44,
      totalGasUsd: 30,
      totalBridgeFeeUsd: 4,
      totalSlippageUsd: 10,
      currentApyDecimal: 0.04,
      targetApyDecimal: 0.0765,
      targetUtilisationDecimal: null,
      warnings: [{ type: 'long_breakeven' }],
    });
    expect(result.steps[0].bridgeFeeUsd).toBeUndefined();
    expect(result.dailyYieldGainUsd).toBeCloseTo(1);
    expect(result.breakEvenDays).toBeCloseTo(44);
    expect(result.deleverageBreakEven).toBeUndefined();
  });

  it('prices gas from the transaction a step signs next', async () => {
    const unsignedTx = { chainId: 1, to: '0x2', data: '0x3', value: 0n, description: '' };
    await calculatePlanCost({
      plan: plan({ steps: [{ ...withdraw, transactions: [{ unsignedTx }] }] }),
    });
    expect(CHAIN_REGISTRY.ethereum.estimateGasCostUsd).toHaveBeenCalledWith(unsignedTx);
  });

  it('estimates the bridge costs when no quote comes back', async () => {
    vi.mocked(BRIDGE_REGISTRY.across.getQuote).mockRejectedValueOnce(new Error('down'));
    const stable = await calculatePlanCost({ plan: plan({}) });
    expect(stable.steps[1]).toMatchObject({ bridgeFeeUsd: expect.closeTo(6), slippageUsd: 10 });

    vi.mocked(BRIDGE_REGISTRY.across.getQuote).mockResolvedValueOnce(null);
    const other = await calculatePlanCost({ plan: plan({ steps: [bridge('WETH')] }) });
    expect(other.steps[0]).toMatchObject({ bridgeFeeUsd: expect.closeTo(12), slippageUsd: 30 });

    const unknown = await calculatePlanCost({
      plan: plan({ steps: [bridge('USDC', 'nowhere')] }),
    });
    expect(unknown.totalCostUsd).toBe(15);
  });

  it('says when the move never pays for itself', async () => {
    const cost = (currentApy?: number, targetApy?: number) =>
      calculatePlanCost({ plan: plan({}), currentApy, targetApy });
    expect((await cost(0.05, 0.05)).breakEvenDays).toBe(Infinity);
    expect((await cost(0, 0)).breakEvenDays).toBe(Infinity);
    const worse = await cost(0.05, 0.01);
    expect(worse.breakEvenDays).toBe(-1);
    expect(worse.netUpliftDecimal).toBeCloseTo(-0.04);
  });

  it('compares nothing when a rate is unknown', async () => {
    const unknown = { netUpliftDecimal: null, dailyYieldGainUsd: null, breakEvenDays: null };
    expect(await calculatePlanCost({ plan: plan({}), targetApy: 0.05 })).toMatchObject({
      ...unknown,
      currentApyDecimal: null,
      targetApyDecimal: 0.05,
    });
    expect(await calculatePlanCost({ plan: plan({}), currentApy: 0 })).toMatchObject({
      ...unknown,
      currentApyDecimal: 0,
      targetApyDecimal: null,
    });
  });

  it('sizes a plan without a position from its own cost, or from $10,000', async () => {
    const steps = [bridge('USDC')];
    const sized = await calculatePlanCost({
      plan: plan({ steps, positionSizeUsd: undefined, totalCostUsd: 500 }),
    });
    expect(sized.totalSlippageUsd).toBe(0.5);
    const unsized = await calculatePlanCost({
      plan: plan({ steps, positionSizeUsd: undefined }),
    });
    expect(unsized.totalSlippageUsd).toBe(10);
  });

  it('works out what unwinding an Aave loop saves', async () => {
    const input = { borrowApy: 0.05, supplyApy: 0.02 };
    const unwind = plan({ templateId: 'deleverageAave', steps: [withdraw] });
    expect((await calculatePlanCost({ plan: unwind, ...input })).deleverageBreakEven).toEqual({
      annualInterestSavingsUsd: 500,
      annualCollateralCostUsd: 260,
      netAnnualUpliftUsd: 240,
      breakEvenDays: (15 / 240) * 365,
    });
    const loss = await calculatePlanCost({
      plan: unwind,
      ...input,
      totalCollateralUsd: 30_000,
    });
    expect(loss.deleverageBreakEven).toMatchObject({
      netAnnualUpliftUsd: -100,
      breakEvenDays: Infinity,
    });
    const other = await calculatePlanCost({ plan: plan({}), ...input });
    expect(other.deleverageBreakEven).toBeUndefined();
  });
});

describe('the cost of a move without a plan', () => {
  const move = {
    asset: 'USDC',
    amountUsd: 10_000,
    sourceProtocol: 'aave',
    sourceChain: 'ethereum',
    destProtocol: 'morpho',
    destChain: 'base',
  } as const;

  beforeEach(() => {
    vi.mocked(findPoolApyByIds).mockImplementation(async (protocol) => ({
      poolId: 'p',
      apy: protocol === 'aave' ? 0.04 : 0.0765,
      borrowApyDecimal: null,
      tvlUsd: 1,
      utilisationDecimal: 0.95,
    }));
  });

  it('estimates the bridge from the size of the move', async () => {
    const result = await calculateMoveCost(move);
    expect(result).toMatchObject({
      steps: [
        {
          stepLabel: 'Bridge USDC',
          chain: 'ethereum',
          bridgeFeeUsd: expect.closeTo(6),
          slippageUsd: 10,
        },
        { stepLabel: 'Deposit into morpho', chain: 'base' },
      ],
      totalBridgeFeeUsd: expect.closeTo(6),
      totalSlippageUsd: 10,
      currentApyDecimal: 0.04,
      targetApyDecimal: 0.0765,
      targetUtilisationDecimal: 0.95,
      warnings: [],
    });
    expect(result.totalGasUsd).toBeCloseTo(0.00093, 8);
    expect(result.totalCostUsd).toBeCloseTo(16.00093, 8);
    expect(result.dailyYieldGainUsd).toBeCloseTo(1);
    expect(result.breakEvenDays).toBeCloseTo(16.00093, 5);
  });

  it('charges more for a volatile token, and no bridge fee on one chain', async () => {
    expect(await calculateMoveCost({ ...move, asset: 'WETH' })).toMatchObject({
      totalBridgeFeeUsd: expect.closeTo(12),
      totalSlippageUsd: 30,
    });
    const sameChain = await calculateMoveCost({ ...move, destChain: 'ethereum' });
    expect(sameChain).toMatchObject({ totalBridgeFeeUsd: 0, totalSlippageUsd: 5 });
    expect(sameChain.steps[0].bridgeFeeUsd).toBeUndefined();
  });

  it('leaves a rate it cannot find unknown', async () => {
    vi.mocked(findPoolApyByIds).mockRejectedValue(new Error('down'));
    expect(await calculateMoveCost(move)).toMatchObject({
      currentApyDecimal: null,
      targetApyDecimal: null,
      targetUtilisationDecimal: null,
      dailyYieldGainUsd: null,
      breakEvenDays: null,
    });
  });
});
