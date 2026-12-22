import { describe, expect, it } from 'vitest';
import {
  type Box,
  bankPlants,
  canvasFor,
  clearingFrom,
  edgePlants,
  type Lay,
  mixLay,
  NARROW,
  pickTier,
  runOff,
  type Side,
  stepDown,
  trailBetween,
} from '../geometry';

const W = 1440;
const H = 900;
const right = (b: Box) => b[0] + b[2];
const bottom = (b: Box) => b[1] + b[3];
const none: ReadonlySet<Side> = new Set();
const spec = (over: Partial<Parameters<typeof clearingFrom>[0]> = {}) => ({
  key: 'c',
  box: [600, 100, 500, 400] as Box,
  radius: 74,
  wet: true,
  bleed: none,
  bank: {},
  ...over,
});

describe('planting', () => {
  it('reaches in from a planted side by its depth and runs off everywhere else', () => {
    const [strip] = edgePlants({ bottom: 190 }, W, H);
    expect(strip.box[1]).toBe(H - 190);
    expect(bottom(strip.box)).toBeGreaterThan(H);
    expect(strip.box[0]).toBeLessThan(0);
    expect(right(strip.box)).toBeGreaterThan(W);
  });

  it('centres a dome on a corner', () => {
    const [dome] = edgePlants({ 'bottom right': 260 }, W, H);
    expect(dome).toMatchObject({ box: [W - 260, H - 260, 520, 520], radius: 260 });
  });

  it('shrinks a corner with the page, down to a phone', () => {
    const reach = (width: number) => edgePlants({ 'bottom right': 260 }, width, H)[0].radius;
    expect(reach(1920)).toBe(260);
    expect(reach(1080)).toBeCloseTo(195);
    expect(reach(375)).toBeCloseTo(156);
  });

  it('plants nothing for an empty planting or a zero depth', () => {
    expect(edgePlants({}, W, H)).toEqual([]);
    expect(edgePlants({ top: 0, 'top left': 0 }, W, H)).toEqual([]);
  });

  it('carries less moss on a phone, least of all at the sides', () => {
    const [side] = edgePlants({ left: 100 }, NARROW - 1, H);
    const [foot] = edgePlants({ bottom: 100 }, NARROW - 1, H);
    expect(right(side.box)).toBeCloseTo(30);
    expect(foot.box[1]).toBeCloseTo(H - 60);
  });

  it('banks moss outside the side of a clearing, starting under it', () => {
    const clearing = clearingFrom(spec({ bank: { left: 104 } }), W, H);
    const [bank] = bankPlants(clearing, { left: 104 }, W);
    expect(bank.box[0]).toBe(600 - 104);
    expect(right(bank.box)).toBeGreaterThan(600);
  });

  it('puts a dome on the corner of the element, not of the ground that bleeds past it', () => {
    const bank = { 'bottom right': 200 };
    const clearing = clearingFrom(spec({ bleed: new Set<Side>(['right']), bank }), W, H);
    expect(right(clearing.box)).toBeGreaterThan(W);
    expect(clearing.dome).toEqual([1100, 500, 200]);
    expect(bankPlants(clearing, bank, W)).toHaveLength(1);
  });
});

describe('clearings', () => {
  it('pushes only the named sides past the edge', () => {
    const box = runOff([600, 100, 500, 400], new Set<Side>(['top', 'right']), W, H);
    expect(box[0]).toBe(600);
    expect(bottom(box)).toBe(500);
    expect(box[1]).toBeLessThan(0);
    expect(right(box)).toBeGreaterThan(W);
  });

  it('runs off both sides on a phone whatever was asked', () => {
    const { box } = clearingFrom(spec({ box: [20, 100, 335, 200] }), 375, H);
    expect(box[0]).toBeLessThan(0);
    expect(right(box)).toBeGreaterThan(375);
  });

  it('never rounds a corner by more than half the box', () => {
    expect(clearingFrom(spec({ box: [0, 0, 700, 60] }), W, H).radius).toBe(30);
  });
});

