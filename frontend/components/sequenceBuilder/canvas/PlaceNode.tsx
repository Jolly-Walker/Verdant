'use client';

import { type Node, type NodeProps, useNodeId } from '@xyflow/react';
import type React from 'react';
import { AlertIcon } from '@/components/ui/AlertIcon';
import { PlusIcon } from '@/components/ui/PlusIcon';
import { XIcon } from '@/components/ui/XIcon';
import { describePlace, NODE_WIDTH, type PlacedStep } from '@/lib/sequenceBuilder/canvas';
import styles from './canvas.module.css';
import { useFitNodes } from './useFitNodes';

/**
 * Data carried by a step's node. A `type` (not `interface`) so it satisfies
 * React Flow's `Record<string, unknown>` constraint on node data.
 */
export type PlaceData = {
  step: PlacedStep;
  index: number;
  selected: boolean;
  onFocus: (index: number) => void;
  onRemove: (index: number) => void;
};
export type SpotData = { onFocusPalette: () => void };

/**
 * Brings a place that is out of view into it. Keyboard focus only: panning on
 * pointer focus would slide the place out from under the click.
 */
function useFitOnKeyboardFocus() {
  const nodeId = useNodeId();
  const fitNodes = useFitNodes();
  return (e: React.FocusEvent<HTMLElement>) => {
    const canvas = e.currentTarget.closest('.react-flow')?.getBoundingClientRect();
    if (!nodeId || !canvas || !e.currentTarget.matches(':focus-visible')) return;
    const place = e.currentTarget.getBoundingClientRect();
    const inView =
      place.left >= canvas.left &&
      place.right <= canvas.right &&
      place.top >= canvas.top &&
      place.bottom <= canvas.bottom;
    if (!inView) fitNodes([nodeId]);
  };
}

const PLACE_STYLE = { width: NODE_WIDTH };

const LINE_TONE = {
  set: 'text-lichen-soft',
  unset: 'font-semibold text-foxglove-pale',
  invalid: 'font-semibold text-rowan-pale',
};

/**
 * The words on one step's place. `Trail` draws the ground under them.
 *
 * React Flow gives every node wrapper an inline `pointer-events: none` unless
 * the graph is selectable/draggable or an `onNodeClick` is wired, all of which
 * this read-only canvas disables, so `pointer-events-auto` re-enables input.
 */
export function PlaceNode({ data }: NodeProps<Node<PlaceData, 'place'>>) {
  const { step, index, selected } = data;
  const { title, lines, state } = describePlace(step);
  const fitOnFocus = useFitOnKeyboardFocus();
  const isSource = step.kind === 'source';

  return (
    <div
      style={PLACE_STYLE}
      className={`pointer-events-auto relative rounded-[32px] px-4 py-3.5 ${styles.words}`}
    >
      {/* The whole place is one hit target and tab stop, under the words. */}
      <button
        type="button"
        onClick={() => data.onFocus(index)}
        onFocus={fitOnFocus}
        aria-label={
          isSource
            ? `Configure source of funds: ${title}`
            : `Configure step ${index + 1}: ${[title, ...lines].join(', ')}`
        }
        // Not a toggle: activating it makes this step the current one.
        aria-current={selected ? 'step' : undefined}
        className="absolute inset-0 rounded-[32px]"
      />

      <div className="pointer-events-none relative leading-snug">
        <div
          className={`font-display text-[19px] font-extrabold leading-tight ${isSource ? '' : 'pr-4'}`}
        >
          {title}
        </div>
        {lines.map((line) => (
          <div
            key={line}
            className={`mt-0.5 flex items-start gap-1.5 font-medium ${LINE_TONE[state]}`}
          >
            {state === 'invalid' && <AlertIcon kind="error" className="mt-px" />}
            {line}
          </div>
        ))}
      </div>

      {!isSource && (
        <button
          type="button"
          onClick={() => data.onRemove(index)}
          aria-label="Remove step"
          // Still 44px at the smallest zoom a fit uses.
          className="absolute -top-1 -right-1 grid h-[50px] w-[50px] place-items-center rounded-full text-lichen-soft transition-colors hover:text-lichen"
        >
          <XIcon size={14} />
        </button>
      )}
    </div>
  );
}

/** The open ground at the end of the trail. Opens the palette, and takes a dropped step. */
export function SpotNode({ data }: NodeProps<Node<SpotData, 'spot'>>) {
  const fitOnFocus = useFitOnKeyboardFocus();
  return (
    <button
      type="button"
      onClick={data.onFocusPalette}
      onFocus={fitOnFocus}
      className={`pointer-events-auto flex h-14 items-center gap-2 rounded-full border-2 border-dashed border-foxglove-pale bg-floor-fern px-5 font-bold text-foxglove-pale transition-colors hover:border-solid hover:bg-foxglove hover:text-foxglove-ink ${styles.words}`}
    >
      <PlusIcon size={18} />
      Add step
    </button>
  );
}
