import { formatTokenAmount, type PlacedStep } from './steps';
import type { BuilderStep } from './types';

type Position = { x: number; y: number };

export type GraphNode = {
  id: string;
  index: number;
  step: PlacedStep;
  position: Position;
  selected: boolean;
};

type GraphEdge = { id: string; source: GraphNode; target: GraphNode; label: string };

export type Graph = {
  nodes: GraphNode[];
  edges: GraphEdge[];
  /** Where the next step will go, while the palette is open. */
  next: { position: Position; label: string } | null;
};

export type TrailRun = 'across' | 'down';

export const NODE_WIDTH = 230;
const APPROX_NODE_HEIGHT = 96;
/** Centre to centre: `stride` along the trail, `sway` from side to side. */
const TRAIL: Record<TrailRun, { stride: number; sway: number }> = {
  across: { stride: 172, sway: 204 },
  down: { stride: 162, sway: 72 },
};
export const MIN_LEGIBLE_ZOOM = 0.9;
const CREDIT_LINE_HEIGHT = 28;
export const FIT_PADDING = { side: 20, top: 20, bottom: 20 + CREDIT_LINE_HEIGHT };

function placeAt(order: number, run: TrailRun): Position {
  const along = order * TRAIL[run].stride;
  const aside = order % 2 === 0 ? 0 : TRAIL[run].sway;
  return run === 'across' ? { x: along, y: aside } : { x: aside, y: along };
}

export function stepsToGraph(steps: BuilderStep[], activeStepIndex: number, run: TrailRun): Graph {
  const graph: Graph = { nodes: [], edges: [], next: null };
  const { nodes, edges } = graph;
  steps.forEach((step, index) => {
    const position = placeAt(nodes.length, run);
    if (step.kind === 'action-select') {
      graph.next = { position, label: formatTokenAmount(step.tokenIn) };
      return;
    }
    const node = {
      id: `step-${index}`,
      index,
      step,
      position,
      selected: index === activeStepIndex,
    };
    if (step.kind !== 'source') {
      const source = nodes[nodes.length - 1];
      const label = formatTokenAmount(step.tokenIn);
      edges.push({ id: `edge-${source.index}-${index}`, source, target: node, label });
    }
    nodes.push(node);
  });
  return graph;
}

/** The whole trail when it stays legible, else the active step and the places before it. */
export function nodesToFrame({ nodes, next }: Graph, canvasLength: number, run: TrailRun) {
  const { stride } = TRAIL[run];
  const { side, top, bottom } = FIT_PADDING;
  const [nodeLength, padding] =
    run === 'across' ? [NODE_WIDTH, 2 * side] : [APPROX_NODE_HEIGHT, top + bottom];
  const room = (canvasLength - padding) / MIN_LEGIBLE_ZOOM - (next ? stride : 0);
  const capacity = Math.max(1, Math.floor((room - nodeLength) / stride) + 1);
  const selected = nodes.findIndex((n) => n.selected);
  const active = selected === -1 ? nodes.length - 1 : selected;
  const start = Math.max(0, active - capacity + 1);
  return nodes.slice(start, start + capacity);
}
