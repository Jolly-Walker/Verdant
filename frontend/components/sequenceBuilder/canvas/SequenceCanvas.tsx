'use client';

import {
  type Node as FlowNode,
  type NodeOrigin,
  ReactFlow,
  ReactFlowProvider,
  useStore,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import {
  ACTION_DRAG_MIME,
  isActionType,
  nodesToFrame,
  roomBeforeSpot,
  stepsToGraph,
  type TrailRun,
} from '@/lib/sequenceBuilder/canvas';
import type { ActionType, BuilderStep } from '@/lib/sequenceBuilder/types';
import styles from './canvas.module.css';
import { type PlaceData, PlaceNode, type SpotData, SpotNode } from './PlaceNode';
import { Trail } from './Trail';
import { FIT_VIEW_OPTIONS, useFitNodes } from './useFitNodes';

type CanvasFlowNode = FlowNode<PlaceData, 'place'> | FlowNode<SpotData, 'spot'>;

const SPOT_ID = 'next';
/** A phone is too narrow for the trail to run across. */
const WIDE_QUERY = '(min-width: 640px)';

// Module-scope so React Flow never sees a fresh object identity per render.
const nodeTypes = { place: PlaceNode, spot: SpotNode };
const NODE_ORIGIN: NodeOrigin = [0.5, 0.5];
/** The badge is under 14px and is a tab stop with no focus style, so the credit is written below. */
const PRO_OPTIONS = { hideAttribution: true };

/**
 * Keeps the active step in view: re-frames whenever the active step, the canvas
 * size or the graph's footprint changes. The footprint covers a node added or
 * removed, but also a place that grew without changing the count. Must live
 * under ReactFlowProvider.
 */
function FrameActiveStep({
  graph,
  run,
}: {
  graph: ReturnType<typeof stepsToGraph>;
  run: TrailRun;
}) {
  const fitNodes = useFitNodes();
  const room = useStore((state) => (run === 'across' ? state.width : state.height));
  // A string, not the array: typing in SourceCard re-derives the graph on every
  // keystroke, and that must not undo the user's own panning.
  const shown = nodesToFrame(graph.nodes, graph.next ? roomBeforeSpot(room, run) : room, run);
  const reachesEnd = shown[shown.length - 1] === graph.nodes[graph.nodes.length - 1];
  const frameKey = [...shown.map((n) => n.id), ...(graph.next && reachesEnd ? [SPOT_ID] : [])].join(
    ' ',
  );
  // Node measurement lands in the store after layout, so subscribe to the
  // measured sizes rather than the node count: adding or removing a node
  // changes the hash too, since the lookup is rebuilt on every nodes change.
  // A primitive hash, not a built string: this selector runs on *every* store
  // commit (including each viewport frame of a pan or the fitView animation),
  // so it must not allocate. `Object.is` on the number keeps re-renders at zero.
  const measuredKey = useStore((state) => {
    let hash = 0;
    state.nodeLookup.forEach((node) => {
      hash = (hash * 31 + (node.measured.width ?? 0)) % 1_000_003;
      hash = (hash * 31 + (node.measured.height ?? 0)) % 1_000_003;
    });
    // The canvas size counts too: on a phone the summary takes height from it.
    return hash && ((hash * 31 + state.width) * 31 + state.height) % 1_000_003;
  });

  useEffect(() => {
    // Nothing measured yet: the `fitView` prop owns the initial fit.
    if (measuredKey === 0) return;
    // Defer a frame so freshly mounted nodes are measured before fitting.
    const frame = requestAnimationFrame(() => {
      fitNodes(frameKey.split(' '));
    });
    return () => cancelAnimationFrame(frame);
  }, [measuredKey, frameKey, fitNodes]);
  return null;
}

interface SequenceCanvasProps {
  steps: BuilderStep[];
  activeStepIndex: number;
  onFocusStep: (index: number) => void;
  onRemoveStep: (index: number) => void;
  onFocusPalette: () => void;
  onAddAction: (kind: ActionType) => void;
  className?: string;
}

export function SequenceCanvas({
  steps,
  activeStepIndex,
  onFocusStep,
  onRemoveStep,
  onFocusPalette,
  onAddAction,
  className = '',
}: SequenceCanvasProps) {
  const [isDragOver, setIsDragOver] = useState(false);

  const run: TrailRun = useMediaQuery(WIDE_QUERY) ? 'across' : 'down';

  const { nodes, graph } = useMemo(() => {
    const graph = stepsToGraph(steps, activeStepIndex, run);
    const nodes: CanvasFlowNode[] = graph.nodes.map((n) => ({
      id: n.id,
      type: 'place',
      position: n.position,
      draggable: false,
      selectable: false,
      data: {
        step: n.step,
        index: n.index,
        selected: n.selected,
        onFocus: onFocusStep,
        onRemove: onRemoveStep,
      },
    }));
    if (graph.next) {
      nodes.push({
        id: SPOT_ID,
        type: 'spot',
        position: graph.next.position,
        draggable: false,
        selectable: false,
        data: { onFocusPalette },
      });
    }
    return { nodes, graph };
  }, [steps, activeStepIndex, run, onFocusStep, onRemoveStep, onFocusPalette]);

  // dragenter/dragleave fire for every descendant the pointer crosses, and
  // WebKit reports `relatedTarget: null` on dragleave — count depth instead of
  // inspecting the target, or the hint flickers mid-canvas.
  const dragDepth = useRef(0);

  const endDrag = useCallback(() => {
    dragDepth.current = 0;
    setIsDragOver(false);
  }, []);

  // `dragend` fires on the drag *source* (a palette row living in the side
  // panel), so it never reaches the canvas' own handlers — listen on the
  // window. Without it an unpaired `dragenter` (a descendant unmounting
  // mid-drag, some WebKit sequences) latches the ring on until the next drop.
  useEffect(() => {
    window.addEventListener('dragend', endDrag);
    return () => window.removeEventListener('dragend', endDrag);
  }, [endDrag]);

  const handleDragEnter = () => {
    dragDepth.current += 1;
    setIsDragOver(true);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    // Accept unconditionally: some engines hide custom MIME types from
    // `dataTransfer.types` during dragover, and without preventDefault the
    // canvas is not a drop target at all. `handleDrop` re-validates the payload.
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  };

  const handleDragLeave = () => {
    dragDepth.current -= 1;
    if (dragDepth.current <= 0) endDrag();
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    endDrag();
    const kind = e.dataTransfer.getData(ACTION_DRAG_MIME);
    if (isActionType(kind)) onAddAction(kind);
  };

  return (
    <section
      aria-label="Sequence canvas"
      className={`relative overflow-hidden rounded-[28px] border-2 bg-floor-fern transition-colors duration-200 ${
        isDragOver ? 'border-lichen' : 'border-floor-fern'
      } ${className}`}
    >
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute -right-0.5 -bottom-0.5 h-20 w-36 sm:h-32 sm:w-56 ${styles.growth}`}
      />
      <ReactFlowProvider>
        <ReactFlow
          className={styles.flow}
          onDragEnter={handleDragEnter}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          nodes={nodes}
          nodeTypes={nodeTypes}
          nodesDraggable={false}
          nodesConnectable={false}
          nodesFocusable={false}
          elementsSelectable={false}
          fitView
          fitViewOptions={FIT_VIEW_OPTIONS}
          minZoom={0.4}
          maxZoom={1.5}
          // The canvas lives inside a scrollable dialog: `panOnScroll` swallows
          // every wheel event (its handler ignores `preventScrolling`), which
          // strands the dialog whenever the pointer sits over the canvas. Pan
          // is drag-only instead, and `preventScrolling={false}` leaves a plain
          // wheel to the modal body while ctrl/pinch still zooms.
          panOnScroll={false}
          preventScrolling={false}
          zoomOnDoubleClick={false}
          deleteKeyCode={null}
          nodeOrigin={NODE_ORIGIN}
          proOptions={PRO_OPTIONS}
        >
          <Trail graph={graph} run={run} />
          <FrameActiveStep graph={graph} run={run} />
        </ReactFlow>
      </ReactFlowProvider>
      {/* React Flow is MIT: its credit has to stay where people can see it. */}
      <a
        href="https://reactflow.dev"
        target="_blank"
        rel="noopener noreferrer"
        className="absolute bottom-2 left-4 rounded-lg bg-floor-fern px-1.5 text-sm text-lichen-soft underline-offset-2 before:absolute before:inset-x-0 before:-top-4 before:-bottom-2 hover:text-lichen hover:underline"
      >
        Canvas by React Flow
      </a>
      {isDragOver && (
        <div className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center">
          <span className="rounded-xl bg-floor-bank px-4 py-2 font-semibold">Drop to add step</span>
        </div>
      )}
    </section>
  );
}
