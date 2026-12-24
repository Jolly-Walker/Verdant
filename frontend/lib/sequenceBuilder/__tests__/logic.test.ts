import { describe, expect, it } from 'vitest';
import { demoPlanCost } from '@/lib/demo/cost';
import { DEPOSIT_DESTINATIONS } from '@/lib/sequenceBuilder/destinations.mock';
import type { ChainId } from '@/types/shared';
import {
  builderStepsToSequencePlan,
  computeTokenDelta,
  estimateGasUsd,
  getEligibleActions,
  movePayback,
} from '../logic';
import type { BuilderStep, DepositDestination, TokenState } from '../types';
import { mockPositions } from './fixtures';

describe('Sequence Builder Logic', () => {
  describe('getEligibleActions', () => {
    it('should return only withdraw for supply positions', () => {
      const state: TokenState = {
        token: 'USDC',
        chain: 'arbitrum',
        amount: 1000,
        amountUsd: 1000,
        sourcePositionId: 'aave-supply-usdc-arb',
        positionType: 'supply',
      };
      const actions = getEligibleActions(state, mockPositions);
      expect(actions).toEqual(['withdraw']);
    });

    it('should exclude repay/repayAndWithdraw when no matching borrow exists', () => {
      // WETH on Arbitrum has no borrow position in mockPositions
      const state: TokenState = {
        token: 'WETH',
        chain: 'arbitrum',
        amount: 1,
        amountUsd: 2500,
        positionType: 'wallet',
      };
      const actions = getEligibleActions(state, mockPositions);
      expect(actions).not.toContain('repay');
      expect(actions).not.toContain('repayAndWithdraw');
      expect(actions).toContain('bridge');
      expect(actions).toContain('swap');
      expect(actions).toContain('deposit');
    });

    it('should include repay/repayAndWithdraw when matching borrow exists', () => {
      const state: TokenState = {
        token: 'USDC',
        chain: 'arbitrum',
        amount: 500,
        amountUsd: 500,
        positionType: 'wallet',
      };
      const actions = getEligibleActions(state, mockPositions);
      expect(actions).toContain('repay');
      expect(actions).toContain('repayAndWithdraw');
      expect(actions).toContain('bridge');
      expect(actions).toContain('swap');
      expect(actions).toContain('deposit');
    });
  });

  describe('computeTokenDelta', () => {
    it('should compute inputs, outputs and fees correctly', () => {
      const steps: BuilderStep[] = [
        {
          kind: 'source',
          tokenOut: { token: 'USDC', chain: 'arbitrum', amount: 1000, amountUsd: 1000 },
        },
        {
          kind: 'bridge',
          tokenIn: { token: 'USDC', chain: 'arbitrum', amount: 1000, amountUsd: 1000 },
          toChain: 'base',
          bridgeId: 'across',
          feeUsd: 1.2,
          tokenOut: { token: 'USDC', chain: 'base', amount: 998.8, amountUsd: 998.8 },
        },
        {
          kind: 'swap',
          tokenIn: { token: 'USDC', chain: 'base', amount: 998.8, amountUsd: 998.8 },
          toToken: 'WETH',
          feeUsd: 0.4,
          tokenOut: { token: 'WETH', chain: 'base', amount: 0.4, amountUsd: 998.4 },
        },
        {
          kind: 'deposit',
          tokenIn: { token: 'WETH', chain: 'base', amount: 0.4, amountUsd: 998.4 },
          destination: {
            id: 'euler-weth-base',
            protocol: 'euler',
            chain: 'base',
            token: 'WETH',
            apy: 0.024,
            displayName: 'Euler V2 — WETH',
            outputTokenSymbol: 'eWETH',
            apyType: 'variable',
          } as DepositDestination,
        },
      ];

      const delta = computeTokenDelta(steps);
      expect(delta.input).toEqual({ token: 'USDC', amount: 1000, chain: 'arbitrum' });
      expect(delta.output).toEqual({
        token: 'eWETH',
        amount: 0.4,
        chain: 'base',
        label: 'Euler V2 — WETH',
      });
      expect(delta.totalFeeUsd).toBe(1.6);
      expect(delta.feeBreakdown).toEqual([
        { label: 'Sample bridge fee', feeUsd: 1.2 },
        { label: 'Swap fee', feeUsd: 0.4 },
      ]);
    });
  });

  describe('estimateGasUsd', () => {
    const usdc = (chain: ChainId): TokenState => ({
      token: 'USDC',
      chain,
      amount: 500,
      amountUsd: 500,
    });
    const source: BuilderStep = { kind: 'source', tokenOut: usdc('arbitrum') };
    const repayAndWithdraw: BuilderStep = {
      kind: 'repayAndWithdraw',
      tokenIn: usdc('arbitrum'),
      targetPositionId: 'aave-borrow-usdc-arb',
      tokenOut: usdc('arbitrum'),
    };
    const bridge: BuilderStep = {
      kind: 'bridge',
      tokenIn: usdc('arbitrum'),
      toChain: 'base',
      bridgeId: 'across',
      feeUsd: 0.9,
      tokenOut: usdc('base'),
    };

    it.each<[string, BuilderStep[], number]>([
      ['charges both transactions of a repay and withdraw', [source, repayAndWithdraw], 2.6],
      ['charges no gas for a bridge', [source, bridge], 0],
    ])('%s', (_, steps, expected) => {
      expect(estimateGasUsd(steps)).toBeCloseTo(expected);
    });

    it('quotes the same total in the builder as on the demo receipt', () => {
      const steps = [source, repayAndWithdraw, bridge];
      const receipt = demoPlanCost(builderStepsToSequencePlan(steps, '0xwallet', mockPositions));
      expect(computeTokenDelta(steps).totalFeeUsd + estimateGasUsd(steps)).toBeCloseTo(
        receipt.totalCostUsd,
      );
    });
  });

  describe('builderStepsToSequencePlan', () => {
    it('carries the Morpho vaults to withdraw from and deposit into', () => {
      const held = {
        ...mockPositions[0],
        protocol: 'morpho',
        metadata: { vaultAddress: '0xfrom' },
      };
      const usdc: TokenState = {
        token: 'USDC',
        chain: 'arbitrum',
        amount: 10,
        amountUsd: 10,
        sourcePositionId: held.id,
      };
      const plan = builderStepsToSequencePlan(
        [
          { kind: 'source', tokenOut: usdc },
          { kind: 'withdraw', tokenIn: usdc, sourcePositionId: held.id, tokenOut: usdc },
          {
            kind: 'deposit',
            tokenIn: usdc,
            destination: { ...DEPOSIT_DESTINATIONS[3], vaultAddress: '0xto' },
          },
        ],
        '0xwallet',
        [held],
      );
      const vaults = plan.steps.map(
        (s) => 'extraParams' in s.buildParams && s.buildParams.extraParams?.vaultAddress,
      );
      expect(vaults).toEqual(['0xfrom', '0xto']);
    });

    it('names the vault a withdrawal leaves', () => {
      const held = {
        ...mockPositions[0],
        protocol: 'erc4626',
        metadata: { vaultAddress: '0xfrom', vaultName: 'Fluid USDC' },
      };
      const usdc: TokenState = { token: 'USDC', chain: 'arbitrum', amount: 10, amountUsd: 10 };
      const [withdraw] = builderStepsToSequencePlan(
        [
          { kind: 'source', tokenOut: usdc },
          { kind: 'withdraw', tokenIn: usdc, sourcePositionId: held.id, tokenOut: usdc },
        ],
        '0xwallet',
        [held],
      ).steps;
      expect(withdraw.pluginId).toBe('erc4626');
      expect(withdraw.label).toBe('Withdraw USDC from Fluid USDC on Arbitrum One');
    });

    it("never takes a vault holding for a loan's collateral", () => {
      const vaultHolding = { ...mockPositions[0], id: 'vault', protocol: 'erc4626' };
      const usdc: TokenState = { token: 'USDC', chain: 'arbitrum', amount: 10, amountUsd: 10 };
      for (const sourcePositionId of ['aave-supply-usdc-arb', undefined]) {
        const { steps } = builderStepsToSequencePlan(
          [
            { kind: 'source', tokenOut: usdc },
            {
              kind: 'repayAndWithdraw',
              tokenIn: usdc,
              targetPositionId: 'aave-borrow-usdc-arb',
              tokenOut: { ...usdc, sourcePositionId },
            },
          ],
          '0xwallet',
          [vaultHolding, ...mockPositions],
        );
        expect(steps[1].pluginId).toBe('aave');
      }
    });

    it('should map builder steps to a full sequence plan with dependencies', () => {
      const steps: BuilderStep[] = [
        {
          kind: 'source',
          tokenOut: { token: 'USDC', chain: 'arbitrum', amount: 1000, amountUsd: 1000 },
        },
        {
          kind: 'bridge',
          tokenIn: { token: 'USDC', chain: 'arbitrum', amount: 1000, amountUsd: 1000 },
          toChain: 'base',
          bridgeId: 'across',
          feeUsd: 1.2,
          tokenOut: { token: 'USDC', chain: 'base', amount: 998.8, amountUsd: 998.8 },
        },
        {
          kind: 'swap',
          tokenIn: { token: 'USDC', chain: 'base', amount: 998.8, amountUsd: 998.8 },
          toToken: 'WETH',
          feeUsd: 0.4,
          tokenOut: { token: 'WETH', chain: 'base', amount: 0.4, amountUsd: 998.4 },
        },
        {
          kind: 'deposit',
          tokenIn: { token: 'WETH', chain: 'base', amount: 0.4, amountUsd: 998.4 },
          destination: {
            id: 'euler-weth-base',
            protocol: 'euler',
            chain: 'base',
            token: 'WETH',
            apy: 0.024,
            displayName: 'Euler V2 — WETH',
            outputTokenSymbol: 'eWETH',
            apyType: 'variable',
          } as DepositDestination,
        },
      ];

      const plan = builderStepsToSequencePlan(steps, '0xwallet', mockPositions);
      expect(plan.walletAddress).toBe('0xwallet');
      expect(plan.templateId).toBe('custom');
      expect(plan.positionSizeUsd).toBe(1000);
      expect(plan.description).toBe('Bridge, swap, and deposit USDC');
      expect(plan.steps).toHaveLength(3);

      expect(plan.steps[0]).toEqual({
        id: 'bridge-1',
        label: 'Bridge USDC from Arbitrum One to Base',
        chain: 'arbitrum',
        pluginId: 'across',
        dependsOn: [],
        status: 'pending',
        buildParams: {
          fromChain: 'arbitrum',
          toChain: 'base',
          token: 'USDC',
          amount: '1000000000',
          recipientAddress: '0xwallet',
          slippagePercent: 0.5,
        },
      });

      expect(plan.steps[1]).toEqual({
        id: 'swap-2',
        label: 'Swap USDC for WETH on Base via 1inch',
        chain: 'base',
        pluginId: '1inch',
        dependsOn: ['bridge-1'],
        status: 'pending',
        buildParams: {
          action: 'swap',
          protocol: '1inch',
          chain: 'base',
          asset: 'USDC',
          amount: '998800000',
          userAddress: '0xwallet',
          extraParams: {
            toToken: 'WETH',
            feeUsd: 0.4,
            isWei: true,
          },
        },
      });

      expect(plan.steps[2]).toEqual({
        id: 'deposit-3',
        label: 'Deposit WETH into Euler V2',
        chain: 'base',
        pluginId: 'euler',
        dependsOn: ['swap-2'],
        status: 'pending',
        buildParams: {
          action: 'supply',
          protocol: 'euler',
          chain: 'base',
          asset: 'WETH',
          amount: '400000000000000000',
          userAddress: '0xwallet',
          extraParams: { isWei: true },
        },
      });
    });

    it('should map repayAndWithdraw step to repay followed by withdraw steps with correct dependencies', () => {
      const steps: BuilderStep[] = [
        {
          kind: 'source',
          tokenOut: { token: 'USDC', chain: 'arbitrum', amount: 500, amountUsd: 500 },
        },
        {
          kind: 'repayAndWithdraw',
          tokenIn: { token: 'USDC', chain: 'arbitrum', amount: 500, amountUsd: 500 },
          targetPositionId: 'aave-borrow-usdc-arb',
          tokenOut: { token: 'USDC', chain: 'arbitrum', amount: 500, amountUsd: 500 },
        },
        {
          kind: 'deposit',
          tokenIn: { token: 'USDC', chain: 'arbitrum', amount: 500, amountUsd: 500 },
          destination: {
            id: 'aave-usdc-arb',
            protocol: 'aave',
            chain: 'arbitrum',
            token: 'USDC',
            apy: 0.044,
            displayName: 'Aave V3 — USDC',
            outputTokenSymbol: 'aUSDC',
            apyType: 'variable',
          } as DepositDestination,
        },
      ];

      const plan = builderStepsToSequencePlan(steps, '0xwallet', mockPositions);
      expect(plan.steps).toHaveLength(3);

      expect(plan.steps[0]).toEqual({
        id: 'repay-1',
        label: 'Repay USDC debt to Aave V3 on Arbitrum One',
        chain: 'arbitrum',
        pluginId: 'aave',
        dependsOn: [],
        status: 'pending',
        buildParams: {
          action: 'repay',
          protocol: 'aave',
          chain: 'arbitrum',
          asset: 'USDC',
          amount: '500000000',
          userAddress: '0xwallet',
          extraParams: { isWei: true },
        },
      });

      // The withdraw is sized to the builder-computed tokenOut (500), NOT the full
      // 1000 collateral position — over-withdrawing would breach the HF guard.
      expect(plan.steps[1]).toEqual({
        id: 'withdraw-1',
        label: 'Withdraw USDC from Aave V3 on Arbitrum One',
        chain: 'arbitrum',
        pluginId: 'aave',
        dependsOn: ['repay-1'],
        status: 'pending',
        buildParams: {
          action: 'withdraw',
          protocol: 'aave',
          chain: 'arbitrum',
          asset: 'USDC',
          amount: '500000000',
          userAddress: '0xwallet',
          extraParams: { isWei: true },
        },
      });

      expect(plan.steps[2]).toEqual({
        id: 'deposit-2',
        label: 'Deposit USDC into Aave V3',
        chain: 'arbitrum',
        pluginId: 'aave',
        dependsOn: ['withdraw-1'],
        status: 'pending',
        buildParams: {
          action: 'supply',
          protocol: 'aave',
          chain: 'arbitrum',
          asset: 'USDC',
          amount: '500000000',
          userAddress: '0xwallet',
          extraParams: { isWei: true },
        },
      });
    });

    it('sizes repayAndWithdraw withdraw from tokenOut, never a hardcoded WETH/max, when no collateral matches', () => {
      const steps: BuilderStep[] = [
        {
          kind: 'source',
          tokenOut: { token: 'USDC', chain: 'arbitrum', amount: 500, amountUsd: 500 },
        },
        {
          kind: 'repayAndWithdraw',
          tokenIn: { token: 'USDC', chain: 'arbitrum', amount: 500, amountUsd: 500 },
          targetPositionId: 'aave-borrow-usdc-arb',
          // Collateral the user actually holds, but no matching supply position is
          // passed in below — the withdraw must still use these values, not WETH/max.
          tokenOut: { token: 'WBTC', chain: 'arbitrum', amount: 0.01, amountUsd: 600 },
        },
        {
          kind: 'deposit',
          tokenIn: { token: 'WBTC', chain: 'arbitrum', amount: 0.01, amountUsd: 600 },
          destination: {
            id: 'aave-wbtc-arb',
            protocol: 'aave',
            chain: 'arbitrum',
            token: 'WBTC',
            apy: 0.01,
            displayName: 'Aave V3 — WBTC',
            outputTokenSymbol: 'aWBTC',
            apyType: 'variable',
          } as DepositDestination,
        },
      ];

      // Only the borrow position exists — no WBTC supply position to match.
      const positionsWithoutCollateral = mockPositions.filter((p) => p.positionType === 'borrow');
      const plan = builderStepsToSequencePlan(steps, '0xwallet', positionsWithoutCollateral);

      const withdraw = plan.steps.find((s) => s.id === 'withdraw-1');
      expect(withdraw).toBeDefined();
      const params = withdraw!.buildParams as { asset: string; amount: string; protocol: string };
      expect(params.asset).toBe('WBTC'); // from tokenOut, not 'WETH'
      expect(params.amount).toBe('1000000'); // from tokenOut, not 'max'
      expect(params.protocol).toBe('aave'); // falls back to the repay protocol
    });
  });

  describe('movePayback', () => {
    const token: TokenState = {
      token: 'USDC',
      chain: 'arbitrum',
      amount: 1000,
      amountUsd: 1000,
      sourcePositionId: 'aave-supply-usdc-arb',
      positionType: 'supply',
    };
    const gauntlet = DEPOSIT_DESTINATIONS.find((d) => d.apy === 0.068 && d.chain === 'base');
    if (!gauntlet) throw new Error('sample market missing');
    const market = (apy: number) => ({ apy }) as DepositDestination;
    const move = (tokenOut: TokenState, apy: number): BuilderStep[] => [
      { kind: 'source', tokenOut },
      { kind: 'deposit', tokenIn: tokenOut, destination: market(apy) },
    ];

    it('weighs the cost shown in the summary against the higher rate', () => {
      const steps = move(token, 0.0765);
      const earned = movePayback(steps, mockPositions);
      expect(earned?.dailyGainUsd).toBeCloseTo(0.1);
      expect(earned?.costUsd).toBeCloseTo(estimateGasUsd(steps));
    });

    it('includes the bridge fee, and agrees with the plan page', () => {
      const onBase: TokenState = { token: 'USDC', chain: 'base', amount: 999.1, amountUsd: 999.1 };
      const steps: BuilderStep[] = [
        { kind: 'source', tokenOut: token },
        {
          kind: 'withdraw',
          tokenIn: token,
          sourcePositionId: token.sourcePositionId ?? '',
          tokenOut: token,
        },
        {
          kind: 'bridge',
          tokenIn: token,
          toChain: 'base',
          bridgeId: 'across',
          feeUsd: 0.9,
          tokenOut: onBase,
        },
        { kind: 'deposit', tokenIn: onBase, destination: gauntlet },
      ];
      // The rate the demo holds this position at, which the plan page looks up.
      const positions = mockPositions.map((p) => ({ ...p, currentApy: 0.042 }));
      const earned = movePayback(steps, positions);
      const page = demoPlanCost(builderStepsToSequencePlan(steps, '0x1', positions));
      expect(earned?.costUsd).toBeCloseTo(3.5);
      expect(page.totalCostUsd).toBeCloseTo(3.5);
      expect(page.dailyYieldGainUsd).toBeCloseTo(earned?.dailyGainUsd ?? 0);
    });

    it('claims nothing for a move into another asset, whose price moves too', () => {
      const steps = move(token, 0.06);
      steps.splice(1, 0, {
        kind: 'swap',
        tokenIn: token,
        toToken: 'WETH',
        feeUsd: 1,
        tokenOut: token,
      });
      expect(movePayback(steps, mockPositions)).toBeNull();
    });

    it('counts an idle wallet balance as earning nothing', () => {
      const idle = { ...token, sourcePositionId: undefined, positionType: 'wallet' as const };
      expect(movePayback(move(idle, 0.0365), mockPositions)?.dailyGainUsd).toBeCloseTo(0.1);
    });

    it('gives the cost but no gain when the current rate is unknown', () => {
      const unrated = mockPositions.map((p) => ({ ...p, currentApy: null }));
      const steps = move(token, 0.06);
      expect(movePayback(steps, unrated)).toEqual({
        dailyGainUsd: null,
        costUsd: estimateGasUsd(steps),
      });
    });

    it('counts a real zero rate as earning nothing', () => {
      const idle = mockPositions.map((p) => ({ ...p, currentApy: 0 }));
      expect(movePayback(move(token, 0.0365), idle)?.dailyGainUsd).toBeCloseTo(0.1);
    });

    it('claims nothing without the position or the target rate', () => {
      expect(movePayback(move(token, 0.06), [])).toBeNull();
      expect(movePayback(move(token, 0), mockPositions)).toBeNull();
    });

    it('claims nothing for a move that repays debt', () => {
      const steps = move(token, 0.06);
      steps.splice(1, 0, {
        kind: 'repayAndWithdraw',
        tokenIn: token,
        targetPositionId: 'aave-borrow-usdc-arb',
        tokenOut: token,
      });
      expect(movePayback(steps, mockPositions)).toBeNull();
    });
  });
});
