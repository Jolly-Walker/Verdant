/** Where moss is planted and where the ground is kept clear, as plain numbers. No DOM, no WebGL. */

/** Pixels from the ground's top left corner. */
export type Box = readonly [x: number, y: number, w: number, h: number];
export type Side = 'top' | 'right' | 'bottom' | 'left';
type Dome = readonly [x: number, y: number, radius: number];
export type Corner = 'top left' | 'top right' | 'bottom left' | 'bottom right';

/** Uniform array sizes. A lay that asks for more keeps the first ones. */
export const MAX_PLANTS = 8;
export const MAX_CLEARINGS = 8;
export const MAX_TRAILS = 8;

/** Below this ground width a clearing always runs off both sides. */
export const NARROW = 640;
const RUN_OFF = 240;
const NO_BOX: Box = [0, 0, 0, 0];

/** How deep moss grows in from a side, or how far it reaches from a corner, in px. */
export type Planting = Partial<Record<Side | Corner, number>>;

/** Where moss grows, as long as nothing clears it. */
export interface Plant {
  key: string;
  box: Box;
  radius: number;
}

export interface ClearingShape {
  key: string;
  box: Box;
  radius: number;
  /** A hollow with wet ground, or open fern floor. */
  wet: boolean;
  /** A dome of moss bulging into one corner. Radius 0 for none. */
  dome: Dome;
}

export interface Trail {
  key: string;
  a: readonly [x: number, y: number];
  b: readonly [x: number, y: number];
  /** Half the trodden width, in px. */
  half: number;
  /** The element the trail leaves from, also trodden wet. Zero width for none. */
  tread: Box;
  /** How far it is trodden, 0 to 1. */
  open: number;
}

export interface Meter {
  box: Box;
  /** Where the growth stops, 0 to 1 across the box. */
  to: number;
}

export interface Lay {
  plants: readonly Plant[];
  clearings: readonly ClearingShape[];
  trails: readonly Trail[];
  meter: Meter;
}

export const BARE_METER: Meter = { box: NO_BOX, to: 0 };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const mixBox = (a: Box, b: Box, t: number): Box => [
  lerp(a[0], b[0], t),
  lerp(a[1], b[1], t),
  lerp(a[2], b[2], t),
  lerp(a[3], b[3], t),
];

/** Push the named sides of `box` past the edge of the ground, so no moss shows there. */
export function runOff(box: Box, sides: ReadonlySet<Side>, width: number, height: number): Box {
  const left = sides.has('left') ? -RUN_OFF : box[0];
  const top = sides.has('top') ? -RUN_OFF : box[1];
  const right = sides.has('right') ? width + RUN_OFF : box[0] + box[2];
  const bottom = sides.has('bottom') ? height + RUN_OFF : box[1] + box[3];
  return [left, top, right - left, bottom - top];
}

const SIDES: readonly Side[] = ['top', 'right', 'bottom', 'left'];
const CORNERS: readonly Corner[] = ['top left', 'top right', 'bottom left', 'bottom right'];

/** Plantings are given for a page this wide. */
const DESIGNED_AT = 1440;

/**
 * Corners reach across the content, so they shrink with the page. On a phone the
 * sides carry little moss as well, or the content has nowhere to go.
 */
function scaleFor(at: Side | Corner, width: number) {
  if (at.includes(' ')) return clamp(width / DESIGNED_AT, 0.6, 1);
  if (width >= NARROW) return 1;
  return at === 'left' || at === 'right' ? 0.3 : 0.6;
}

/**
 * A strip over each planted side of `box`. `reach` says how far a strip goes
 * inside the box, outside it, and past its ends.
 */
