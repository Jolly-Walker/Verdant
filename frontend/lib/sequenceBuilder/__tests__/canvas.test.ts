import { describe, expect, it } from 'vitest';
import type { Position } from '@/types/position';
import type { BridgeId, ChainId } from '@/types/shared';
import {
  activeStep,
  appendStepOfKind,
  canSubmit,
  commitStep,
  describePlace,
  FIT_PADDING,
  getPaletteItems,
  initialSteps,
  isActionType,
  isPaletteOpen,
  isStepConfigured,
  MIN_FIT_ZOOM,
  NODE_WIDTH,
  nodesToFrame,
  PALETTE_METADATA,
  type PaletteItem,
  removeStepAt,
  replaceStepAt,
  resetStepAt,
  roomBeforeSpot,
  stepOutputToken,
  stepsToGraph,
  visiblePaletteFilters,
  whatIsMissing,
} from '../canvas';
import type { ActionStep, ActionType, BuilderStep, DepositDestination, TokenState } from '../types';
import { mockPositions } from './fixtures';

// The full union the palette knows about, spelled out so a new kind fails here.
const ALL_ACTION_TYPES: ActionType[] = [
  'deposit',
  'repay',
  'withdraw',
  'repayAndWithdraw',
  'bridge',
  'swap',
];

