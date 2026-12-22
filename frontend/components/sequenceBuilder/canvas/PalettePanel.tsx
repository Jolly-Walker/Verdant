'use client';

import { useState } from 'react';
import { FilterChip } from '@/components/ui/FilterChip';
import {
  getPaletteItems,
  type PaletteFilter,
  visiblePaletteFilters,
} from '@/lib/sequenceBuilder/canvas';
import type { ActionType, TokenState } from '@/lib/sequenceBuilder/types';
import type { Position } from '@/types/position';
import { PaletteRow } from './PaletteRow';

interface PalettePanelProps {
  /** The token the trailing action-select is acting on. */
  tokenIn: TokenState;
  userPositions: Position[];
  onAddAction: (kind: ActionType) => void;
}

/** A shorter list is quicker to read than to filter. */
const FILTER_FROM = 4;

/** The addable-action rows for the trailing action-select, with filter chips once there are many. */
export function PalettePanel({ tokenIn, userPositions, onAddAction }: PalettePanelProps) {
  const [filter, setFilter] = useState<PaletteFilter>('all');
  const items = getPaletteItems(tokenIn, userPositions);
  const { chips, effectiveFilter, visible } = visiblePaletteFilters(items, filter);

  return (
    <div className="flex min-h-full flex-col">
      {items.length >= FILTER_FROM && (
        // A labelled group so AT announces what the pressed chips filter.
        // `<fieldset>`/`<legend>` rather than role="group": Biome's
        // useSemanticElements prefers the element over the ARIA role. A short screen
        // spends the height on the actions themselves.
        <fieldset className="mb-3 flex flex-wrap gap-1.5 [@media(max-height:800px)]:hidden">
          <legend className="sr-only">Filter actions</legend>
          {chips.map((chip) => (
            <FilterChip
              key={chip.id}
              pressed={chip.id === effectiveFilter}
              onClick={() => setFilter(chip.id)}
            >
              {chip.label}
            </FilterChip>
          ))}
        </fieldset>
      )}

      {visible.length > 0 ? (
        <ul className="-mx-3 space-y-0.5">
          {visible.map((item) => (
            <PaletteRow key={item.action} item={item} onAdd={onAddAction} />
          ))}
        </ul>
      ) : (
        <p className="text-lichen-soft">No valid actions available.</p>
      )}

      {/* Dragging needs a mouse, and the canvas beside the panel. */}
      <p className="mt-auto pt-4 text-sm text-lichen-soft max-lg:hidden [@media(pointer:coarse)]:hidden">
        Choose one, or drag it onto the trail.
      </p>
    </div>
  );
}
