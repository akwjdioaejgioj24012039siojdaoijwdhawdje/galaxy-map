import { describe, expect, it } from 'vitest';
import type { Solid } from '../data/places';
import { TALL, TALL_HALF, grounded, spread, tallPicture, tops } from './tall';

const box = (x: number, z: number, half: number, low: number, top: number, more: Partial<Solid> = {}): Solid =>
  ({ rings: [new Float32Array([x - half, z - half, x + half, z - half, x + half, z + half, x - half, z + half])], low, top, kind: 2, roof: 0, roofHeight: 0, wall: 0, cover: 0, ...more }) as Solid;
const at = (x: number, z: number): number => Math.floor(((z + TALL_HALF) / (2 * TALL_HALF)) * TALL) * TALL + Math.floor(((x + TALL_HALF) / (2 * TALL_HALF)) * TALL);

describe('how tall a place is', () => {
  it('keeps the highest top at each spot and nothing outside', () => {
    const t = tops([box(100, -200, 30, 0, 80), box(100, -200, 12, 80, 120)]);
    expect([t[at(100, -200)], t[at(122, -200)], t[at(160, -200)]]).toEqual([120, 80, 0]);
  });
  it('spreads without losing anything', () => {
    const t = tops([box(0, 0, 40, 0, 50)]);
    const s = spread(t, 5);
    const sum = (a: Float32Array): number => a.reduce((p, q) => p + q, 0);
    expect(sum(s) / sum(t)).toBeCloseTo(1, 3);
    expect(s[at(60, 0)]).toBeGreaterThan(s[at(90, 0)]);
  });
  it('keeps the ground as well', () => {
    const p = tallPicture([], () => 150);
    expect((p[4 * at(5, 5) + 2] / 255) ** 2 * 600).toBeCloseTo(150, -1);
  });
});

describe('parts of buildings with nothing under them', () => {
  it('go down to the part below, or to the street', () => {
    const [, loose, lost] = grounded([box(0, 0, 20, 0, 40), box(0, 0, 15, 60, 90), box(500, 0, 15, 30, 50)]);
    expect([loose.low, lost.low]).toEqual([40, 0]);
  });
  it('stay where something carries them, as does a bridge between two towers', () => {
    const solids = [box(0, 0, 20, 0, 40), box(0, 0, 10, 40, 60), box(40, 0, 10, 0, 90), box(25, 0, 5, 50, 55)];
    expect(grounded(solids).map((s) => s.low)).toEqual([0, 40, 0, 50]);
  });
});
