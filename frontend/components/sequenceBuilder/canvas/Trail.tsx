'use client';

import { useStore, ViewportPortal } from '@xyflow/react';
import { useId } from 'react';
import { describePlace } from '@/lib/sequenceBuilder/steps';
import { type Graph, NODE_WIDTH, type TrailRun } from '@/lib/sequenceBuilder/trail';
import styles from './canvas.module.css';
import { doors, hollow, midway, type Point, stones, strip } from './trailShape';

const HEIGHT_BEFORE_MEASURED = 88;

const WIDEST_GLYPH = 9.2;
const amountWidth = (label: string) => label.length * WIDEST_GLYPH + 26;
const AMOUNT_HEIGHT = 38;
const SPOT_HEIGHT = 56;

interface TrailProps {
  graph: Graph;
  run: TrailRun;
}

export function Trail({ graph, run }: TrailProps) {
  const bankId = useId();
  const { nodes, edges, next } = graph;
  const measured = useStore((state) =>
    nodes
      .map((n) => state.nodeLookup.get(n.id)?.measured.height ?? HEIGHT_BEFORE_MEASURED)
      .join(' '),
  );
  const heights = measured.split(' ').map(Number);

  const legs: { id: string; from: Point; to: Point; label: string; isTrodden: boolean }[] =
    edges.map(({ id, source, target, label }) => ({
      id,
      ...doors(source.position, target.position, run),
      label,
      isTrodden: true,
    }));
  const last = nodes[nodes.length - 1];
  if (next && last) {
    legs.push({
      id: 'to-next',
      ...doors(last.position, next.position, run),
      label: next.label,
      isTrodden: false,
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
          {legs.map(({ id, from, to, label, isTrodden }, i) => (
            <g key={id} className={extend}>
              {isTrodden && <path d={strip(from, to, i)} />}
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

        {legs.map(({ id, from, to, isTrodden }, i) => {
          if (isTrodden) return null;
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
            <span key={label} className={styles.amount}>
              {label}
            </span>
          </div>
        );
      })}
    </ViewportPortal>
  );
}
