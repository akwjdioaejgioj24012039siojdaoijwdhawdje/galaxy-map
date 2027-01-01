import { describe, expect, it } from 'vitest';
import { craftWay, moonWay, roomy, worldSize, inSky } from './scale';

describe('drawn sizes', () => {
  it('bring worlds closer in size but never change which one is bigger', () => {
    const real = [6.2 / 6371, 11.1 / 6371, 0.273, 0.383, 0.413, 0.532, 1, 3.88, 9.14, 10.97];
    const drawn = real.map(worldSize);
    for (let i = 1; i < drawn.length; i++) expect(drawn[i]).toBeGreaterThan(drawn[i - 1]);
    expect(worldSize(1)).toBe(1);
    expect(worldSize(0.273)).toBeGreaterThan(0.45); // our Moon is easy to see beside the Earth
  });
  it('keep satellites in order, above the ground and inside the path of the Moon', () => {
    const r = [1.03, 1.06, 1.3, 1.31, 4.2, 6.6, 30];
    const d = r.map(craftWay);
    for (let i = 1; i < d.length; i++) expect(d[i]).toBeGreaterThan(d[i - 1]);
    expect(d[1]).toBe(1.06);
    expect(d[5]).toBeLessThan(moonWay(60.3) - worldSize(0.273));
  });
});

describe('roomy', () => {
  it('leaves wide systems alone and spreads crowded ones, in order', () => {
    expect(roomy([5, 8, 12], [0.1, 0.1, 0.3], 1)).toEqual([5, 8, 12]);
    const sizes = [0.1, 0.1, 0.3];
    const out = roomy([2.3, 2.2, 2.35], sizes, 1.4);
    expect(out[1]).toBeLessThan(out[0]);
    expect(out[0]).toBeLessThan(out[2]);
    expect(out[1] - sizes[1]).toBeGreaterThan(1.4);
    expect(out[0] - out[1]).toBeGreaterThan(sizes[0] + sizes[1]);
    expect(out[2] - out[0]).toBeGreaterThan(sizes[0] + sizes[2]);
  });
});

describe('inSky', () => {
  it('leaves small moons as they are and keeps the near ones from filling the sky', () => {
    expect(inSky(0.03, 0.17)).toBe(0.03);
    expect(inSky(1.1, 0.17)).toBeLessThanOrEqual(0.17);
    expect(inSky(0.2, 0.17)).toBeGreaterThan(inSky(0.12, 0.17));
  });
});
