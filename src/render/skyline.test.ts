import { describe, expect, it } from 'vitest';
import { blocks, towers } from './skyline';
import { BLOCK, flats, bigness, turn, type Quarter } from './townHouses';

const style = { tall: 1, houses: [[200, 190, 180], [150, 140, 130]] } as never;
const land = { height: () => 20, sea: 0, seen: null };
const town: Quarter = { x: 4000, z: -2500, radius: 5000, own: 0.37, people: 9000, town: {} as never };
const all = (q: Quarter, l = land): Float32Array => {
  const g = towers(q, l, style);
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};

describe('the towns on the horizon', () => {
  it('show their highest buildings first, inside the town', () => {
    const t = all(town);
    expect(t.length / 12).toBeGreaterThan(50);
    for (let i = 12; i < t.length; i += 12) {
      expect(t[i + 5]).toBeLessThanOrEqual(t[i - 7]);
      expect(Math.hypot(t[i] - town.x, t[i + 2] - town.z)).toBeLessThan(town.radius);
    }
  });
  it('put them where the detailed houses will stand', () => {
    const t = all(town);
    const [c, s] = turn(town.own);
    const [x, z] = [t[0], t[2]];
    const [u, v] = [c * x - s * z, s * x + c * z];
    const [bi, bj] = [Math.floor(u / BLOCK[0]), Math.floor(v / BLOCK[1])];
    const centre = 1 - Math.hypot(x - town.x, z - town.z) / town.radius;
    const near = flats(bi, bj, bigness(town), centre, style);
    expect(near.some((f) => Math.hypot(f.u - u, f.v - v) < 0.01 && Math.abs(f.h - t[5]) < 2)).toBe(true);
  });
  it('leave the sea empty', () => {
    expect(all(town, { ...land, height: () => -3 }).length).toBe(0);
    expect(blocks(town, 2, -6, { ...land, height: () => -3 }, style, 0)).toEqual([]);
  });
  it('fit every piece into its share of the buffer', () => {
    for (let i = -8; i < 8; i++) for (let j = -8; j < 8; j++) expect(blocks({ ...town, x: 0, z: 0 }, i, j, land, style, 0).length / 12).toBeLessThanOrEqual(72);
  });
});
