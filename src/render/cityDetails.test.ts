import { describe, expect, it } from 'vitest';
import type { Solid } from '../data/places';
import { crest, dress } from './cityDetails';
import { Bricks, raise } from './cityMesh';
import { styleOf } from './cityStyle';

const style = styleOf('barcelona');
const box = (half: number, top: number, more: Partial<Solid> = {}): Solid =>
  ({ rings: [new Float32Array([-half, -half, half, -half, half, half, -half, half])], low: 0, top, kind: 0, roof: 0, roofHeight: 0, wall: 0, cover: 0, ...more }) as Solid;
const house = (s: Solid) => raise(new Bricks(), s, 0, 0, [], () => [150, 140, 130], style);
const size = (b: Bricks): number => b.size / 3;

describe('what stands on roofs', () => {
  it('is on every flat house, also where the map names a roof that is not drawn', () => {
    for (const s of [box(8, 20), box(20, 24), box(9, 18, { roof: 3, roofHeight: 2, rings: [new Float32Array([-9, -9, 9, -9, 12, 0, 9, 9, -9, 9])] })]) {
      const h = house(s);
      const b = new Bricks();
      crest(b, h, style);
      expect(h.roof).toBe(0);
      const g = b.geometry();
      expect(g.boundingSphere!.radius).toBeGreaterThan(5);
      g.computeBoundingBox();
      expect(g.boundingBox!.max.y).toBeGreaterThan(h.eaves + 2); // the head of the stairs at least
    }
  });
  it('costs far less than all the rest, so that it can go on many more houses', () => {
    const [few, many] = [new Bricks(), new Bricks()];
    const h = house(box(10, 22));
    crest(few, h, style);
    dress(many, h, style, () => true);
    expect(size(few)).toBeLessThan(700);
    expect(size(many)).toBeGreaterThan(size(few) * 3);
  });
  it('is the same every time', () => {
    const [a, b] = [new Bricks(), new Bricks()];
    for (const q of [a, b]) crest(q, house(box(14, 21)), style);
    expect([...a.geometry().getAttribute('position').array]).toEqual([...b.geometry().getAttribute('position').array]);
  });
});