function strips(
  key: string,
  [x, y, w, h]: Box,
  planting: Planting,
  width: number,
  reach: (depth: number) => [inside: number, outside: number, past: number],
): Plant[] {
  return SIDES.flatMap((side) => {
    const depth = (planting[side] ?? 0) * scaleFor(side, width);
    if (depth <= 0) return [];
    const [inside, outside, past] = reach(depth);
    const thick = inside + outside;
    const boxes: Record<Side, Box> = {
      top: [x - past, y - outside, w + past * 2, thick],
      bottom: [x - past, y + h - inside, w + past * 2, thick],
      left: [x - outside, y - past, thick, h + past * 2],
      right: [x + w - inside, y - past, thick, h + past * 2],
    };
    return [{ key: `${key} ${side}`, box: boxes[side], radius: Math.min(depth / 2, 40) }];
  });
}

/** A round cushion centred on each planted corner of `box`. */
function domes([x, y, w, h]: Box, planting: Planting, width: number): Dome[] {
  return CORNERS.flatMap((corner): Dome[] => {
    const radius = (planting[corner] ?? 0) * scaleFor(corner, width);
    if (radius <= 0) return [];
    return [
      [corner.endsWith('right') ? x + w : x, corner.startsWith('bottom') ? y + h : y, radius],
    ];
  });
}

const domePlant = (key: string, [x, y, r]: Dome): Plant => ({
  key: `${key} ${x} ${y}`,
  box: [x - r, y - r, r * 2, r * 2],
  radius: r,
});

/** Moss growing in from the edges and corners of the whole ground. */
export function edgePlants(planting: Planting, width: number, height: number): Plant[] {
  const page: Box = [0, 0, width, height];
  return [
    ...strips('edge', page, planting, width, (depth) => [depth, RUN_OFF, RUN_OFF]),
    ...domes(page, planting, width).map((dome) => domePlant('edge', dome)),
  ];
}

/**
 * Moss banked up against a clearing. Along a side it starts under the clearing,
 * which cuts it. From a corner it bulges into the clearing as well.
 */
export function bankPlants(clearing: ClearingShape, bank: Planting, width: number): Plant[] {
  return [
    ...strips(clearing.key, clearing.box, bank, width, (depth) => [60, depth, 0]),
    ...(clearing.dome[2] > 0 ? [domePlant(clearing.key, clearing.dome)] : []),
  ];
}

export interface ClearingSpec extends Omit<ClearingShape, 'dome'> {
  bleed: ReadonlySet<Side>;
  bank: Planting;
}

export function clearingFrom(spec: ClearingSpec, width: number, height: number): ClearingShape {
  const sides = new Set(spec.bleed);
  if (width < NARROW) sides.add('left').add('right');
  const box = runOff(spec.box, sides, width, height);
  return {
    key: spec.key,
    box,
    radius: Math.min(spec.radius, box[2] / 2, box[3] / 2),
    wet: spec.wet,
    // On the element's own corner, even where the ground runs on past it.
    dome: domes(spec.box, spec.bank, width)[0] ?? [0, 0, 0],
  };
}

/**
 * The straight trail from one box to another: across whichever gap is wider,
 * leaving from the middle of `from` and arriving inside `to`, clear of its corners.
 */
export function trailBetween(key: string, from: Box, to: Box, tread: boolean): Trail {
  const gapX = Math.max(to[0] - (from[0] + from[2]), from[0] - (to[0] + to[2]));
  const gapY = Math.max(to[1] - (from[1] + from[3]), from[1] - (to[1] + to[3]));
  // The axis the trail runs along, and the one it crosses.
  const [run, cross] = gapX >= gapY ? ([0, 1] as const) : ([1, 0] as const);
  const mid = (b: Box, i: 0 | 1) => b[i] + b[i + 2] / 2;
  const ahead = Math.sign(mid(to, run) - mid(from, run)) || 1;
  const face = (b: Box, dir: number) => (dir > 0 ? b[run] + b[run + 2] : b[run]);
  const inside = (b: Box) => Math.min(50, b[run + 2] / 2);
  const margin = Math.min(70, to[cross + 2] / 2);

  const a: [number, number] = [0, 0];
  a[run] = face(from, ahead) + ahead * (tread ? 20 : -inside(from));
  a[cross] = mid(from, cross);
  const b: [number, number] = [0, 0];
  b[run] = face(to, -ahead) + ahead * inside(to);
  b[cross] = clamp(a[cross], to[cross] + margin, to[cross] + to[cross + 2] - margin);

  let treadBox = NO_BOX;
  if (tread) {
    const [x, y, w, h] = from;
    if (run === 0) treadBox = [ahead > 0 ? x : x - 26, y, w + 26, h];
    else treadBox = [x, ahead > 0 ? y : y - 26, w, h + 26];
  }
  return {
    key,
    a,
    b,
    half: tread ? Math.min(from[cross + 2] / 2, 34) : 30,
    tread: treadBox,
    open: 1,
  };
}