describe('trailBetween', () => {
  const row: Box = [28, 300, 520, 58];
  const detail: Box = [650, 0, 790, 760];

  it('leaves a row level and ends inside the clearing', () => {
    const t = trailBetween('t', row, detail, true);
    expect(t.a[1]).toBe(329);
    expect(t.b[1]).toBe(329);
    expect(t.b[0]).toBeGreaterThan(detail[0]);
    expect(t.tread.slice(1)).toEqual([300, 546, 58]);
  });

  it('arrives clear of the corners when the row stands beyond the clearing', () => {
    const t = trailBetween('t', [28, 860, 520, 58], detail, true);
    expect(t.b[1]).toBe(760 - 70);
  });

  it('opens from inside a clearing and treads nothing extra', () => {
    const t = trailBetween('t', [0, 0, 300, 200], [500, 0, 300, 200], false);
    expect(t.a[0]).toBeLessThan(300);
    expect(t.b[0]).toBeGreaterThan(500);
    expect(t.tread[2]).toBe(0);
  });

  it('runs down the page between stacked steps, and back up', () => {
    const above: Box = [0, 0, 375, 150];
    const below: Box = [0, 300, 375, 150];
    const down = trailBetween('t', above, below, false);
    expect(down.a[0]).toBe(down.b[0]);
    expect(down.b[1]).toBeGreaterThan(down.a[1]);
    const up = trailBetween('t', below, above, false);
    expect(up.b[1]).toBeLessThan(up.a[1]);
  });
});

describe('mixLay', () => {
  const lay = (over: Partial<Lay>): Lay => ({
    plants: [],
    clearings: [],
    trails: [],
    meter: { box: [0, 0, 0, 0], to: 0 },
    ...over,
  });
  const trail = (key: string) => trailBetween(key, [0, 0, 100, 60], [300, 0, 300, 300], true);

  it('ends exactly on the new lay', () => {
    const to = lay({ clearings: [clearingFrom(spec(), W, H)], trails: [trail('b')] });
    const done = mixLay(lay({ trails: [trail('a')] }), to, 1);
    expect(done).toEqual(to);
  });

  it('grows the old trail back while the new one opens', () => {
    const half = mixLay(lay({ trails: [trail('a')] }), lay({ trails: [trail('b')] }), 0.5);
    expect(half.trails.map((t) => [t.key, t.open])).toEqual([
      ['b', 0.5],
      ['a', 0.5],
    ]);
  });

  it('drops a closed trail even when the spring overshoots', () => {
    const past = mixLay(lay({ trails: [trail('a')] }), lay({ trails: [trail('b')] }), 1.1);
    expect(past.trails.map((t) => t.key)).toEqual(['b']);
  });

  it('opens a new clearing from its middle', () => {
    const start = mixLay(lay({}), lay({ clearings: [clearingFrom(spec(), W, H)] }), 0);
    expect(start.clearings[0].box).toEqual([850, 300, 0, 0]);
  });

  it('grows an arriving meter in place instead of sliding it in', () => {
    const to = lay({ meter: { box: [700, 400, 300, 48], to: 0.4 } });
    expect(mixLay(lay({}), to, 0.5).meter).toEqual({ box: [700, 400, 300, 48], to: 0.2 });
  });
});

describe('what a device is asked to draw', () => {
  it.each([
    [{}, 'full'],
    [{ cores: 8, memoryGb: 8 }, 'full'],
    [{ cores: 4, memoryGb: 8 }, 'lite'],
    [{ cores: 8, memoryGb: 4 }, 'lite'],
    [{ cores: 2 }, 'flat'],
    [{ memoryGb: 2 }, 'flat'],
    [{ cores: 16, saveData: true }, 'flat'],
  ])('%o gets %s', (device, tier) => {
    expect(pickTier(device)).toBe(tier);
  });

  it('steps down only on sustained slow frames', () => {
    const slow = Array(20).fill(80);
    expect(stepDown('full', slow)).toBe('lite');
    expect(stepDown('lite', slow)).toBe('flat');
    expect(stepDown('flat', slow)).toBeNull();
    expect(stepDown('full', Array(20).fill(16))).toBeNull();
    expect(stepDown('full', slow.slice(0, 5))).toBeNull();
    expect(stepDown('full', [...Array(20).fill(16), 4000, 4000])).toBeNull();
  });

  it('caps the canvas of a long page and of a dense screen', () => {
    const usual = canvasFor(1440, 900, 2, 'full');
    expect(usual).toMatchObject({ height: 900, dpr: 2, cut: false });
    const long = canvasFor(1440, 9000, 2, 'full');
    expect(long.cut).toBe(true);
    expect(long.width * long.height * long.dpr ** 2).toBeLessThanOrEqual(9_000_001);
    expect(canvasFor(1440, 900, 3, 'lite').dpr).toBe(1.5);
  });
});
