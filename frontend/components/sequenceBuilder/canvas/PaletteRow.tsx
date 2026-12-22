'use client';

import type React from 'react';
import { PlusIcon } from '@/components/ui/PlusIcon';
import { ACTION_DRAG_MIME, type PaletteItem } from '@/lib/sequenceBuilder/canvas';
import type { ActionType } from '@/lib/sequenceBuilder/types';

interface PaletteRowProps {
  item: PaletteItem;
  onAdd: (kind: ActionType) => void;
}

export function PaletteRow({ item, onAdd }: PaletteRowProps) {
  const handleDragStart = (e: React.DragEvent<HTMLLIElement>) => {
    e.dataTransfer.setData(ACTION_DRAG_MIME, item.action);
    e.dataTransfer.effectAllowed = 'move';
  };

  return (
    <li
      draggable
      onDragStart={handleDragStart}
      className="group flex cursor-grab items-center gap-3 rounded-xl border border-transparent py-1.5 pr-1 pl-2 transition-colors duration-150 hover:border-floor-step hover:bg-floor-step/50 active:cursor-grabbing"
    >
      <span
        aria-hidden="true"
        className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-floor-bank/40 text-sm text-lichen"
      >
        {item.glyph}
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-semibold text-lichen">{item.label}</div>
        <div className="truncate text-sm text-lichen-soft">{item.description}</div>
      </div>
      <button
        type="button"
        onClick={() => onAdd(item.action)}
        aria-label={`Add ${item.label} step`}
        className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-foxglove-pale transition-colors duration-150 hover:bg-foxglove hover:text-foxglove-ink"
      >
        <PlusIcon />
      </button>
    </li>
  );
}