describe('Sequence Builder Canvas', () => {
  const usdcArb: TokenState = {
    token: 'USDC',
    chain: 'arbitrum',
    amount: 1000,
    amountUsd: 1000,
    positionType: 'wallet',
  };

  const usdcBase: TokenState = { token: 'USDC', chain: 'base', amount: 998.8, amountUsd: 998.8 };

  const wethBase: TokenState = { token: 'WETH', chain: 'base', amount: 0.4, amountUsd: 995 };

  // A token that came out of a supply position — `appendStepOfKind` must carry
  // its `sourcePositionId` onto a withdraw placeholder.
  const supplyUsdcArb: TokenState = {
    ...usdcArb,
    sourcePositionId: 'aave-supply-usdc-arb',
    positionType: 'supply',
  };

  const destination: DepositDestination = {
    id: 'pool-1',
    protocol: 'morpho',
    chain: 'base',
    token: 'USDC',
    apy: 0.068,
    apyMean30d: 0.065,
    apyBase: 0.05,
    apyReward: 0.018,
    displayName: 'Morpho — Gauntlet USDC',
    outputTokenSymbol: 'gauntletUSDC',
    apyType: 'variable',
    tvlUsd: 278_800_000,
    rewardTokens: [],
    lockPeriodDays: null,
    lockDescription: null,
  };

  const emptySource: BuilderStep = {
    kind: 'source',
    tokenOut: { token: '', chain: 'ethereum', amount: 0, amountUsd: 0 },
  };
  const source: BuilderStep = { kind: 'source', tokenOut: usdcArb };
  const actionSelect: BuilderStep = { kind: 'action-select', tokenIn: usdcArb };
  const bridge: ActionStep = {
    kind: 'bridge',
    tokenIn: usdcArb,
    toChain: 'base',
    bridgeId: 'across',
    feeUsd: 1.2,
    tokenOut: usdcBase,
  };
  const swap: ActionStep = {
    kind: 'swap',
    tokenIn: usdcBase,
    toToken: 'WETH',
    feeUsd: 0.5,
    tokenOut: wethBase,
  };
  const deposit: ActionStep = { kind: 'deposit', tokenIn: usdcBase, destination };
  const repay: ActionStep = {
    kind: 'repay',
    tokenIn: usdcArb,
    targetPositionId: 'aave-borrow-usdc-arb',
  };
  const withdraw: ActionStep = {
    kind: 'withdraw',
    tokenIn: supplyUsdcArb,
    sourcePositionId: 'aave-supply-usdc-arb',
    tokenOut: usdcArb,
  };
  const repayAndWithdraw: ActionStep = {
    kind: 'repayAndWithdraw',
    tokenIn: usdcArb,
    targetPositionId: 'aave-borrow-usdc-arb',
    tokenOut: wethBase,
  };
  // Mid-edit placeholders, exactly as appendStepOfKind creates them — used by
  // the palette / fail-closed guards as "trailing step is not action-select".
  const depositPlaceholder: ActionStep = {
    kind: 'deposit',
    tokenIn: usdcBase,
    destination: {} as DepositDestination,
  };
  const withdrawPlaceholder: ActionStep = {
    kind: 'withdraw',
    tokenIn: usdcArb,
    sourcePositionId: 'aave-supply-usdc-arb',
    tokenOut: {} as TokenState,
  };

  describe('stepsToGraph', () => {
    it('builds N nodes and N-1 edges in array order', () => {
      const { nodes, edges } = stepsToGraph([source, bridge, deposit], 2);
      expect(nodes).toHaveLength(3);
      expect(edges).toHaveLength(2);
      expect(nodes.map((n) => n.id)).toEqual(['step-0', 'step-1', 'step-2']);
      for (let i = 0; i < edges.length; i++) {
        expect(edges[i].source).toBe(nodes[i].id);
        expect(edges[i].target).toBe(nodes[i + 1].id);
      }
    });

    it('skips action-select steps when materializing nodes', () => {
      const { nodes, edges } = stepsToGraph([source, actionSelect], 1);
      expect(nodes).toHaveLength(1);
      expect(nodes[0].step.kind).toBe('source');
      expect(edges).toHaveLength(0);
    });

    it('yields only the root node for the initial empty source', () => {
      const { nodes, edges } = stepsToGraph([emptySource], 0);
      expect(nodes).toHaveLength(1);
      expect(nodes[0].index).toBe(0);
      expect(edges).toHaveLength(0);
    });

    it('marks selected true on exactly the activeStepIndex node', () => {
      const { nodes } = stepsToGraph([source, bridge, deposit], 1);
      expect(nodes.map((n) => n.selected)).toEqual([false, true, false]);
      expect(nodes.filter((n) => n.selected)).toHaveLength(1);
    });

    it('labels an edge with the destination step incoming token', () => {
      const { edges } = stepsToGraph([source, bridge, swap], 1);
      expect(edges.map((e) => e.label)).toEqual(['1,000 USDC', '998.8 USDC']);
    });

    it('offers the next spot, with the amount waiting there, only while the palette is open', () => {
      const open = stepsToGraph([source, bridge, { kind: 'action-select', tokenIn: usdcBase }], 2);
      expect(open.next?.label).toBe('998.8 USDC');
      expect(open.next?.position).toEqual(
        stepsToGraph([source, bridge, deposit], 2).nodes[2].position,
      );
      expect(stepsToGraph([source, bridge, deposit], 2).next).toBeNull();
    });

    it('winds the trail one way, from side to side, without two places touching', () => {
      const steps = [source, withdraw, bridge, swap, deposit];
      for (const [run, along, aside] of [
        ['across', 'x', 'y'],
        ['down', 'y', 'x'],
      ] as const) {
        const at = stepsToGraph(steps, 0, run).nodes.map((n) => n.position);
        for (let i = 1; i < at.length; i++) {
          expect(at[i][along]).toBeGreaterThan(at[i - 1][along]);
          expect(at[i][aside]).not.toBe(at[i - 1][aside]);
        }
      }
      // Across, places two apart share a side, so they must clear each other.
      const [a, , c] = stepsToGraph(steps, 0, 'across').nodes;
      expect(c.position.x - a.position.x).toBeGreaterThan(NODE_WIDTH);
    });
  });

  describe('nodesToFrame', () => {
    const DESKTOP = 716;
    const PHONE = 480;
    const five = [source, withdraw, bridge, swap, deposit];
    const frame = (steps: BuilderStep[], active: number, room: number, run?: 'across' | 'down') =>
      nodesToFrame(stepsToGraph(steps, active, run).nodes, room, run).map((n) => n.index);

    it('shows the whole trail while it is legible', () => {
      expect(frame([source, withdraw, bridge, deposit], 3, DESKTOP)).toEqual([0, 1, 2, 3]);
      expect(frame(five, 4, 4000)).toEqual([0, 1, 2, 3, 4]);
    });

    it('always includes the active step, with its predecessors when there is room', () => {
      expect(frame(five, 4, DESKTOP)).toEqual([1, 2, 3, 4]);
      expect(frame(five, 0, DESKTOP)).toEqual([0, 1, 2, 3]);
      expect(frame(five, 4, PHONE, 'down')).toEqual([2, 3, 4]);
      expect(frame(five, 2, 100)).toEqual([2]);
    });

    it('gives up a place for the open spot', () => {
      const open = [source, withdraw, bridge, actionSelect];
      expect(frame(open, 3, roomBeforeSpot(DESKTOP, 'across'))).toEqual([0, 1, 2]);
      expect(frame([...open.slice(0, 3), swap, actionSelect], 4, roomBeforeSpot(DESKTOP, 'across')))
        // Four places and the spot do not fit, so the first drops out of view.
        .toEqual([1, 2, 3]);
    });

    it('never needs less than the minimum zoom', () => {
      for (const room of [552, DESKTOP, 1100, 1600]) {
        const shown = nodesToFrame(stepsToGraph(five, 4).nodes, room);
        const length = shown[shown.length - 1].position.x - shown[0].position.x + NODE_WIDTH;
        expect((room - 2 * FIT_PADDING.side) / length).toBeGreaterThanOrEqual(MIN_FIT_ZOOM);
      }
    });
  });

  describe('isActionType', () => {
    it('accepts every ActionType', () => {
      expect(ALL_ACTION_TYPES.every(isActionType)).toBe(true);
      // The list under test is the full union the palette knows about.
      expect(ALL_ACTION_TYPES.slice().sort()).toEqual(Object.keys(PALETTE_METADATA).sort());
    });

    it('rejects empty, unknown and prototype-inherited keys', () => {
      // `dataTransfer.getData` returns '' for a drop that carries no payload.
      for (const value of ['', 'nope', 'Deposit', 'deposit ', 'action-select', 'source']) {
        expect(isActionType(value)).toBe(false);
      }
      // Object.hasOwn, not `in`: inherited Object.prototype keys must not pass.
      for (const value of ['constructor', 'toString', 'hasOwnProperty', '__proto__']) {
        expect(isActionType(value)).toBe(false);
      }
      expect(isActionType(undefined as unknown as string)).toBe(false);
      expect(isActionType(null as unknown as string)).toBe(false);
    });
  });

  describe('palette', () => {
    it('isPaletteOpen is true only when the trailing step is action-select', () => {
      expect(isPaletteOpen([source, actionSelect])).toBe(true);
      expect(isPaletteOpen([source, bridge, deposit])).toBe(false);
      expect(isPaletteOpen([source, withdrawPlaceholder])).toBe(false);
      expect(isPaletteOpen([])).toBe(false);
    });

    it('activeStep resolves the index, falling back to the tail when stale', () => {
      expect(activeStep([source, bridge, actionSelect], 1)).toBe(bridge);
      expect(activeStep([source, bridge, actionSelect], 7)).toBe(actionSelect);
    });

    it('getPaletteItems filters through getEligibleActions and carries the metadata', () => {
      const items = getPaletteItems(supplyUsdcArb, mockPositions);
      expect(items.map((i) => i.action)).toEqual(['withdraw']);
      expect(items[0]).toEqual({ action: 'withdraw', ...PALETTE_METADATA.withdraw });
    });

    it('visiblePaletteFilters keeps everything for "all" and narrows to one kind otherwise', () => {
      const items = getPaletteItems(usdcArb, mockPositions);
      expect(items.length).toBeGreaterThan(1);
      const all = visiblePaletteFilters(items, 'all');
      expect(all.effectiveFilter).toBe('all');
      expect(all.visible).toEqual(items);

      const bridgeOnly = visiblePaletteFilters(items, 'bridge');
      expect(bridgeOnly.effectiveFilter).toBe('bridge');
      expect(bridgeOnly.visible).toHaveLength(1);
      expect(bridgeOnly.visible[0].action).toBe('bridge');
    });

    it('visiblePaletteFilters offers a chip only for an addable kind, "All" always first', () => {
      const items = getPaletteItems(usdcArb, mockPositions);
      const { chips } = visiblePaletteFilters(items, 'all');
      expect(chips[0].id).toBe('all');
      const addable = new Set(items.map((i) => i.action));
      for (const chip of chips.slice(1)) {
        expect(addable.has(chip.id as ActionType)).toBe(true);
        expect(chip.label).toBe(PALETTE_METADATA[chip.id as ActionType].label);
      }
      expect(chips).toHaveLength(addable.size + 1);
    });

    it('visiblePaletteFilters offers every action as a chip, in the fixed chip order', () => {
      // Items go in union order, which differs from the chip order, so a pass
      // proves the chips follow CHIP_ORDER rather than the items' order.
      const items: PaletteItem[] = ALL_ACTION_TYPES.map((action) => ({
        action,
        ...PALETTE_METADATA[action],
      }));
      const ids = visiblePaletteFilters(items, 'all').chips.map((c) => c.id);
      // Exhaustive: an action added to the metadata but not to CHIP_ORDER fails here.
      expect(ids).toHaveLength(ALL_ACTION_TYPES.length + 1);
      expect(ids.slice(1).sort()).toEqual(Object.keys(PALETTE_METADATA).sort());
      expect(ids).toEqual([
        'all',
        'deposit',
        'bridge',
        'swap',
        'repay',
        'withdraw',
        'repayAndWithdraw',
      ]);
    });

    it('visiblePaletteFilters falls back to "all" when the active chip is no longer addable', () => {
      // A supply-sourced token only offers `withdraw`, so a stale `bridge`
      // chip must not strand the user on an empty list.
      const items = getPaletteItems(supplyUsdcArb, mockPositions);
      const view = visiblePaletteFilters(items, 'bridge');
      expect(view.effectiveFilter).toBe('all');
      expect(view.visible).toEqual(items);
      expect(view.chips.map((c) => c.id)).toEqual(['all', 'withdraw']);
    });
  });

  describe('step predicates', () => {
    it('stepOutputToken yields the configured output of source and transit steps only', () => {
      expect(stepOutputToken(source)).toBe(usdcArb);
      expect(stepOutputToken(bridge)).toBe(usdcBase);
      expect(stepOutputToken(swap)).toBe(wethBase);
      expect(stepOutputToken(withdraw)).toBe(usdcArb);
      expect(stepOutputToken(repayAndWithdraw)).toBe(wethBase);
      // Terminal kinds have no output; placeholders and the empty root have none yet.
      expect(stepOutputToken(deposit)).toBeNull();
      expect(stepOutputToken(repay)).toBeNull();
      expect(stepOutputToken(actionSelect)).toBeNull();
      expect(stepOutputToken(emptySource)).toBeNull();
      expect(stepOutputToken(withdrawPlaceholder)).toBeNull();
    });

    it('isStepConfigured is true for a filled step and false for every fresh placeholder', () => {
      for (const step of [deposit, repay, withdraw, repayAndWithdraw, bridge, swap]) {
        expect(isStepConfigured(step)).toBe(true);
      }
      for (const kind of ALL_ACTION_TYPES) {
        const placeholder = appendStepOfKind([source, actionSelect], kind)[1] as ActionStep;
        expect(isStepConfigured(placeholder)).toBe(false);
      }
    });

    it('isStepConfigured is false when only one of a two-part step is filled', () => {
      // Each case blanks one field of a configured fixture, so a dropped check flips it to true.
      expect(isStepConfigured({ ...repayAndWithdraw, targetPositionId: '' })).toBe(false);
      expect(isStepConfigured({ ...bridge, toChain: '' as ChainId })).toBe(false);
      // A bridge with a chain picked but no quote yet.
      expect(isStepConfigured({ ...bridge, tokenOut: {} as TokenState })).toBe(false);
      expect(isStepConfigured({ ...swap, tokenOut: {} as TokenState })).toBe(false);
      expect(isStepConfigured({ ...swap, toToken: '' })).toBe(false);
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
      expect(canSubmit([usdcBaseSource, depositPlaceholder])).toBe(false);
      expect(canSubmit([source, { ...repay, targetPositionId: '' }])).toBe(false);
    });

    it('rejects an unconfigured step in the middle', () => {
      expect(canSubmit([source, withdrawPlaceholder, deposit])).toBe(false);
    });

    it('rejects a sequence whose step was edited but not confirmed', () => {
      const edited = resetStepAt([source, bridge, deposit], 1);
      expect(edited).toHaveLength(2);
      expect(edited[1]).toMatchObject({ kind: 'bridge', tokenIn: bridge.tokenIn });
      expect(isStepConfigured(edited[1] as ActionStep)).toBe(false);
      expect(canSubmit(edited)).toBe(false);
    });

    it('rejects a source with no token or no amount', () => {
      expect(canSubmit([emptySource, deposit])).toBe(false);
      expect(canSubmit([{ kind: 'source', tokenOut: { ...usdcBase, amount: 0 } }, deposit])).toBe(
        false,
      );
    });

    it('rejects a step whose fee consumed the whole amount', () => {
      const drained: ActionStep = { ...bridge, tokenOut: { ...usdcBase, amount: 0 } };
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
        [source, depositPlaceholder],
        [source, withdrawPlaceholder, deposit],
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
      expect(whatIsMissing(resetStepAt([source, bridge, deposit], 1))).toBe(
        'Choose a bridge route',
      );
      expect(whatIsMissing([source, depositPlaceholder])).toBe('Choose where to deposit');
      const drained: ActionStep = { ...bridge, tokenOut: { ...usdcBase, amount: 0 } };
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

  describe('replaceStepAt / commitStep', () => {
    it('replaceStepAt swaps the step in and drops its successors', () => {
      const steps: BuilderStep[] = [source, bridge, swap, actionSelect];
      expect(replaceStepAt(steps, 1, withdraw)).toEqual([source, withdraw]);
      expect(steps).toHaveLength(4);
    });

    it('commitStep reopens the palette on the committed output token', () => {
      expect(commitStep([source, bridge, deposit], 1, swap)).toEqual([
        source,
        swap,
        { kind: 'action-select', tokenIn: wethBase },
      ]);
      // Seeding the root from nothing yields the canonical two-step start.
      expect(commitStep([], 0, source)).toEqual([source, actionSelect]);
    });

    it('commitStep leaves a step with no output as the new tail', () => {
      expect(commitStep([source, bridge, actionSelect], 1, deposit)).toEqual([source, deposit]);
      expect(commitStep([source, actionSelect], 0, emptySource)).toEqual([emptySource]);
    });
  });

  describe('appendStepOfKind', () => {
    // The exact placeholder each kind must produce from a supply-sourced
    // tokenIn. Every field the per-kind config card and describePlace
    // read is pinned here, so collapsing the switch to
    // `{ kind, tokenIn }` fails.
    const expectedPlaceholders: Array<[ActionType, BuilderStep]> = [
      [
        'deposit',
        { kind: 'deposit', tokenIn: supplyUsdcArb, destination: {} as DepositDestination },
      ],
      ['repay', { kind: 'repay', tokenIn: supplyUsdcArb, targetPositionId: '' }],
      [
        'withdraw',
        {
          kind: 'withdraw',
          tokenIn: supplyUsdcArb,
          sourcePositionId: 'aave-supply-usdc-arb',
          tokenOut: {} as TokenState,
        },
      ],
      [
        'repayAndWithdraw',
        {
          kind: 'repayAndWithdraw',
          tokenIn: supplyUsdcArb,
          targetPositionId: '',
          tokenOut: {} as TokenState,
        },
      ],
      [
        'bridge',
        {
          kind: 'bridge',
          tokenIn: supplyUsdcArb,
          toChain: '' as ChainId,
          bridgeId: '' as BridgeId,
          feeUsd: 0,
          tokenOut: {} as TokenState,
        },
      ],
      [
        'swap',
        {
          kind: 'swap',
          tokenIn: supplyUsdcArb,
          toToken: '',
          feeUsd: 0,
          tokenOut: {} as TokenState,
        },
      ],
    ];

    it('covers every ActionType in the placeholder table', () => {
      expect(expectedPlaceholders.map(([kind]) => kind)).toEqual(ALL_ACTION_TYPES);
    });

    it.each(
      expectedPlaceholders,
    )('builds the exact %s placeholder in place of the trailing action-select', (kind, expected) => {
      const steps: BuilderStep[] = [
        { kind: 'source', tokenOut: supplyUsdcArb },
        { kind: 'action-select', tokenIn: supplyUsdcArb },
      ];
      const result = appendStepOfKind(steps, kind);
      expect(result).toHaveLength(2);
      expect(result[1]).toEqual(expected);
      // Preceding steps pass through by reference; the input is never mutated.
      expect(result[0]).toBe(steps[0]);
      expect(steps[1].kind).toBe('action-select');
    });

    it('falls back to an empty sourcePositionId when tokenIn is not position-sourced', () => {
      // usdcArb is a wallet balance — no sourcePositionId to carry over.
      const result = appendStepOfKind([source, actionSelect], 'withdraw');
      expect(result[1]).toEqual({
        kind: 'withdraw',
        tokenIn: usdcArb,
        sourcePositionId: '',
        tokenOut: {} as TokenState,
      });
    });

    it('is a fail-closed no-op when the trailing step is not action-select', () => {
      const steps: BuilderStep[] = [source, depositPlaceholder];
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
        // source-as-predecessor (idx === 1)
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
      // This shape cannot occur via the app's own state machine (a terminal step
      // never has anything after it) but must still degrade safely.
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
      // An unconfigured transit placeholder carries `{} as TokenState`.
      const unconfiguredBridge: BuilderStep = { ...bridge, tokenOut: {} as TokenState };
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
      expect(describePlace(source as Extract<BuilderStep, { kind: 'source' }>).lines[0]).toBe(
        '$1,000.00 in your wallet',
      );
    });

    it('tells an unusable amount from one not chosen yet', () => {
      const unusable = { kind: 'source', tokenOut: { ...usdcArb, amount: 0 } } as const;
      expect(describePlace(unusable).state).toBe('invalid');
      expect(
        describePlace({ kind: 'source', tokenOut: { ...unusable.tokenOut, token: '' } }),
      ).toEqual({ title: 'Source', lines: ['Choose what to move'], state: 'unset' });
      const drained: ActionStep = { ...bridge, tokenOut: { ...usdcBase, amount: 0 } };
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
      // Driven from the real placeholders so the two stay in sync.
      const placeholder = appendStepOfKind([source, actionSelect], kind)[1] as ActionStep;
      expect(describePlace(placeholder)).toEqual({
        title: PALETTE_METADATA[kind].label,
        lines: [PALETTE_METADATA[kind].missing],
        state: 'unset',
      });
    });
  });
});
