'use client';

import { animate, useReducedMotion } from 'framer-motion';
import { type RefObject, useEffect, useRef } from 'react';
import type { Box, Lay, MossScene } from './scene';

export interface MossLayout {
  column: number;
  clearing: Box;
  row: Box;
  meter: Box;
  meterTo: number;
}

const SPRINGY = { type: 'spring', stiffness: 130, damping: 19, mass: 1 } as const;

const mixBox = (a: Box, b: Box, t: number): Box => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
  a[3] + (b[3] - a[3]) * t,
];

/**
 * The living ground behind the workspace. It fills `frame`, and `layout` says
 * where the moss is pressed flat. When the chosen row changes, the old trail
 * grows back while a new one is trodden from the new row to the clearing.
 */
export function MossBed({
  frame,
  layout,
}: {
  frame: RefObject<HTMLElement>;
  layout: MossLayout | null;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<MossScene | null>(null);
  const lay = useRef<Lay | null>(null);
  const still = useReducedMotion() ?? false;
  const ready = layout !== null;

  // Set the scene up once the first layout has been measured.
  useEffect(() => {
    const host = frame.current;
    const surface = canvas.current;
    if (!host || !surface || !layout) return;
    const state: Lay = {
      column: layout.column,
      clearing: layout.clearing,
      trails: [
        { row: layout.row, open: 0 },
        { row: layout.row, open: 1 },
      ],
      meter: layout.meter,
      meterTo: layout.meterTo,
      touch: [0, 0, 0],
      grown: still ? 1 : 0,
    };
    lay.current = state;
    let gone = false;
    let teardown = () => {};

    import('./scene').then(({ MossScene }) => {
      if (gone) return;
      let bed: MossScene;
      try {
        bed = new MossScene(surface, state);
      } catch {
        return; // No WebGL: the flat ground colour behind the canvas stays.
      }
      scene.current = bed;
      const cover = () => bed.resize(host.offsetWidth, host.offsetHeight);
      cover();
      const watch = new ResizeObserver(cover);
      watch.observe(host);
      const growth = still
        ? null
        : animate(0, 1, {
            duration: 1.3,
            ease: [0.2, 0.7, 0.2, 1],
            onUpdate: (v) => {
              state.grown = v;
              bed.set(state);
            },
          });

      let recover: ReturnType<typeof animate> | null = null;
      let idle = 0;
      const press = (e: PointerEvent) => {
        const at = host.getBoundingClientRect();
        const strength = Math.min(1, state.touch[2] + 0.2);
        // Over the list, the ridge beside the row dips where its trail would open.
        const x = Math.max(e.clientX - at.left, state.column + 44);
        state.touch = [x, e.clientY - at.top, strength];
        bed.set(state);
        recover?.stop();
        window.clearTimeout(idle);
        idle = window.setTimeout(() => {
          recover = animate(state.touch[2], 0, {
            duration: 1.6,
            ease: [0.3, 0, 0.3, 1],
            onUpdate: (v) => {
              state.touch = [state.touch[0], state.touch[1], v];
              bed.set(state);
            },
          });
        }, 260);
      };
      if (!still) host.addEventListener('pointermove', press);
      teardown = () => {
        growth?.stop();
        recover?.stop();
        window.clearTimeout(idle);
        host.removeEventListener('pointermove', press);
        watch.disconnect();
        bed.dispose();
        scene.current = null;
      };
    });
    return () => {
      gone = true;
      teardown();
    };
  }, [ready, still, frame]);

  useEffect(() => {
    const state = lay.current;
    if (!state || !layout) return;
    const from = {
      clearing: state.clearing,
      meter: state.meter,
      meterTo: state.meterTo,
    };
    const old = state.trails[1];
    const moved = old.row[1] !== layout.row[1];
    if (moved) state.trails = [{ ...old }, { row: layout.row, open: 0 }];
    else state.trails[1].row = layout.row;
    const [closing, opening] = state.trails;
    const closeFrom = closing.open;
    const openFrom = opening.open;
    // A meter that is arriving grows from its bare end instead of sliding in.
    const arriving = layout.meter[2] > 0 && from.meter[2] === 0;
    if (arriving) from.meter = layout.meter;

    const apply = (t: number) => {
      state.column = layout.column;
      state.clearing = mixBox(from.clearing, layout.clearing, t);
      state.meter = layout.meter[2] > 0 ? mixBox(from.meter, layout.meter, t) : layout.meter;
      state.meterTo = (arriving ? 0 : from.meterTo) * (1 - t) + layout.meterTo * t;
      closing.open = Math.max(0, closeFrom * (1 - t));
      opening.open = openFrom + (1 - openFrom) * t;
      scene.current?.set(state);
    };
    if (still || !scene.current) {
      apply(1);
      return;
    }
    const run = animate(0, 1, { ...SPRINGY, onUpdate: apply });
    return () => run.stop();
  }, [layout, still]);

  return <canvas ref={canvas} className="pointer-events-none absolute inset-0 h-full w-full" />;
}
