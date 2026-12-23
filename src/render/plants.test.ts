import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../gen/rng';
import { plantColours, plantKinds } from './plants';
import { LOW, plantShape, TALL } from './plantShapes';

describe('plants', () => {
  it('builds every kind without broken numbers, standing on the ground', () => {
    const [c] = plantColours([0.2, 0.4, 0.1], 7, false);
    for (const kind of [...TALL, ...LOW])
      for (const seed of [1, 2, 3]) {
        const g = plantShape(kind, c, mulberry32(seed));
        const p = g.getAttribute('position').array as Float32Array;
        expect([...p, ...(g.getAttribute('normal').array as Float32Array), ...(g.getAttribute('aColor').array as Float32Array)].every(Number.isFinite), kind).toBe(true);
        g.computeBoundingBox();
        const { min, max } = g.boundingBox!;
        expect(min.y, kind).toBeLessThan(0.05);
        expect(max.y, kind).toBeGreaterThan(0.2);
        expect(max.y, kind).toBeLessThan(20);
        expect(Math.max(...(g.index!.array as Uint16Array))).toBeLessThan(p.length / 3);
      }
  });
  it('gives a world the same two tall and two low kinds every time', () => {
    for (let seed = 0; seed < 40; seed++) {
      const k = plantKinds(seed, false);
      expect(plantKinds(seed, false)).toEqual(k);
      expect(k.slice(0, 2).every((x) => TALL.includes(x)) && k[0] !== k[1]).toBe(true);
      expect(k.slice(2).every((x) => LOW.includes(x)) && k[2] !== k[3]).toBe(true);
    }
  });
});
