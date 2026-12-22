import { createNoise2D } from 'simplex-noise';
import type { Box } from './geometry';

/** Deterministic PRNG, so the same screen always grows the same moss. */
function mulberry(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Cushion {
  x: number;
  y: number;
  r: number;
  hue: number;
}

export interface Bed {
  count: number;
  /** x, y, ground height, sprig size */
  root: Float32Array;
  /** ground slope x, slope y, rotation, cushion hue */
  lie: Float32Array;
  /** random, random, crevice shade */
  vary: Float32Array;
}

/** Pitch of the sprig lattice at full density, in px. */
export const SPACING = 7.4;
const CELL = 150;

const seedOf = (x: number, y: number) => Math.imul(x, 73856093) ^ Math.imul(y, 19349663);

/** Few large cushions, many small ones that fill in around them. */
function sowCell(cellX: number, cellY: number): Cushion[] {
  const rand = mulberry(seedOf(cellX, cellY));
  const small = 5 + (rand() < 0.36 ? 1 : 0);
  return Array.from({ length: 2 + small }, (_, i) => ({
    x: (cellX + rand()) * CELL,
    y: (cellY + rand()) * CELL,
    r: i < 2 ? 70 + rand() * 55 : 34 + rand() * 28,
    hue: (rand() - 0.5) * 0.34,
  }));
}

/**
 * Scatter sprigs over domed cushions. Real cushion moss grows as overlapping
 * domes with dark creases between them; that large form is what reads as moss
 * from a distance, the leaves only confirm it up close.
 *
 * Sprigs stand only in `plots`. Each depends on nothing but where it stands, so
 * growing more plots adds to the moss on screen and never rearranges it.
 */
export function growBed(plots: readonly Box[], spacing = SPACING): Bed {
  const wobble = createNoise2D(mulberry(11));
  const patch = createNoise2D(mulberry(23));

  const buckets = new Map<string, Cushion[]>();
  const cushionsIn = (cellX: number, cellY: number) => {
    const key = `${cellX}:${cellY}`;
    let cell = buckets.get(key);
    if (!cell) {
      cell = sowCell(cellX, cellY);
      buckets.set(key, cell);
    }
    return cell;
  };

  const spots: [col: number, row: number][] = [];
  const [left, top, right, bottom] = plots.reduce(
    (all, [x, y, w, h]) => [
      Math.min(all[0], x),
      Math.min(all[1], y),
      Math.max(all[2], x + w),
      Math.max(all[3], y + h),
    ],
    [Infinity, Infinity, -Infinity, -Infinity],
  );
  for (let row = Math.floor(top / spacing); row * spacing <= bottom; row++) {
    for (let col = Math.floor(left / spacing); col * spacing <= right; col++) {
      const x = col * spacing;
      const y = row * spacing;
      const planted = plots.some(
        ([px, py, w, h]) => x >= px && x <= px + w && y >= py && y <= py + h,
      );
      if (planted) spots.push([col, row]);
    }
  }
  const count = spots.length;
  const root = new Float32Array(count * 4);
  const lie = new Float32Array(count * 4);
  const vary = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    const [col, row] = spots[i];
    const rand = mulberry(seedOf(col + 9973, row));
    const x = (col + (row & 1) * 0.5 + (rand() - 0.5) * 0.95) * spacing;
    const y = (row + (rand() - 0.5) * 0.95) * spacing;
    // Warp the lookup so cushions are not circles.
    const wx = x + wobble(x / 85, y / 85) * 26 + wobble(x / 27, y / 27) * 9;
    const wy = y + wobble(x / 85 + 40, y / 85) * 26 + wobble(x / 27, y / 27 + 40) * 9;

    let height = 0;
    let sx = 0;
    let sy = 0;
    let hue = 0;
    const bx = Math.floor(wx / CELL);
    const by = Math.floor(wy / CELL);
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        for (const c of cushionsIn(bx + ox, by + oy)) {
          const dx = (wx - c.x) / c.r;
          const dy = (wy - c.y) / c.r;
          const d2 = dx * dx + dy * dy;
          if (d2 >= 1) continue;
          const dome = Math.sqrt(1 - d2);
          const h = c.r * 0.4 * dome;
          if (h > height) {
            height = h;
            const slope = 1 / Math.max(dome, 0.3);
            sx = dx * slope;
            sy = dy * slope;
            hue = c.hue;
          }
        }
      }
    }
    const fine = wobble(x / 15, y / 15);
    root.set([x, y, height + fine * 1.6, 0.78 + rand() * 0.5 + fine * 0.12], i * 4);
    lie.set(
      [sx, sy, rand() * Math.PI * 2, 0.34 + 0.42 * patch(x / 420, y / 420) + hue * 0.8],
      i * 4,
    );
    vary.set([rand(), rand(), Math.min(1, height / 24)], i * 3);
  }
  return { count, root, lie, vary };
}

