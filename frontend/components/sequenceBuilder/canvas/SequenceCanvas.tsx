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
import { ACTION_DRAG_MIME, isActionType } from '@/lib/sequenceBuilder/palette';
import { type Graph, nodesToFrame, stepsToGraph, type TrailRun } from '@/lib/sequenceBuilder/trail';
import type { ActionType, BuilderStep } from '@/lib/sequenceBuilder/types';
import styles from './canvas.module.css';
import { type PlaceData, PlaceNode, type SpotData, SpotNode } from './PlaceNode';
import { Trail } from './Trail';
import { FIT_VIEW_OPTIONS, useFitNodes } from './useFitNodes';

type CanvasFlowNode = FlowNode<PlaceData, 'place'> | FlowNode<SpotData, 'spot'>;

const SPOT_ID = 'next';
const ROOM_TO_RUN_ACROSS_QUERY = '(min-width: 640px)';
const NODE_TYPES = { place: PlaceNode, spot: SpotNode };
const NODE_ORIGIN: NodeOrigin = [0.5, 0.5];
const PRO_OPTIONS = { hideAttribution: true };

function FrameActiveStep({ graph, run }: { graph: Graph; run: TrailRun }) {
  const fitNodes = useFitNodes();
  const canvasLength = useStore((state) => (run === 'across' ? state.width : state.height));
  const shown = nodesToFrame(graph, canvasLength, run);
  const reachesEnd = shown[shown.length - 1] === graph.nodes[graph.nodes.length - 1];
  const shownIds = [...shown.map((n) => n.id), ...(graph.next && reachesEnd ? [SPOT_ID] : [])];
  const frameKey = shownIds.join(' ');
  const measuredKey = useStore((state) => {
    const sizes = [...state.nodeLookup.values()].map(({ measured }) => measured);
    if (!sizes.some(({ width }) => width)) return '';
    const nodeSizes = sizes.map(({ width, height }) => `${width}x${height}`);
    return `${state.width}x${state.height} ${nodeSizes.join(' ')}`;
  });

  useEffect(() => {
    if (!measuredKey) return;
    // React Flow measures a new node only after it has been laid out.
    const frame = requestAnimationFrame(() => fitNodes(frameKey.split(' ')));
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

  const run: TrailRun = useMediaQuery(ROOM_TO_RUN_ACROSS_QUERY) ? 'across' : 'down';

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

  // Crossing a child fires dragleave too, and WebKit does not say where the pointer went.
  const dragDepth = useRef(0);

  const endDrag = useCallback(() => {
    dragDepth.current = 0;
    setIsDragOver(false);
  }, []);

  // The browser sends dragend to the palette row, never to the canvas.
  useEffect(() => {
    window.addEventListener('dragend', endDrag);
    return () => window.removeEventListener('dragend', endDrag);
  }, [endDrag]);

  const handleDragEnter = () => {
    dragDepth.current += 1;
    setIsDragOver(true);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    // Some browsers hide custom types until the drop, so `handleDrop` checks the payload.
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
          onDragEnter={handleDragEnter}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          nodes={nodes}
          nodeTypes={NODE_TYPES}
          nodesDraggable={false}
          nodesConnectable={false}
          nodesFocusable={false}
          elementsSelectable={false}
          fitView
          fitViewOptions={FIT_VIEW_OPTIONS}
          minZoom={0.4}
          maxZoom={1.5}
          // Lets the wheel scroll the dialog. React Flow ignores this if `panOnScroll` is on.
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
      {/* React Flow asks for a visible credit. Its own badge is too small and shows no focus. */}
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
