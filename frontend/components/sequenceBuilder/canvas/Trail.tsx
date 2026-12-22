'use client';

import { useStore, ViewportPortal } from '@xyflow/react';
import { useId } from 'react';
import {
  describePlace,
  type GraphNode,
  NODE_WIDTH,
  type stepsToGraph,
  type TrailRun,
} from '@/lib/sequenceBuilder/canvas';
import styles from './canvas.module.css';
import { doors, hollow, midway, type Point, stones, strip } from './trailShape';

/** Until React Flow has measured a place. */
const UNMEASURED = 88;

/** The widening an amount sits in, from its text: 16px semibold, so no glyph is much wider. */
const amountWidth = (label: string) => label.length * 9.2 + 26;
const AMOUNT_HEIGHT = 38;
const SPOT_HEIGHT = 56;

interface TrailProps {
  graph: ReturnType<typeof stepsToGraph>;
  run: TrailRun;
}

/**
 * The ground of the canvas: one trodden trail that widens under each step, with
 * the amount that moves along it written between them. Drawn as a single shape so
 * places and path are the same hollow. Lies under the nodes, in their coordinates.
 */
export function Trail({ graph, run }: TrailProps) {
  const bankId = useId();
  const { nodes, edges, next } = graph;
  // One string, not an array: this selector runs on every store commit.
  const measured = useStore((state) =>
    nodes.map((n) => state.nodeLookup.get(n.id)?.measured.height ?? UNMEASURED).join(' '),
  );
  const heights = measured.split(' ').map(Number);

  const legs: { id: string; from: Point; to: Point; label: string; onto: GraphNode | null }[] =
    edges.map((edge, i) => ({
      id: edge.id,
      ...doors(nodes[i].position, nodes[i + 1].position, run),
      label: edge.label,
      onto: nodes[i + 1],
    }));
  const last = nodes[nodes.length - 1];
  if (next && last) {
    legs.push({
      id: 'to-next',
      ...doors(last.position, next.position, run),
      label: next.label,
      onto: null,
    });
  }

  const extend = run === 'across' ? styles.extendAcross : styles.extendDown;

  return (
    <ViewportPortal>
      <svg
        aria-hidden="true"
        width="1"
        height="1"
        className="pointer-events-none absolute top-0 left-0 -z-10 overflow-visible"
      >
        {/* Runs the shapes together so the path opens into each place, then lets the bank
            throw its shadow in from the upper left, as on every hollow. */}
        <filter
          id={bankId}
          x="-5%"
          y="-10%"
          width="110%"
          height="120%"
          colorInterpolationFilters="sRGB"
        >
          <feGaussianBlur stdDeviation="7" />
          <feComponentTransfer result="ground">
            <feFuncA type="linear" slope="16" intercept="-7.5" />
          </feComponentTransfer>
          <feFlood className="text-floor-bank" floodColor="currentColor" result="bank" />
          <feComposite in="bank" in2="ground" operator="out" result="around" />
          <feGaussianBlur in="around" stdDeviation="5" />
          <feOffset dx="2" dy="4" />
          <feComposite in2="ground" operator="in" result="shade" />
          <feMerge>
            <feMergeNode in="ground" />
            <feMergeNode in="shade" />
          </feMerge>
        </filter>

        <g filter={`url(#${bankId})`} className="fill-floor-wet">
          {legs.map(({ id, from, to, label, onto }, i) => (
            <g key={id} className={extend}>
              {onto && <path d={strip(from, to, i)} />}
              {label && <path d={hollow(midway(from, to), amountWidth(label), AMOUNT_HEIGHT, i)} />}
            </g>
          ))}
          {nodes.map((n, i) =>
            describePlace(n.step).state === 'unset' ? null : (
              <path
                key={n.id}
                className={extend}
                d={hollow(n.position, NODE_WIDTH, heights[i], n.index)}
              />
            ),
          )}
        </g>

        {legs.map(({ id, from, to, onto }, i) => {
          if (onto) return null;
          const rise = Math.abs(to.y - from.y);
          const middle = (rise - AMOUNT_HEIGHT) / 2;
          return (
            <path
              key={id}
              className={`fill-floor-wet ${extend}`}
              d={stones(
                from,
                to,
                [
                  [heights[i] / 2, middle],
                  [rise - middle, rise - SPOT_HEIGHT / 2],
                ],
                i,
              )}
            />
          );
        })}

        {nodes.map((n, i) => {
          const { state } = describePlace(n.step);
          const d = hollow(n.position, NODE_WIDTH, heights[i], n.index);
          return (
            <g key={n.id} strokeWidth={2.5} fill="none">
              {/* Marked out but not trodden yet: open ground inside a broken line. */}
              {state === 'unset' && (
                <path
                  d={d}
                  className={`fill-floor-fern ${n.selected ? 'stroke-lichen' : 'stroke-lichen-soft'}`}
                  strokeDasharray="9 7"
                />
              )}
              {state === 'invalid' && <path d={d} className="stroke-rowan-pale" />}
              {state === 'set' && n.selected && <path d={d} className="stroke-lichen" />}
            </g>
          );
        })}
      </svg>

      {legs.map(({ id, from, to, label }) => {
        const { x, y } = midway(from, to);
        return (
          <div
            key={id}
            style={{ transform: `translate(${x}px, ${y}px) translate(-50%, -50%)` }}
            className="pointer-events-none absolute top-0 left-0 -z-10 whitespace-nowrap font-semibold"
          >
            {/* Keyed on the amount, so a changed one settles into place. */}
            <span key={label} className={styles.amount}>
              {label}
            </span>
          </div>
        );
      })}
    </ViewportPortal>
  );
}
