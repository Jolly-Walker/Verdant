import { describe, expect, it } from 'vitest';
import type { Box } from '../geometry';
import { type Bed, growBed, sprigMesh } from '../growBed';

const PLOT: Box = [0, 700, 600, 200];
const roots = (bed: Bed) =>
  new Set(
    Array.from({ length: bed.count }, (_, i) =>
      Array.from(bed.root.subarray(i * 4, i * 4 + 4)).join(),
    ),
  );

describe('growBed', () => {
  it('grows the same moss every time', () => {
    expect(growBed([PLOT])).toEqual(growBed([PLOT]));
  });

  it('adds to the moss when more is planted and never moves what stands', () => {
    const before = roots(growBed([PLOT]));
    const after = roots(growBed([PLOT, [600, 0, 200, 900]]));
    expect(after.size).toBeGreaterThan(before.size);
    for (const sprig of before) expect(after.has(sprig)).toBe(true);
  });

  it('keeps to its plot', () => {
    const bed = growBed([PLOT]);
    for (let i = 0; i < bed.count; i++) {
      expect(bed.root[i * 4]).toBeGreaterThan(PLOT[0] - 15);
      expect(bed.root[i * 4 + 1]).toBeGreaterThan(PLOT[1] - 15);
    }
  });

  it('grows nothing where nothing is planted, and less at a wider pitch', () => {
    expect(growBed([]).count).toBe(0);
    expect(growBed([PLOT], 11).count).toBeLessThan(growBed([PLOT]).count / 2 + 50);
  });
});

it('gives a sprig many narrow leaflets, so that it does not read as one broad leaf', () => {
  const { position, along } = sprigMesh();
  const tips = [...along.keys()].filter((i) => along[i] === 1);
  expect(tips.length / 2).toBeGreaterThanOrEqual(20);
  for (let i = 0; i < tips.length; i += 2) {
    const [a, b] = [tips[i] * 3, tips[i + 1] * 3];
    const width = Math.hypot(position[a] - position[b], position[a + 1] - position[b + 1]);
    expect(width).toBeLessThan(0.08);
  }
});
