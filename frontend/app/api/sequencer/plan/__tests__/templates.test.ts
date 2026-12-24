import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchTokenPrices } from '@/lib/data/prices';
import { createSequencePlan } from '@/lib/data/sequencePlans';
import { previewPendleRedemption } from '@/lib/plugins/protocols/pendle';
import type { SequencePlan } from '@/types/sequencer';
import { POST } from '../route';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/server/rateLimit', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  enforceRateLimit: async () => null,
}));
vi.mock('@/lib/data/sequencePlans', () => ({ createSequencePlan: vi.fn() }));
vi.mock('@/lib/data/prices', () => ({ fetchTokenPrices: vi.fn() }));
vi.mock('@/lib/plugins/protocols/pendle', () => ({ previewPendleRedemption: vi.fn() }));

const WALLET = '0x8ab71ad4037a06002fdcfbef051f2fa9799df240';
const PRICES = {
  'coingecko:usd-coin': 1,
  'coingecko:weth': 3000,
  'coingecko:wrapped-bitcoin': 60000,
};

const PARAMS: Record<string, Record<string, unknown>> = {
  bridgeAndDeposit: {
    asset: 'USDC',
    amount: '250000000',
    fromChain: 'ethereum',
    toChain: 'base',
    fromProtocol: 'wallet',
    toProtocol: 'aave',
  },
  repayAndWithdraw: {
    borrowAsset: 'USDC',
    borrowAmount: '250000000',
    collateralAsset: 'WETH',
    collateralAmount: '100000000000000000',
    protocol: 'aave',
    chain: 'ethereum',
  },
  crossChainRebalance: {
    asset: 'USDC',
    amount: '250000000',
    fromProtocol: 'aave',
    fromChain: 'arbitrum',
    toProtocol: 'aave',
    toChain: 'base',
  },
  deleverageAave: {
    borrowAsset: 'USDC',
    collateralAsset: 'WETH',
    totalDebt: '3000000000',
    totalCollateral: '2500000000000000000',
    totalDebtUsd: 1,
    totalCollateralUsd: 1,
    initialHealthFactor: 2,
    cycles: 2,
    protocol: 'aave',
    chain: 'ethereum',
  },
  exitPendle: {
    ptAsset: 'PT-eETH',
    ptAddress: '0x35D1A6fD38F0839e3F9329C356391d4e0258B0A8',
    amount: '950000000000000000',
    underlyingAsset: 'WETH',
    fromChain: 'ethereum',
    toChain: 'arbitrum',
    toProtocol: 'aave',
  },
};

async function post(templateId: string, params: unknown, customPlan?: unknown) {
  const res = await POST(
    new Request('http://localhost/api/sequencer/plan', {
      method: 'POST',
      body: JSON.stringify({ templateId, params, customPlan, walletAddress: WALLET }),
    }),
  );
  return { status: res.status, body: await res.json() };
}

const savedPlan = (): SequencePlan => vi.mocked(createSequencePlan).mock.calls[0][0];

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(fetchTokenPrices).mockResolvedValue(PRICES);
  vi.mocked(previewPendleRedemption).mockResolvedValue('1000000000000000000');
  vi.mocked(createSequencePlan).mockImplementation(async (plan) => plan);
});

