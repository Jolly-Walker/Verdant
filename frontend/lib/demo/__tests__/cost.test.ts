import { describe, expect, it } from 'vitest';
import { DEPOSIT_DESTINATIONS } from '@/lib/sequenceBuilder/destinations.mock';
import { depositTargetName } from '@/lib/sequenceBuilder/fixtures';
import type { SequencePlan, SequenceStep } from '@/types/sequencer';
import { demoBridgeRoutes, demoPlanCost } from '../cost';

const WALLET = '0xdemo';

function protocolStep(
  action: 'supply' | 'withdraw' | 'repay' | 'swap',
  overrides: Partial<SequenceStep> = {},
  extraParams?: Record<string, unknown>,
): SequenceStep {
  const pluginId = action === 'swap' ? '1inch' : action === 'supply' ? 'morpho' : 'aave';
  const chain = action === 'supply' ? 'base' : 'arbitrum';
  return {
    id: action,
    label: action,
    chain,
    pluginId,
    dependsOn: [],
    status: 'pending',
    buildParams: {
      action,
      protocol: pluginId,
      chain,
      asset: 'USDC',
      amount: '180000',
      userAddress: WALLET,
      extraParams,
    },
    ...overrides,
  };
}

function bridgeStep(feeUsd?: number): SequenceStep {
  return {
    id: 'bridge',
    label: 'bridge',
    chain: 'arbitrum',
    pluginId: 'across',
    dependsOn: [],
    status: 'pending',
    buildParams: {
      fromChain: 'arbitrum',
      toChain: 'base',
      token: 'USDC',
      amount: '180000000000',
      recipientAddress: WALLET,
      slippagePercent: 0.5,
      feeUsd,
    },
  };
}

function planOf(...steps: SequenceStep[]): SequencePlan {
  return {
    id: 'plan',
    walletAddress: WALLET,
    createdAt: new Date(),
    status: 'draft',
    totalCostUsd: 0,
    positionSizeUsd: 180_000,
    description: '',
    steps,
  };
}

describe('demoPlanCost', () => {
  it('itemizes every step of the plan and totals the rows', () => {
    const cost = demoPlanCost(
      planOf(protocolStep('withdraw'), bridgeStep(), protocolStep('supply')),
    );
    expect(cost.steps.map((s) => s.stepId)).toEqual(['withdraw', 'bridge', 'supply']);
    const rows = cost.steps.reduce(
      (sum, s) => sum + s.gasCostUsd + (s.bridgeFeeUsd ?? 0) + (s.swapFeeUsd ?? 0),
      0,
    );
    expect(cost.totalCostUsd).toBeCloseTo(rows);
  });

  it('charges the fee a step carries', () => {
    const cost = demoPlanCost(
      planOf(bridgeStep(4.25), protocolStep('swap', {}, { toToken: 'WETH', feeUsd: 20 })),
    );
    expect(cost.totalBridgeFeeUsd).toBe(4.25);
    expect(cost.totalSwapFeeUsd).toBe(20);
    expect(cost.totalCostUsd).toBeCloseTo(4.25 + 20 + 1.3);
  });

  it('charges the quote the bridge step will offer first when it carries no fee', () => {
    const [offered] = demoBridgeRoutes('base', 'chainlink');
    expect(offered.bridgeId).toBe('chainlink');
    const cost = demoPlanCost(planOf({ ...bridgeStep(), pluginId: 'chainlink' }));
    expect(cost.totalBridgeFeeUsd).toBe(offered.feeUsd);
  });

  it('shows the yield the move earns and how soon it pays for itself', () => {
    const cost = demoPlanCost(planOf(protocolStep('withdraw'), protocolStep('supply')));
    expect(cost.currentApyDecimal).toBe(0.042);
    expect(cost.targetApyDecimal).toBe(0.068);
    expect(cost.dailyYieldGainUsd).toBeCloseTo((180_000 * 0.026) / 365);
    expect(cost.breakEvenDays).toBeCloseTo(2.6 / 12.82, 2);
  });

  it('prices a withdraw at the APY of the held position, not of the market it names', () => {
    const cost = demoPlanCost(
      planOf(
        protocolStep('withdraw', { label: 'Withdraw USDC from Aave V3 on Arbitrum One' }),
        protocolStep('supply'),
      ),
    );
    expect(cost.currentApyDecimal).toBe(0.042);
  });

  it('uses the APY of the vault named in the step, not another vault of the protocol', () => {
    const cost = demoPlanCost(
      planOf(protocolStep('supply', { label: 'Deposit USDC into Morpho — USDC Core' })),
    );
    expect(cost.targetApyDecimal).toBe(0.062);
  });

  it('uses the APY of the market the builder deposits into for every sample destination', () => {
    for (const destination of DEPOSIT_DESTINATIONS) {
      const { protocol, chain, token: asset, apy } = destination;
      const step = protocolStep('supply', {
        label: `Deposit ${asset} into ${depositTargetName(destination)}`,
        buildParams: { action: 'supply', protocol, chain, asset, amount: '1', userAddress: WALLET },
      });
      expect(demoPlanCost(planOf(step)).targetApyDecimal, destination.id).toBe(apy);
    }
  });

  it('counts the yield a Pendle token earned before it was swapped away', () => {
    const swap = protocolStep('swap', { chain: 'ethereum' }, { toToken: 'USDC' });
    const fromPt = { ...swap, buildParams: { ...swap.buildParams, asset: 'PT-stETH' } };
    const cost = demoPlanCost(planOf(fromPt, protocolStep('supply')));
    expect(cost.currentApyDecimal).toBe(0.083);
    expect(cost.netUpliftDecimal).toBeLessThan(0);
    expect(cost.dailyYieldGainUsd).toBeNull();
    expect(cost.breakEvenDays).toBeNull();
  });

  it('claims no yield change for a plan that repays debt', () => {
    const cost = demoPlanCost(
      planOf(protocolStep('repay'), protocolStep('withdraw'), protocolStep('supply')),
    );
    expect(cost.netUpliftDecimal).toBeNull();
  });

  it('claims no yield change for a plan that deposits nowhere', () => {
    const cost = demoPlanCost(planOf(protocolStep('withdraw')));
    expect(cost.netUpliftDecimal).toBeNull();
    expect(cost.breakEvenDays).toBeNull();
  });
});

describe('demoBridgeRoutes', () => {
  it('offers only the chosen route once the step has a fee', () => {
    expect(demoBridgeRoutes('base', 'across', 4.25)).toMatchObject([
      { bridgeId: 'across', feeUsd: 4.25 },
    ]);
  });

  it('offers alternatives while the route is open', () => {
    expect(demoBridgeRoutes('base', 'across').length).toBeGreaterThan(1);
  });
});
