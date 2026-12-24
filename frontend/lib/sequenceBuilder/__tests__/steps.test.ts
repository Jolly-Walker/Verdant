import { describe, expect, expectTypeOf, it } from 'vitest';
import type { Position } from '@/types/position';
import { PALETTE_METADATA } from '../palette';
import {
  appendStepOfKind,
  checkSteps,
  commitStep,
  describePlace,
  initialSteps,
  isPaletteOpen,
  type PlacedStep,
  removeStepAt,
  resetStepAt,
  stepOutputToken,
} from '../steps';
import type { ActionStep, ActionType, BuilderStep, TokenState, TransitStep } from '../types';
import {
  ALL_ACTION_TYPES,
  actionSelect,
  bridge,
  deposit,
  emptySource,
  mockPositions,
  repay,
  repayAndWithdraw,
  source,
  supplyUsdcArb,
  swap,
  unsetDeposit,
  unsetWithdraw,
  usdcArb,
  usdcBase,
  wethBase,
  withdraw,
} from './fixtures';

const canSubmit = (steps: BuilderStep[]) => checkSteps(steps).ready !== null;
const whatIsMissing = (steps: BuilderStep[]) => checkSteps(steps).missing;
const freshStep = (action: ActionType): PlacedStep => ({
  kind: 'unset',
  action,
  tokenIn: usdcArb,
});

describe('isPaletteOpen', () => {
  it('is true only when the trailing step is action-select', () => {
    expect(isPaletteOpen([source, actionSelect])).toBe(true);
    expect(isPaletteOpen([source, bridge, deposit])).toBe(false);
    expect(isPaletteOpen([source, unsetWithdraw])).toBe(false);
    expect(isPaletteOpen([])).toBe(false);
  });
});

describe('step predicates', () => {
  it('stepOutputToken yields the configured output of source and transit steps only', () => {
    expect(stepOutputToken(source)).toBe(usdcArb);
    expect(stepOutputToken(bridge)).toBe(usdcBase);
    expect(stepOutputToken(swap)).toBe(wethBase);
    expect(stepOutputToken(withdraw)).toBe(usdcArb);
    expect(stepOutputToken(repayAndWithdraw)).toBe(wethBase);
    expect(stepOutputToken(deposit)).toBeNull();
    expect(stepOutputToken(repay)).toBeNull();
    expect(stepOutputToken(actionSelect)).toBeNull();
    expect(stepOutputToken(emptySource)).toBeNull();
    expect(stepOutputToken(unsetWithdraw)).toBeNull();
  });

  it('a step is set once it is filled in, and unset when it is fresh', () => {
    for (const step of [deposit, repay, withdraw, repayAndWithdraw, bridge, swap]) {
      expect(describePlace(step).state).toBe('set');
    }
    for (const kind of ALL_ACTION_TYPES) {
      expect(describePlace(freshStep(kind)).state).toBe('unset');
    }
  });

  it('a half-filled step is not an action step', () => {
    const { tokenIn, tokenOut } = bridge;
    const bridgeId = 'across' as const;
    const feeUsd = 1.2;
    const targetPositionId = 'loan';
    expectTypeOf({ kind: 'deposit' as const, tokenIn }).not.toExtend<ActionStep>();
    expectTypeOf({ kind: 'repay' as const, tokenIn }).not.toExtend<ActionStep>();
    expectTypeOf({ kind: 'withdraw' as const, tokenIn }).not.toExtend<ActionStep>();
    expectTypeOf({ kind: 'bridge' as const, tokenIn, bridgeId, feeUsd }).not.toExtend<ActionStep>();
    expectTypeOf({ kind: 'bridge' as const, tokenIn, feeUsd, tokenOut }).not.toExtend<ActionStep>();
    expectTypeOf({ kind: 'swap' as const, tokenIn, feeUsd }).not.toExtend<ActionStep>();
    expectTypeOf({
      kind: 'repayAndWithdraw' as const,
      tokenIn,
      targetPositionId,
    }).not.toExtend<ActionStep>();
    expectTypeOf({
      kind: 'repayAndWithdraw' as const,
      tokenIn,
      tokenOut,
    }).not.toExtend<ActionStep>();
  });
});

