import { describe, expect, it } from 'vitest';
import {
  getPaletteItems,
  isActionType,
  PALETTE_METADATA,
  type PaletteItem,
  visiblePaletteFilters,
} from '../palette';
import type { ActionType } from '../types';
import { ALL_ACTION_TYPES, mockPositions, supplyUsdcArb, usdcArb } from './fixtures';

describe('isActionType', () => {
  it('accepts every ActionType', () => {
    expect(ALL_ACTION_TYPES.every(isActionType)).toBe(true);
    expect(ALL_ACTION_TYPES.slice().sort()).toEqual(Object.keys(PALETTE_METADATA).sort());
  });

  it('rejects empty, unknown and prototype-inherited keys', () => {
    for (const value of ['', 'nope', 'Deposit', 'deposit ', 'action-select', 'source']) {
      expect(isActionType(value)).toBe(false);
    }
    for (const value of ['constructor', 'toString', 'hasOwnProperty', '__proto__']) {
      expect(isActionType(value)).toBe(false);
    }
    expect(isActionType(undefined as unknown as string)).toBe(false);
    expect(isActionType(null as unknown as string)).toBe(false);
  });
});

describe('palette', () => {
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
    const items: PaletteItem[] = ALL_ACTION_TYPES.map((action) => ({
      action,
      ...PALETTE_METADATA[action],
    }));
    const ids = visiblePaletteFilters(items, 'all').chips.map((c) => c.id);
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
    const items = getPaletteItems(supplyUsdcArb, mockPositions);
    const view = visiblePaletteFilters(items, 'bridge');
    expect(view.effectiveFilter).toBe('all');
    expect(view.visible).toEqual(items);
    expect(view.chips.map((c) => c.id)).toEqual(['all', 'withdraw']);
  });
});