/** Spore stalks stand in colonies, on the crests of cushions. */
export function settle(bed: Bed) {
  const field = createNoise2D(mulberry(5));
  const root: number[] = [];
  const vary: number[] = [];
  for (let i = 0; i < bed.count; i++) {
    const at = bed.root.subarray(i * 4, i * 4 + 4);
    const colony = bed.vary[i * 3 + 2] > 0.75 && field(at[0] / 130, at[1] / 130) > 0.5;
    if (!colony) continue;
    const rand = mulberry(seedOf(Math.round(at[0] * 8), Math.round(at[1] * 8)));
    if (rand() > 0.035) continue;
    root.push(...at);
    vary.push(rand(), rand(), rand());
  }
  return { root: new Float32Array(root), vary: new Float32Array(vary) };
}

/** A spore stalk: side, height and whether the vertex belongs to the capsule. */
export function stalkMesh(): { position: Float32Array; index: Uint16Array } {
  const position: number[] = [];
  const index: number[] = [];
  const steps = 6;
  for (let i = 0; i <= steps; i++) {
    for (const side of [-1, 1]) position.push(side, i / steps, 0);
    if (i < steps) {
      const b = i * 2;
      index.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    }
  }
  const hub = position.length / 3;
  position.push(0, 0, 1);
  const ring = 12;
  for (let i = 0; i < ring; i++) {
    const a = (i / ring) * Math.PI * 2;
    position.push(Math.cos(a), Math.sin(a), 1);
    index.push(hub, hub + 1 + i, hub + 1 + ((i + 1) % ring));
  }
  return { position: new Float32Array(position), index: new Uint16Array(index) };
}

/**
 * One sprig: many fine leaflets with blunt tips, a low ring and a shorter upright
 * one inside it, no two quite the same length. Few broad pointed leaves read as a
 * cannabis leaf, so keep them many and narrow. Each vertex is x, y, z in sprig
 * units plus its distance along the leaflet; all leaflets share the first one.
 */
export function sprigMesh(): { position: Float32Array; along: Float32Array; index: Uint16Array } {
  const rand = mulberry(41);
  const position: number[] = [0, 0, 0.2];
  const along: number[] = [0];
  const index: number[] = [];
  const ring = (n: number, reach: number, rise: number, tip: number, w: number, turn: number) => {
    for (let i = 0; i < n; i++) {
      const a = turn + ((i + (rand() - 0.5) * 0.5) / n) * Math.PI * 2;
      const [cx, cy] = [Math.cos(a), Math.sin(a)];
      const long = reach * (0.8 + rand() * 0.25);
      const base = position.length / 3;
      const pair = (r: number, side: number, z: number, t: number) => {
        for (const s of [-side, side]) {
          position.push(cx * r - cy * s, cy * r + cx * s, z);
          along.push(t);
        }
      };
      pair(long * 0.6, w, rise, 0.6);
      pair(long, w * 0.55, tip, 1);
      index.push(0, base, base + 1, base, base + 2, base + 1, base + 1, base + 2, base + 3);
    }
  };
  ring(13, 0.95, 0.5, 0.5, 0.066, 0);
  ring(9, 0.6, 0.8, 0.98, 0.068, 0.4);
  return {
    position: new Float32Array(position),
    along: new Float32Array(along),
    index: new Uint16Array(index),
  };
}