describe('canSubmit', () => {
  const usdcBaseSource: BuilderStep = { kind: 'source', tokenOut: usdcBase };

  it('accepts a funded source followed by configured steps ending in deposit or repay', () => {
    expect(canSubmit([usdcBaseSource, deposit])).toBe(true);
    expect(canSubmit([source, repay])).toBe(true);
    expect(canSubmit([source, bridge, deposit])).toBe(true);
  });

  it('rejects a sequence that never reaches a deposit or repay', () => {
    expect(canSubmit([])).toBe(false);
    expect(canSubmit([source])).toBe(false);
    expect(canSubmit([source, bridge])).toBe(false);
    expect(canSubmit([source, bridge, { kind: 'action-select', tokenIn: usdcBase }])).toBe(false);
  });

  it('rejects a final step that is still being configured', () => {
    expect(canSubmit([usdcBaseSource, unsetDeposit])).toBe(false);
    expect(canSubmit([source, { kind: 'unset', action: 'repay', tokenIn: usdcArb }])).toBe(false);
  });

  it('rejects an unconfigured step in the middle', () => {
    expect(canSubmit([source, unsetWithdraw, deposit])).toBe(false);
  });

  it('rejects a sequence whose step was edited but not confirmed', () => {
    const edited = resetStepAt([source, bridge, deposit], 1);
    expect(edited).toHaveLength(2);
    expect(edited[1]).toEqual({ kind: 'unset', action: 'bridge', tokenIn: bridge.tokenIn });
    expect(canSubmit(edited)).toBe(false);
  });

  it('rejects a source with no token or no amount', () => {
    expect(canSubmit([emptySource, deposit])).toBe(false);
    expect(canSubmit([{ kind: 'source', tokenOut: { ...usdcBase, amount: 0 } }, deposit])).toBe(
      false,
    );
  });

  it('rejects a step whose fee consumed the whole amount', () => {
    const drained: TransitStep = { ...bridge, tokenOut: { ...usdcBase, amount: 0 } };
    expect(canSubmit([source, drained, deposit])).toBe(false);
  });
});

describe('whatIsMissing', () => {
  const reopened: BuilderStep = { kind: 'action-select', tokenIn: usdcArb };

  it('is null exactly when the sequence can be submitted', () => {
    for (const steps of [
      [source, repay],
      [source, bridge, deposit],
      [source],
      [emptySource],
      [source, bridge, reopened],
      [source, unsetDeposit],
      [source, unsetWithdraw, deposit],
    ]) {
      expect(whatIsMissing(steps) === null).toBe(canSubmit(steps));
    }
  });

  it('names the first thing still to do', () => {
    expect(whatIsMissing([emptySource])).toBe('Choose what to move');
    expect(whatIsMissing([{ kind: 'source', tokenOut: { ...usdcArb, amount: 0 } }])).toBe(
      'Enter an amount you hold',
    );
    expect(whatIsMissing([source, reopened])).toBe('End with a deposit or a repayment');
    expect(whatIsMissing(resetStepAt([source, bridge, deposit], 1))).toBe('Choose a bridge route');
    expect(whatIsMissing([source, unsetDeposit])).toBe('Choose where to deposit');
    const drained: TransitStep = { ...bridge, tokenOut: { ...usdcBase, amount: 0 } };
    expect(whatIsMissing([source, drained])).toBe('Nothing is left after the fee');
  });
});

