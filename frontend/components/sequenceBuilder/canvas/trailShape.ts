import type { TrailRun } from '@/lib/sequenceBuilder/canvas';

/** SVG paths for ground people have walked on: nothing quite straight, nothing twice the same. */

export type Point = { x: number; y: number };

/** Half the trail's width, and how far edges wander, in px. */
const TREAD = 17;
const WANDER = 2.5;
/** Across, the trail enters and leaves a place by the same side, this far from its middle. */
const DOOR = 38;
const STONE = { width: 24, height: 13, apart: 21 };

const draw = (points: Point[]) =>
  `M${points.map(({ x, y }) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}Z`;

/** The hollow under a place or an amount: a soft-cornered block with an uneven edge. */
export function hollow(centre: Point, width: number, height: number, seed: number): string {
  const corner = Math.min(height / 2, 34);
  const wander = Math.min(WANDER, height / 18);
  const points: Point[] = [];
  for (let i = 0; i < 4; i++) {
    const right = i === 0 || i === 3 ? 1 : -1;
    const down = i < 2 ? 1 : -1;
    for (let j = 0; j <= 14; j++) {
      const angle = ((i + j / 14) * Math.PI) / 2;
      const swell = wander * (Math.sin(2 * angle + seed * 1.7) + Math.sin(angle + seed * 2.9));
      points.push({
        x: centre.x + right * (width / 2 - corner) + (corner + swell) * Math.cos(angle),
        y: centre.y + down * (height / 2 - corner) + (corner + swell) * Math.sin(angle),
      });
    }
  }
  return draw(points);
}

/** Where the trail leaves one place and enters the next. */
export function doors(from: Point, to: Point, run: TrailRun): { from: Point; to: Point } {
  return run === 'down'
    ? { from, to }
    : { from: { x: from.x + DOOR, y: from.y }, to: { x: to.x - DOOR, y: to.y } };
}

/** A point `t` of the way along the bend, and its heading. Level halfway, where the amount goes. */
function along(from: Point, to: Point, t: number) {
  const bend = (to.y - from.y) * 0.62;
  const u = 1 - t;
  return {
    x: from.x * u * u * (1 + 2 * t) + to.x * t * t * (3 - 2 * t),
    y:
      from.y * u ** 3 +
      3 * u * u * t * (from.y + bend) +
      3 * u * t * t * (to.y - bend) +
      to.y * t ** 3,
    heading: Math.atan2(
      u * u * bend + 2 * u * t * (to.y - from.y - 2 * bend) + t * t * bend,
      2 * u * t * (to.x - from.x),
    ),
  };
}

export const midway = (from: Point, to: Point): Point => ({
  x: (from.x + to.x) / 2,
  y: (from.y + to.y) / 2,
});

/** The trodden strip between two places. */
export function strip(from: Point, to: Point, seed: number): string {
  const left: Point[] = [];
  const right: Point[] = [];
  for (let i = 0; i <= 32; i++) {
    const t = i / 32;
    const { x, y, heading } = along(from, to, t);
    const a = TREAD + WANDER * Math.sin(t * 9 + seed * 2.3);
    const b = TREAD + WANDER * Math.sin(t * 7 + seed * 1.3);
    left.push({ x: x + a * Math.sin(heading), y: y - a * Math.cos(heading) });
    right.push({ x: x - b * Math.sin(heading), y: y + b * Math.cos(heading) });
  }
  return draw([...left, ...right.reverse()]);
}

/**
 * Stepping stones over ground not trodden yet. `gaps` are the stretches still
 * bare, as distances from the start across the rise between the two points.
 */
export function stones(from: Point, to: Point, gaps: [number, number][], seed: number): string {
  const rise = Math.abs(to.y - from.y);
  const placed: Point[] = [];
  for (const [start, end] of gaps) {
    const count = Math.floor((end - start) / STONE.apart);
    for (let i = 1; i <= count; i++) {
      const distance = start + ((end - start) * i) / (count + 1);
      let t = 0;
      while (t < 1 && Math.abs(along(from, to, t).y - from.y) < distance && rise > 0) t += 0.01;
      placed.push(along(from, to, t));
    }
  }
  return placed.map((at, i) => hollow(at, STONE.width, STONE.height, seed + i)).join('');
}
