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
      className="relative flex cursor-grab items-center gap-3 rounded-2xl px-3 py-1.5 leading-snug transition-colors hover:bg-floor-step/50 active:cursor-grabbing"
    >
      <div className="min-w-0 flex-1">
        <div className="text-[17px] font-semibold">{item.label}</div>
        <div className="text-sm text-lichen-soft">{item.description}</div>
      </div>
      {/* Its hit area is the whole row, which still drags. */}
      <button
        type="button"
        onClick={() => onAdd(item.action)}
        aria-label={`Add ${item.label} step`}
        className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-foxglove-pale before:absolute before:inset-0 before:rounded-2xl"
      >
        <PlusIcon size={20} />
      </button>
    </li>
  );
}
