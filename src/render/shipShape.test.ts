import { describe, expect, it } from 'vitest';
import { bevel, canopy, subdivide } from './ship';
import { squares } from './terrain';

describe('ship parts', () => {
  it('rounds corners without growing the outline', () => {
    const b = bevel([[-1, -1], [1, -1], [1, 1], [-1, 1]]);
    expect(b).toHaveLength(16);
    expect(Math.max(...b.flat().map(Math.abs))).toBeLessThanOrEqual(1);
    expect(Math.max(...b.map(([x, y]) => Math.hypot(x, y)))).toBeLessThan(1.4);
  });

  it('adds slices along a curve that keeps the given ones and never swings past them', () => {
    const given = [1, 2, 2, 0.5].map((h, i) => ({ at: i, mid: [0, 0] as [number, number], half: [h, h] as [number, number] }));
    const s = subdivide(given, 4);
    expect(s).toHaveLength(13);
    expect([0, 4, 8, 12].map((i) => s[i].half[0])).toEqual([1, 2, 2, 0.5]);
    expect(Math.max(...s.map((x) => x.half[0]))).toBeLessThanOrEqual(2);
  });

  it('has a canopy whose outside faces out', () => {
    const p = canopy().toNonIndexed().getAttribute('position');
    let volume = 0;
    for (let i = 0; i < p.count; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => [p.getX(i + k), p.getY(i + k), p.getZ(i + k)]);
      volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
    }
    expect(volume).toBeGreaterThan(0.1);
  });
});

describe('ground triangles', () => {
  it('split each square along the diagonal that bends less', () => {
    const w = 35; // corners of a tile with its skirt
    const ridge = Float32Array.from({ length: w * w }, (_, i) => -Math.abs((i % w) - Math.floor(i / w))); // along x = z
    const all = squares(ridge);
    expect(all).toHaveLength(34 * 34 * 6);
    const t = all.slice((5 * 34 + 5) * 6);
    const corner = 5 * w + 5;
    // in a square on the ridge both triangles hold the two corners on it
    expect([0, 1].every((k) => [...t.slice(k * 3, k * 3 + 3)].filter((i) => i === corner || i === corner + w + 1).length === 2)).toBe(true);
  });
});
