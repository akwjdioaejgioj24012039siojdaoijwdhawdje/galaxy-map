import { describe, expect, it } from 'vitest';
import type { Solid } from '../data/places';
import { styleOf } from './cityStyle';
import { Bricks } from './cityMesh';
import { frontOf, fronts } from './fronts';
import { landmarksAround, RIVERS } from './bridges';
import { dressUp, monuments } from './monuments';

const box = (x: number, z: number, half: number, low: number, top: number, more: Partial<Solid> = {}): Solid =>
  ({ rings: [new Float32Array([x - half, z - half, x + half, z - half, x + half, z + half, x - half, z + half])], low, top, kind: 2, roof: 0, roofHeight: 0, wall: 0, cover: 0, ...more }) as Solid;
const style = styleOf('newyork');

describe('fronts of high buildings', () => {
  it('go to high ones only, and are the same on all parts of one building', () => {
    const [foot, shaft, house] = [box(0, 0, 30, 0, 40), box(4, 0, 14, 40, 160), box(200, 0, 10, 0, 14, { kind: 0 })];
    fronts([foot, shaft, house], style, []);
    expect(foot.face).toBeDefined();
    expect([shaft.face, shaft.kin, shaft.ink]).toEqual([foot.face, foot.kin, foot.ink]);
    expect(house.face).toBeUndefined();
  });
  it('leave landmarks alone and put the machines inside the roof', () => {
    const [own, plain] = [box(0, 0, 20, 0, 90, { face: 3, ink: [1, 2, 3] }), box(300, 0, 20, 0, 90)];
    const more = fronts([own, plain], style, []);
    expect(own.ink).toEqual([1, 2, 3]);
    expect(more.length).toBeGreaterThan(0);
    for (const s of more) {
      expect(s.low).toBeGreaterThanOrEqual(90);
      for (let i = 0; i < s.rings[0].length; i += 2) expect(Math.hypot(s.rings[0][i] - 300, s.rings[0][i + 1])).toBeLessThan(20 * Math.SQRT2);
    }
  });
  it('know all eight kinds and stay in what a byte holds', () => {
    for (let i = 0; i < 400; i++) {
      const f = frontOf(i % 2 > 0, 0.2, (i * 0.618) % 1, (i * 0.381) % 1, style.houses);
      expect(6 + 16 * f.face).toBeLessThanOrEqual(118);
      expect((f.face + 1) * 28).toBeLessThanOrEqual(255);
      expect(f.ink).toHaveLength(3);
    }
  });
});

describe('landmarks', () => {
  for (const id of ['paris', 'rome', 'dubai', 'london', 'giza', 'newyork', 'agra', 'mumbai', 'tokyo', 'hongkong', 'singapore', 'sydney', 'sanfrancisco', 'barcelona'])
    it(`of ${id} have whole corners, also where the map lacks a building`, () => {
      const list: Bricks[] = [];
      const lone = (): Bricks => (list.push(new Bricks()), list[list.length - 1]);
      const solids: Solid[] = [];
      dressUp(id, solids);
      const more = [...monuments(id, lone(), solids, () => 3), ...landmarksAround(id, lone, () => 3)];
      for (const s of more) expect(s.top).toBeGreaterThan(s.low);
      for (const b of list) if (b.size) {
        const g = b.geometry();
        expect(Array.from(g.getAttribute('position').array).every(Number.isFinite)).toBe(true);
      }
    });
  it('let a river run on without jumps', () => {
    const r = RIVERS.london!;
    for (let i = 1; i < r.length; i++) if (!(r[i - 1][0] < 0 && r[i][0] > 0)) expect(Math.hypot(r[i][0] - r[i - 1][0], r[i][1] - r[i - 1][1])).toBeLessThan(1700);
  });
});