describe('initialSteps', () => {
  const [supply, loan] = mockPositions;
  const walletUsdc: Position = {
    ...supply,
    id: 'wallet-usdc-arb',
    protocol: 'wallet',
    positionType: 'wallet',
    amount: 200,
    amountUsd: 200,
  };

  it('opens blank without a position', () => {
    expect(initialSteps(mockPositions)).toEqual([emptySource]);
  });

  it('opens on the palette with a held position as the source', () => {
    const steps = initialSteps(mockPositions, supply.id);
    expect(steps.map((s) => s.kind)).toEqual(['source', 'action-select']);
    expect(stepOutputToken(steps[0])).toMatchObject({
      token: 'USDC',
      amount: 1000,
      sourcePositionId: supply.id,
    });
  });

  it('repays a loan directly from a wallet balance on the same chain', () => {
    const steps = initialSteps([supply, loan, walletUsdc], loan.id);
    expect(stepOutputToken(steps[0])).toMatchObject({ amount: 200, positionType: 'wallet' });
    expect(steps[1]).toMatchObject({ kind: 'repay', targetPositionId: loan.id });
    expect(canSubmit(steps)).toBe(true);
  });

  it('funds a loan from a supply position, capped at the debt', () => {
    const steps = initialSteps(mockPositions, loan.id);
    expect(stepOutputToken(steps[0])).toMatchObject({
      amount: 500,
      amountUsd: 500,
      sourcePositionId: supply.id,
    });
    expect(steps[1].kind).toBe('action-select');
  });

  it('prefers a holding on the same chain as the loan over a larger one elsewhere', () => {
    const elsewhere: Position = { ...walletUsdc, id: 'w-base', chain: 'base', amountUsd: 9000 };
    const steps = initialSteps([elsewhere, supply, loan], loan.id);
    expect(stepOutputToken(steps[0])?.chain).toBe('arbitrum');
  });

  it('opens blank for a loan when no holding matches its asset', () => {
    const weth: Position = { ...supply, id: 'weth', asset: 'WETH' };
    expect(initialSteps([weth, loan], loan.id)).toEqual([emptySource]);
  });
});

describe('commitStep', () => {
  it('commitStep swaps the step in and drops its successors', () => {
    const steps: BuilderStep[] = [source, bridge, swap, actionSelect];
    expect(commitStep(steps, 1, repay)).toEqual([source, repay]);
    expect(steps).toHaveLength(4);
  });

  it('commitStep reopens the palette on the committed output token', () => {
    expect(commitStep([source, bridge, deposit], 1, swap)).toEqual([
      source,
      swap,
      { kind: 'action-select', tokenIn: wethBase },
    ]);
    expect(commitStep([], 0, source)).toEqual([source, actionSelect]);
  });

  it('commitStep leaves a step with no output as the new tail', () => {
    expect(commitStep([source, bridge, actionSelect], 1, deposit)).toEqual([source, deposit]);
    expect(commitStep([source, actionSelect], 0, emptySource)).toEqual([emptySource]);
  });
});

describe('appendStepOfKind', () => {
  it.each(ALL_ACTION_TYPES)('puts an unset %s in place of the trailing action-select', (action) => {
    const steps: BuilderStep[] = [
      { kind: 'source', tokenOut: supplyUsdcArb },
      { kind: 'action-select', tokenIn: supplyUsdcArb },
    ];
    const result = appendStepOfKind(steps, action);
    expect(result).toHaveLength(2);
    expect(result[1]).toEqual({ kind: 'unset', action, tokenIn: supplyUsdcArb });
    expect(result[0]).toBe(steps[0]);
    expect(steps[1].kind).toBe('action-select');
  });

  it('is a fail-closed no-op when the trailing step is not action-select', () => {
    const steps: BuilderStep[] = [source, unsetDeposit];
    expect(appendStepOfKind(steps, 'swap')).toBe(steps);
    expect(appendStepOfKind([], 'swap')).toEqual([]);
  });
});

