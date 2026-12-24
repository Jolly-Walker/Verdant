/**
 * @vitest-environment jsdom
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SequencePlan, TemplateId, TemplateParams } from '@/types/sequencer';
import { demoPlanCost } from '../cost';
import {
  buildDemoPlan,
  demoSimulation,
  loadDemoPlan,
  saveDemoPlan,
  updateDemoStep,
} from '../sequencer';

// What `useTemplateParams.buildParams` submits: base units, no USD values.
const REBALANCE: TemplateParams = {
  asset: 'USDC',
  amount: '180000000000',
  fromProtocol: 'aave',
  fromChain: 'arbitrum',
  toProtocol: 'morpho',
  toChain: 'base',
};

// What `LoopModal` submits: atomic units with USD values.
const LOOP_MODAL: TemplateParams = {
  borrowAsset: 'USDC',
  collateralAsset: 'WETH',
  totalDebt: '42000000000',
  totalCollateral: '28130000000000000000',
  totalDebtUsd: 42000,
  totalCollateralUsd: 95000,
  initialHealthFactor: 1.82,
  cycles: 1,
  protocol: 'aave',
  chain: 'ethereum',
  walletAddress: '',
  amountUsd: 42000,
};

const labels = (plan: SequencePlan) => plan.steps.map((s) => s.label);

const step = (plan: SequencePlan, id: string) => {
  const found = plan.steps.find((s) => s.id === id);
  if (!found) throw new Error(`no step ${id}`);
  return found;
};

const confirmAll = (plan: SequencePlan) =>
  plan.steps.reduce((p, s) => updateDemoStep(p, s.id, { status: 'confirmed' }), plan);

describe('buildDemoPlan', () => {
  it('builds the de-leverage plan for the position the user opened', () => {
    const plan = buildDemoPlan('deleverageAave', LOOP_MODAL);
    expect(plan.templateId).toBe('deleverageAave');
    expect(plan.positionSizeUsd).toBe(42000);
    expect(labels(plan)).toEqual(['Cycle 1: Repay 42,000 USDC', 'Cycle 1: Withdraw 28.13 WETH']);
  });

  it('prices a de-leverage form that carries no USD values', () => {
    const plan = buildDemoPlan('deleverageAave', {
      borrowAsset: 'USDC',
      collateralAsset: 'ETH',
      totalDebt: '100000000',
      totalCollateral: '1000000000000000000',
      initialHealthFactor: 2.5,
      cycles: 2,
      protocol: 'aave',
      chain: 'ethereum',
    });
    expect(plan.positionSizeUsd).toBe(100);
    expect(labels(plan)[0]).toBe('Cycle 1: Repay 50 USDC');
  });

  it.each<[TemplateId, TemplateParams, string[]]>([
    [
      'bridgeAndDeposit',
      { ...REBALANCE, fromProtocol: 'wallet', toProtocol: 'euler' },
      ['Bridge USDC from Arbitrum One to Base', 'Deposit USDC into Euler on Base'],
    ],
    [
      'crossChainRebalance',
      { ...REBALANCE, amount: '5000000000', toChain: 'ethereum' },
      [
        'Withdraw USDC from Aave V3 on Arbitrum One',
        'Bridge USDC from Arbitrum One to Ethereum',
        'Deposit USDC into Morpho on Ethereum',
      ],
    ],
    [
      'repayAndWithdraw',
      {
        borrowAsset: 'DAI',
        borrowAmount: '250000000000000000000',
        collateralAsset: 'WBTC',
        collateralAmount: '50000000',
        protocol: 'aave',
        chain: 'ethereum',
      },
      ['Repay 250 DAI on Aave V3', 'Withdraw 0.5 WBTC'],
    ],
    [
      'exitPendle',
      {
        ptAsset: 'PT-USDC',
        ptAddress: '0x1',
        amount: '1000000000',
        underlyingAsset: 'USDC',
        fromChain: 'ethereum',
        toChain: 'ethereum',
        toProtocol: 'aave',
      },
      ['Redeem PT-USDC for USDC on Ethereum', 'Deposit USDC into Aave V3 on Ethereum'],
    ],
    [
      'exitPendle',
      {
        ptAsset: 'PT-stETH',
        ptAddress: '0x1',
        amount: '11790000000000000000',
        underlyingAsset: 'stETH',
        fromChain: 'ethereum',
        toChain: 'ethereum',
        toProtocol: 'aave',
      },
      ['Redeem PT-stETH for stETH on Ethereum', 'Deposit stETH into Aave V3 on Ethereum'],
    ],
  ])('honours the parameters of %s', (templateId, params, expected) => {
    expect(labels(buildDemoPlan(templateId, params))).toEqual(expected);
  });

  it('keeps the base units a plan is given, from templates and from the custom builder', () => {
    const template = buildDemoPlan('crossChainRebalance', REBALANCE);
    expect(step(template, 'bridge').buildParams.amount).toBe('180000000000');

    const custom = buildDemoPlan('custom', {
      customPlan: {
        ...template,
        steps: [
          {
            ...step(template, 'bridge'),
            dependsOn: [],
            buildParams: { ...step(template, 'bridge').buildParams, amount: '179999100000' },
          },
        ],
      },
    });
    expect(custom.steps[0].buildParams.amount).toBe('179999100000');
  });

  it('rejects an empty or dust amount', () => {
    for (const amount of ['', '0', '500000']) {
      expect(() => buildDemoPlan('crossChainRebalance', { ...REBALANCE, amount })).toThrow();
    }
  });
});

describe('demo execution', () => {
  it('completes the plan only once every step is confirmed', () => {
    const plan = buildDemoPlan('crossChainRebalance', REBALANCE);
    expect(plan.status).toBe('draft');
    const started = updateDemoStep(plan, 'withdraw', { status: 'confirmed' });
    expect(started.status).toBe('in-progress');
    expect(confirmAll(plan).status).toBe('complete');
  });

  it('simulates the balance change of the step itself', () => {
    const plan = buildDemoPlan('crossChainRebalance', REBALANCE);
    expect(demoSimulation(step(plan, 'withdraw')).stateChanges).toMatchObject([
      { asset: 'USDC', change: '180000000000', decimals: 6, chainId: 'arbitrum' },
    ]);
    expect(demoSimulation(step(plan, 'deposit')).stateChanges).toMatchObject([
      { asset: 'USDC', change: '-180000000000', decimals: 6, chainId: 'base' },
    ]);
    const loop = buildDemoPlan('deleverageAave', LOOP_MODAL);
    expect(demoSimulation(step(loop, 'repay-0')).stateChanges).toMatchObject([
      { asset: 'USDC', change: '-42000000000', decimals: 6, chainId: 'ethereum' },
    ]);
  });

  it('re-prices the plan when the user picks another bridge', () => {
    const plan = buildDemoPlan('crossChainRebalance', REBALANCE);
    const bridge = step(plan, 'bridge');
    const next = updateDemoStep(plan, 'bridge', {
      status: 'confirmed',
      buildParams: { ...bridge.buildParams, feeUsd: 9 },
    });
    expect(next.totalCostUsd).toBeCloseTo(9 + 2 * 1.3);
    expect(demoPlanCost(next).totalCostUsd).toBe(next.totalCostUsd);
  });
});

describe('demo plan persistence', () => {
  beforeEach(() => window.sessionStorage.clear());

  it('restores progress, dates and bigints after a refresh', () => {
    const plan = buildDemoPlan('crossChainRebalance', REBALANCE);
    const simulation = demoSimulation(step(plan, 'withdraw'));
    const progressed = updateDemoStep(plan, 'withdraw', {
      status: 'confirmed',
      txHash: '0xdemo1',
      simulation,
    });
    saveDemoPlan(progressed);

    const restored = loadDemoPlan(plan.id);
    expect(restored).toEqual(progressed);
    expect(restored?.createdAt).toBeInstanceOf(Date);
    expect(restored?.steps[0].simulation?.simulatedAt).toBeInstanceOf(Date);
    expect(typeof restored?.steps[0].simulation?.gasEstimate).toBe('bigint');
  });

  it('keeps plans apart by id', () => {
    const first = buildDemoPlan('crossChainRebalance', REBALANCE);
    const second = buildDemoPlan('deleverageAave', LOOP_MODAL);
    saveDemoPlan(first);
    saveDemoPlan(second);
    expect(loadDemoPlan(first.id)?.templateId).toBe('crossChainRebalance');
    expect(loadDemoPlan('unknown')).toBeNull();
  });

  it('lets the user resume a step that was interrupted mid-flight', () => {
    const plan = buildDemoPlan('crossChainRebalance', REBALANCE);
    saveDemoPlan(updateDemoStep(plan, 'withdraw', { status: 'simulating' }));
    expect(loadDemoPlan(plan.id)?.steps[0].status).toBe('pending');
    saveDemoPlan(updateDemoStep(plan, 'withdraw', { status: 'signing' }));
    expect(loadDemoPlan(plan.id)?.steps[0].status).toBe('ready');
  });

  it('treats corrupt data and missing storage as no saved plan', () => {
    const plan = buildDemoPlan('crossChainRebalance', REBALANCE);
    window.sessionStorage.setItem(`verdant:demo-plan:${plan.id}`, '{oops');
    expect(loadDemoPlan(plan.id)).toBeNull();

    vi.stubGlobal('window', undefined);
    try {
      expect(() => saveDemoPlan(plan)).not.toThrow();
      expect(loadDemoPlan(plan.id)).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
