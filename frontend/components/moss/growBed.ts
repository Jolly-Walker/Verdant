import { createNoise2D } from 'simplex-noise';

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

/**
 * Scatter sprigs over domed cushions. Real cushion moss grows as overlapping
 * domes with dark creases between them; that large form is what reads as moss
 * from a distance, the leaves only confirm it up close.
 */
export function growBed(width: number, height: number, spacing = 7.4): Bed {
  const rand = mulberry(7);
  const wobble = createNoise2D(mulberry(11));
  const patch = createNoise2D(mulberry(23));

  const pad = 60;
  const cushions: Cushion[] = [];
  const cell = 150;
  const buckets = new Map<string, Cushion[]>();
  const put = (c: Cushion) => {
    cushions.push(c);
    const key = `${Math.floor(c.x / cell)}:${Math.floor(c.y / cell)}`;
    const list = buckets.get(key);
    if (list) list.push(c);
    else buckets.set(key, [c]);
  };
  // Few large, many small: the small ones fill in around the big ones.
  const area = (width + pad * 2) * (height + pad * 2);
  const sow = (per: number, min: number, max: number) => {
    for (let i = 0; i < area / per; i++) {
      const x = -pad + rand() * (width + pad * 2);
      const y = -pad + rand() * (height + pad * 2);
      put({
        x,
        y,
        r: min + rand() * (max - min),
        hue: (rand() - 0.5) * 0.34,
      });
    }
  };
  sow(11000, 70, 125);
  sow(4200, 34, 62);

  const cols = Math.ceil((width + pad * 2) / spacing);
  const rows = Math.ceil((height + pad * 2) / spacing);
  const count = cols * rows;
  const root = new Float32Array(count * 4);
  const lie = new Float32Array(count * 4);
  const vary = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    const cx = i % cols;
    const cy = Math.floor(i / cols);
    const x = -pad + (cx + (cy % 2) * 0.5 + (rand() - 0.5) * 0.95) * spacing;
    const y = -pad + (cy + (rand() - 0.5) * 0.95) * spacing;
    // Warp the lookup so cushions are not circles.
    const wx = x + wobble(x / 85, y / 85) * 26 + wobble(x / 27, y / 27) * 9;
    const wy = y + wobble(x / 85 + 40, y / 85) * 26 + wobble(x / 27, y / 27 + 40) * 9;

    let top = 0;
    let sx = 0;
    let sy = 0;
    let hue = 0;
    const bx = Math.floor(wx / cell);
    const by = Math.floor(wy / cell);
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        for (const c of buckets.get(`${bx + ox}:${by + oy}`) ?? []) {
          const dx = (wx - c.x) / c.r;
          const dy = (wy - c.y) / c.r;
          const d2 = dx * dx + dy * dy;
          if (d2 >= 1) continue;
          const dome = Math.sqrt(1 - d2);
          const h = c.r * 0.4 * dome;
          if (h > top) {
            top = h;
            const slope = 1 / Math.max(dome, 0.3);
            sx = dx * slope;
            sy = dy * slope;
            hue = c.hue;
          }
        }
      }
    }
    const fine = wobble(x / 15, y / 15);
    root.set([x, y, top + fine * 1.6, 0.78 + rand() * 0.5 + fine * 0.12], i * 4);
    lie.set([sx, sy, rand() * Math.PI * 2, 0.5 + 0.55 * patch(x / 420, y / 420) + hue], i * 4);
    vary.set([rand(), rand(), Math.min(1, top / 24)], i * 3);
  }
  return { count, root, lie, vary };
}

/** Spore stalks stand in colonies, on the crests of cushions. */
export function settle(bed: Bed) {
  const rand = mulberry(41);
  const field = createNoise2D(mulberry(5));
  const root: number[] = [];
  const vary: number[] = [];
  for (let i = 0; i < bed.count; i++) {
    const at = bed.root.subarray(i * 4, i * 4 + 4);
    const colony = bed.vary[i * 3 + 2] > 0.75 && field(at[0] / 130, at[1] / 130) > 0.5;
    if (!colony || rand() > 0.16) continue;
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
 * One sprig: a low whorl of splayed leaves with a smaller upright whorl inside.
 * Each vertex is x, y, z in sprig units plus its distance along the leaf.
 */
export function sprigMesh(): { position: Float32Array; along: Float32Array; index: Uint16Array } {
  const position: number[] = [];
  const along: number[] = [];
  const index: number[] = [];
  const whorl = (n: number, reach: number, rise: number, tip: number, w: number, turn: number) => {
    for (let i = 0; i < n; i++) {
      const a = turn + (i / n) * Math.PI * 2;
      const [cx, cy] = [Math.cos(a), Math.sin(a)];
      const base = position.length / 3;
      const point = (r: number, side: number, z: number, t: number) => {
        position.push(cx * r - cy * side, cy * r + cx * side, z);
        along.push(t);
      };
      point(0.02, -w * 0.5, rise * 0.25, 0);
      point(0.02, w * 0.5, rise * 0.25, 0);
      point(reach * 0.5, -w, rise, 0.55);
      point(reach * 0.5, w, rise, 0.55);
      point(reach, 0, tip, 1);
      index.push(
        base,
        base + 1,
        base + 2,
        base + 1,
        base + 3,
        base + 2,
        base + 2,
        base + 3,
        base + 4,
      );
    }
  };
  whorl(7, 1.0, 0.55, 0.5, 0.13, 0);
  whorl(5, 0.62, 0.85, 1.05, 0.11, 0.4);
  return {
    position: new Float32Array(position),
    along: new Float32Array(along),
    index: new Uint16Array(index),
  };
}