describe('POST /api/sequencer/plan with a template', () => {
  it.each([
    ['bridgeAndDeposit', 250, ['bridge', 'deposit']],
    ['repayAndWithdraw', 250, ['repay', 'withdraw']],
    ['crossChainRebalance', 250, ['withdraw', 'bridge', 'deposit']],
    ['deleverageAave', 3000, ['repay-0', 'withdraw-0', 'repay-1', 'withdraw-1']],
    ['exitPendle', 2850, ['redeem', 'bridge', 'deposit']],
  ])('builds %s, sized at the fetched price', async (templateId, positionSizeUsd, stepIds) => {
    const { status, body } = await post(templateId, PARAMS[templateId]);
    expect(status).toBe(200);
    expect(body.plan).toMatchObject({ walletAddress: WALLET, status: 'draft', positionSizeUsd });
    expect(body.plan.steps.map((s: { id: string }) => s.id)).toEqual(stepIds);
    expect(createSequencePlan).toHaveBeenCalledWith(expect.anything(), templateId);
  });

  it.each(Object.keys(PARAMS))('refuses %s with missing parameters', async (templateId) => {
    const { status, body } = await post(templateId, {});
    expect(status).toBe(400);
    expect(body.error).toBe(`Invalid parameters for ${templateId}`);
    expect('details' in body).toBe(templateId === 'deleverageAave');
    expect(fetchTokenPrices).not.toHaveBeenCalled();
  });

  it.each([
    ['bridgeAndDeposit', { amount: '250000' }, '0.25'],
    ['repayAndWithdraw', { borrowAmount: 'abc' }, '0.00'],
    ['deleverageAave', { totalDebt: '250000' }, '0.25'],
  ])('refuses a %s below the minimum size', async (templateId, change, usd) => {
    const { status, body } = await post(templateId, { ...PARAMS[templateId], ...change });
    expect(status).toBe(400);
    expect(body.error).toBe(`Minimum transaction size of $1 USD required. Current: $${usd}`);
  });

  it('refuses a token it does not support', async () => {
    const one = await post('bridgeAndDeposit', { ...PARAMS.bridgeAndDeposit, asset: 'DOGE' });
    expect(one).toEqual({
      status: 400,
      body: { error: "Asset 'DOGE' is not currently supported." },
    });
    const two = await post('deleverageAave', { ...PARAMS.deleverageAave, collateralAsset: 'DOGE' });
    expect(two).toEqual({ status: 400, body: { error: 'Unsupported asset for de-leveraging' } });
  });

  it('answers 500 when a price is missing', async () => {
    vi.mocked(fetchTokenPrices).mockResolvedValue({});
    expect(await post('bridgeAndDeposit', PARAMS.bridgeAndDeposit)).toEqual({
      status: 500,
      body: { error: "Could not fetch price for asset 'USDC'. Please try again." },
    });
    expect(await post('deleverageAave', PARAMS.deleverageAave)).toEqual({
      status: 500,
      body: { error: 'Could not fetch asset prices for de-leveraging' },
    });
  });

  it('sizes a Pendle exit from the redemption preview, and refuses without one', async () => {
    const { body } = await post('exitPendle', PARAMS.exitPendle);
    expect(previewPendleRedemption).toHaveBeenCalledWith({
      chain: 'ethereum',
      receiver: WALLET,
      ptAddress: PARAMS.exitPendle.ptAddress,
      amountIn: '950000000000000000',
      underlyingAddress: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
      slippagePercent: 0.5,
    });
    expect(body.plan.steps[2].buildParams.amount).toBe('995000000000000000');

    vi.mocked(createSequencePlan).mockClear();
    vi.mocked(previewPendleRedemption).mockResolvedValue(null);
    const refused = await post('exitPendle', PARAMS.exitPendle);
    expect(refused.status).toBe(400);
    expect(refused.body.error).toContain('the exit cannot be sized safely');
    expect(createSequencePlan).not.toHaveBeenCalled();
  });

  it('refuses a Pendle exit whose token has no address on the source chain', async () => {
    const { status } = await post('exitPendle', {
      ...PARAMS.exitPendle,
      underlyingAsset: 'WBTC',
      fromChain: 'base',
    });
    expect(status).toBe(400);
    expect(previewPendleRedemption).not.toHaveBeenCalled();
  });

  it('answers 500 when the plan is not saved', async () => {
    vi.mocked(createSequencePlan).mockResolvedValue(null);
    expect(await post('bridgeAndDeposit', PARAMS.bridgeAndDeposit)).toEqual({
      status: 500,
      body: { error: 'Failed to save plan to database' },
    });
  });
});

describe('POST /api/sequencer/plan with a custom plan', () => {
  const tx = {
    action: 'withdraw',
    protocol: 'aave',
    chain: 'ethereum',
    asset: 'USDC',
    amount: '1000000',
    userAddress: WALLET,
    extraParams: { isWei: true },
  };
  const step = (id: string, pluginId: string, buildParams: unknown, dependsOn: string[] = []) => ({
    id,
    label: id,
    chain: 'ethereum',
    pluginId,
    dependsOn,
    status: 'pending',
    buildParams,
  });

  it('stores every kind of step as it was sent', async () => {
    const steps = [
      step('withdraw', 'aave', tx),
      step('bridge', 'across', {
        fromChain: 'ethereum',
        toChain: 'base',
        token: 'USDC',
        amount: '1000000',
        recipientAddress: WALLET,
        slippagePercent: 0.5,
      }),
      step('swap', '1inch', {
        ...tx,
        action: 'swap',
        protocol: '1inch',
        extraParams: { toToken: 'WETH', feeUsd: 0.4, isWei: true },
      }),
      step('note', 'aave', { ...tx, amountUsd: 5 }),
    ];
    const { status } = await post('custom', undefined, {
      description: 'Mine',
      positionSizeUsd: 5,
      steps,
    });
    expect(status).toBe(200);
    expect(savedPlan()).toMatchObject({
      templateId: 'custom',
      status: 'draft',
      walletAddress: WALLET,
      description: 'Mine',
      positionSizeUsd: 5,
      totalCostUsd: 0,
    });
    expect(savedPlan().steps).toEqual(steps);
  });

  it.each([
    ['no amount', { ...tx, amount: undefined }],
    ['an action Verdant does not know', { ...tx, action: 'donate' }],
    ['nothing in it', {}],
  ])('refuses a step with %s', async (_, buildParams) => {
    const res = await post('custom', undefined, {
      description: 'Mine',
      steps: [step('withdraw', 'aave', buildParams)],
    });
    expect(res).toEqual({ status: 400, body: { error: 'Invalid step configuration' } });
    expect(createSequencePlan).not.toHaveBeenCalled();
  });
});
