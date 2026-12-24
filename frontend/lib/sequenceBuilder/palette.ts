import type { Position } from '@/types/position';
import { getEligibleActions } from './logic';
import type { ActionType, TokenState } from './types';

export const PALETTE_METADATA: Record<
  ActionType,
  { label: string; description: string; missing: string }
> = {
  deposit: {
    label: 'Deposit',
    description: 'Earn yield in a protocol',
    missing: 'Choose where to deposit',
  },
  bridge: {
    label: 'Bridge',
    description: 'Move to another chain',
    missing: 'Choose a bridge route',
  },
  swap: {
    label: 'Swap',
    description: 'Exchange for another token',
    missing: 'Confirm the swap',
  },
  repay: {
    label: 'Repay',
    description: 'Pay down existing debt',
    missing: 'Choose a debt to repay',
  },
  withdraw: {
    label: 'Withdraw',
    description: 'Take it out of the protocol',
    missing: 'Confirm the withdrawal',
  },
  repayAndWithdraw: {
    label: 'Repay & Withdraw',
    description: 'Repay debt, free collateral',
    missing: 'Choose a debt to repay',
  },
};

export type PaletteFilter = 'all' | ActionType;
export type PaletteItem = { action: ActionType } & (typeof PALETTE_METADATA)[ActionType];

/** The dataTransfer type of a palette row dragged onto the canvas. */
export const ACTION_DRAG_MIME = 'application/x-verdant-action';

export function isActionType(value: string): value is ActionType {
  return Object.hasOwn(PALETTE_METADATA, value);
}

export function getPaletteItems(tokenIn: TokenState, userPositions: Position[]): PaletteItem[] {
  return getEligibleActions(tokenIn, userPositions).map((action) => ({
    action,
    ...PALETTE_METADATA[action],
  }));
}

type PaletteView = {
  chips: Array<{ id: PaletteFilter; label: string }>;
  effectiveFilter: PaletteFilter;
  visible: PaletteItem[];
};

export function visiblePaletteFilters(items: PaletteItem[], filter: PaletteFilter): PaletteView {
  const offered = Object.keys(PALETTE_METADATA)
    .filter(isActionType)
    .filter((id) => items.some(({ action }) => action === id));
  const chips: PaletteView['chips'] = [
    { id: 'all', label: 'All' },
    ...offered.map((id) => ({ id, label: PALETTE_METADATA[id].label })),
  ];
  const matching = items.filter(({ action }) => action === filter);
  return matching.length > 0
    ? { chips, effectiveFilter: filter, visible: matching }
    : { chips, effectiveFilter: 'all', visible: items };
}