/** Shapes that stay move; a new one opens from its middle; one that is gone is gone. */
function mixShapes<T extends { key: string; box: Box }>(
  from: readonly T[],
  to: readonly T[],
  t: number,
) {
  const before = new Map(from.map((s) => [s.key, s.box]));
  return to.map((s): T => {
    const [x, y, w, h] = s.box;
    const start = before.get(s.key) ?? ([x + w / 2, y + h / 2, 0, 0] as const);
    return { ...s, box: mixBox(start, s.box, t) };
  });
}

/** The ground at `t` of the way from one lay to the next. */
export function mixLay(from: Lay, to: Lay, t: number): Lay {
  const plants = mixShapes(from.plants, to.plants, t);
  const clearings = mixShapes(from.clearings, to.clearings, t);

  const wasTrod = new Map(from.trails.map((s) => [s.key, s]));
  const staying = new Set(to.trails.map((s) => s.key));
  const opening = to.trails.map((s) => ({ ...s, open: lerp(wasTrod.get(s.key)?.open ?? 0, 1, t) }));
  // A trail nobody walks any more grows back over.
  const closing = from.trails
    .filter((s) => !staying.has(s.key))
    .map((s) => ({ ...s, open: Math.max(0, s.open * (1 - t)) }))
    .filter((s) => s.open > 0);

  // A meter that is arriving grows from its bare end instead of sliding in.
  const arriving = from.meter.box[2] === 0 || to.meter.box[2] === 0;
  const meter = {
    box: arriving ? to.meter.box : mixBox(from.meter.box, to.meter.box, t),
    to: lerp(arriving ? 0 : from.meter.to, to.meter.to, t),
  };
  return { plants, clearings, trails: [...opening, ...closing], meter };
}

/** How much moss a device is asked to draw. `flat` draws none. */
export type Tier = 'full' | 'lite' | 'flat';

export function pickTier(device: { cores?: number; memoryGb?: number; saveData?: boolean }): Tier {
  const { cores = 8, memoryGb = 8, saveData = false } = device;
  if (saveData || cores <= 2 || memoryGb <= 2) return 'flat';
  if (cores <= 4 || memoryGb <= 4) return 'lite';
  return 'full';
}

/** One step down once the moss has shown it cannot keep up. `null` while it can. */
export function stepDown(tier: Tier, frameMs: readonly number[]): Tier | null {
  // A long gap is a hidden tab or a stall elsewhere, not the cost of moss.
  const frames = frameMs.filter((ms) => ms < 1000).sort((a, b) => a - b);
  if (tier === 'flat' || frames.length < 8) return null;
  if (frames[frames.length >> 1] <= 45) return null;
  return tier === 'full' ? 'lite' : 'flat';
}

/** Past `MAX_PIXELS` a page gets a softer canvas, and only past this is it cut short. */
const MAX_AREA = 7_200_000;
const MAX_PIXELS = 9_000_000;

/**
 * The canvas for a ground of this size. A very long page has moss only down to
 * `height`. `rough` is how far the edge of the moss wanders, calmer when narrow.
 */
export function canvasFor(width: number, height: number, ratio: number, tier: Tier) {
  const tall = Math.min(height, Math.floor(MAX_AREA / Math.max(width, 1)));
  const cap = tier === 'lite' ? 1.5 : 2;
  const dpr = Math.min(ratio, cap, Math.sqrt(MAX_PIXELS / Math.max(width * tall, 1)));
  return { width, height: tall, dpr, cut: tall < height, rough: width < NARROW ? 0.55 : 1 };
}
