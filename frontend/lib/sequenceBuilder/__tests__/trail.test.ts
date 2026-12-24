import { describe, expect, it } from 'vitest';
import {
  FIT_PADDING,
  MIN_LEGIBLE_ZOOM,
  NODE_WIDTH,
  nodesToFrame,
  stepsToGraph,
  type TrailRun,
} from '../trail';
import type { BuilderStep } from '../types';
import {
  actionSelect,
  bridge,
  deposit,
  emptySource,
  source,
  swap,
  usdcBase,
  withdraw,
} from './fixtures';

describe('stepsToGraph', () => {
  it('builds N nodes and N-1 edges in array order', () => {
    const { nodes, edges } = stepsToGraph([source, bridge, deposit], 2, 'across');
    expect(nodes).toHaveLength(3);
    expect(edges).toHaveLength(2);
    expect(nodes.map((n) => n.id)).toEqual(['step-0', 'step-1', 'step-2']);
    for (let i = 0; i < edges.length; i++) {
      expect(edges[i].source).toBe(nodes[i]);
      expect(edges[i].target).toBe(nodes[i + 1]);
    }
  });

  it('skips action-select steps when materializing nodes', () => {
    const { nodes, edges } = stepsToGraph([source, actionSelect], 1, 'across');
    expect(nodes).toHaveLength(1);
    expect(nodes[0].step.kind).toBe('source');
    expect(edges).toHaveLength(0);
  });

  it('yields only the root node for the initial empty source', () => {
    const { nodes, edges } = stepsToGraph([emptySource], 0, 'across');
    expect(nodes).toHaveLength(1);
    expect(nodes[0].index).toBe(0);
    expect(edges).toHaveLength(0);
  });

  it('marks selected true on exactly the activeStepIndex node', () => {
    const { nodes } = stepsToGraph([source, bridge, deposit], 1, 'across');
    expect(nodes.map((n) => n.selected)).toEqual([false, true, false]);
    expect(nodes.filter((n) => n.selected)).toHaveLength(1);
  });

  it('labels an edge with the destination step incoming token', () => {
    const { edges } = stepsToGraph([source, bridge, swap], 1, 'across');
    expect(edges.map((e) => e.label)).toEqual(['1,000 USDC', '998.8 USDC']);
  });

  it('offers the next spot, with the amount waiting there, only while the palette is open', () => {
    const open = stepsToGraph(
      [source, bridge, { kind: 'action-select', tokenIn: usdcBase }],
      2,
      'across',
    );
    expect(open.next?.label).toBe('998.8 USDC');
    expect(open.next?.position).toEqual(
      stepsToGraph([source, bridge, deposit], 2, 'across').nodes[2].position,
    );
    expect(stepsToGraph([source, bridge, deposit], 2, 'across').next).toBeNull();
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
    const [a, , c] = stepsToGraph(steps, 0, 'across').nodes;
    expect(c.position.x - a.position.x).toBeGreaterThan(NODE_WIDTH);
  });
});

describe('nodesToFrame', () => {
  const DESKTOP = 716;
  const PHONE = 480;
  const five = [source, withdraw, bridge, swap, deposit];
  const frame = (steps: BuilderStep[], active: number, room: number, run: TrailRun = 'across') =>
    nodesToFrame(stepsToGraph(steps, active, run), room, run).map((n) => n.index);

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
    expect(frame(open, 3, DESKTOP)).toEqual([0, 1, 2]);
    expect(frame([...open.slice(0, 3), swap, actionSelect], 4, DESKTOP)).toEqual([1, 2, 3]);
  });

  it('never needs less than the minimum zoom', () => {
    for (const room of [552, DESKTOP, 1100, 1600]) {
      const shown = nodesToFrame(stepsToGraph(five, 4, 'across'), room, 'across');
      const length = shown[shown.length - 1].position.x - shown[0].position.x + NODE_WIDTH;
      expect((room - 2 * FIT_PADDING.side) / length).toBeGreaterThanOrEqual(MIN_LEGIBLE_ZOOM);
    }
  });
});