describe('removeStepAt', () => {
  it('re-derives a trailing action-select from a completed transit/source predecessor', () => {
    const cases: Array<{ steps: BuilderStep[]; idx: number; expectedTokenIn: TokenState }> = [
      { steps: [source, bridge, deposit], idx: 2, expectedTokenIn: usdcBase },
      { steps: [source, swap, deposit], idx: 2, expectedTokenIn: wethBase },
      { steps: [source, withdraw, deposit], idx: 2, expectedTokenIn: usdcArb },
      { steps: [source, repayAndWithdraw, deposit], idx: 2, expectedTokenIn: wethBase },
      { steps: [source, bridge, deposit], idx: 1, expectedTokenIn: usdcArb },
    ];
    for (const { steps, idx, expectedTokenIn } of cases) {
      const result = removeStepAt(steps, idx);
      expect(result).toHaveLength(idx + 1);
      expect(result.slice(0, idx)).toEqual(steps.slice(0, idx));
      expect(result[idx]).toEqual({ kind: 'action-select', tokenIn: expectedTokenIn });
    }
  });

  it('returns the plain truncation when the predecessor is a terminal deposit/repay', () => {
    const afterDeposit: BuilderStep[] = [source, deposit, swap];
    expect(removeStepAt(afterDeposit, 2)).toEqual([source, deposit]);
    const afterRepay: BuilderStep[] = [source, repay, swap];
    expect(removeStepAt(afterRepay, 2)).toEqual([source, repay]);
  });

  it('is a no-op for the root (idx 0)', () => {
    const steps: BuilderStep[] = [source, bridge];
    expect(removeStepAt(steps, 0)).toBe(steps);
  });

  it('is a no-op for idx >= steps.length', () => {
    const steps: BuilderStep[] = [source, bridge];
    expect(removeStepAt(steps, 2)).toBe(steps);
    expect(removeStepAt(steps, 99)).toBe(steps);
  });

  it('is a no-op when idx points at a persisted action-select', () => {
    const steps: BuilderStep[] = [source, actionSelect];
    expect(removeStepAt(steps, 1)).toBe(steps);
  });

  it('truncates instead of re-deriving when the predecessor has no output token', () => {
    const unconfiguredBridge: BuilderStep = { kind: 'unset', action: 'bridge', tokenIn: usdcArb };
    const steps: BuilderStep[] = [source, unconfiguredBridge, deposit];
    expect(removeStepAt(steps, 2)).toEqual([source, unconfiguredBridge]);
  });
});

describe('describePlace', () => {
  it('says what a source holds and where', () => {
    expect(describePlace({ kind: 'source', tokenOut: supplyUsdcArb })).toEqual({
      title: '1,000 USDC',
      lines: ['$1,000.00 supplied', 'On Arbitrum One'],
      state: 'set',
    });
    expect(describePlace(source).lines[0]).toBe('$1,000.00 in your wallet');
  });

  it('tells an unusable amount from one not chosen yet', () => {
    const unusable = { kind: 'source', tokenOut: { ...usdcArb, amount: 0 } } as const;
    expect(describePlace(unusable).state).toBe('invalid');
    expect(describePlace(emptySource)).toEqual({
      title: 'Source',
      lines: ['Choose what to move'],
      state: 'unset',
    });
    const drained: TransitStep = { ...bridge, tokenOut: { ...usdcBase, amount: 0 } };
    expect(describePlace(drained).state).toBe('invalid');
  });

  it('names the market and its rate for a deposit', () => {
    expect(describePlace(deposit).lines).toEqual(['Morpho — Gauntlet USDC', 'Earns 6.80%']);
  });

  it('keeps a bridge fee labelled as a sample quote', () => {
    expect(describePlace(bridge)).toEqual({
      title: 'Bridge to Base',
      lines: ['Across, $1.20', 'Sample quote'],
      state: 'set',
    });
  });

  it('says what the other steps do', () => {
    expect(describePlace(repay).title).toBe('Repay USDC');
    expect(describePlace(withdraw).title).toBe('Withdraw USDC');
    expect(describePlace(repayAndWithdraw).lines).toEqual(['Frees 0.4 WETH']);
    expect(describePlace(swap)).toMatchObject({
      title: 'Swap to WETH',
      lines: ['$0.50 estimated fee'],
    });
  });

  it.each(ALL_ACTION_TYPES)('asks for what a fresh %s step still needs', (kind) => {
    expect(describePlace(freshStep(kind))).toEqual({
      title: PALETTE_METADATA[kind].label,
      lines: [PALETTE_METADATA[kind].missing],
      state: 'unset',
    });
  });
});
