import { describe, expect, it } from 'vitest';
import { keysAhead } from './liveMap';
import { inside } from './liveTowns';
import { boxAround, colourOf, townOf } from './houses';
import { hasLook, lookOf } from './lands';
import { readTile } from './mvt';
import { tileId } from './pmtiles';
import { Mosaic, Relief } from './relief';

describe('tiles of the live map', () => {
  it('counts tiles along the curve that the archive uses', () => {
    expect([tileId(0, 0, 0), tileId(1, 0, 0), tileId(1, 0, 1), tileId(1, 1, 1), tileId(1, 1, 0), tileId(2, 0, 0)]).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('reads outlines and facts', () => {
    const str = (n: number, s: string): number[] => [(n << 3) | 2, s.length, ...new TextEncoder().encode(s)];
    const sub = (n: number, b: number[]): number[] => [(n << 3) | 2, b.length, ...b];
    // move to 10,10; line by 20,0 and 0,20; close
    const shape = sub(4, [9, 20, 20, 18, 40, 0, 0, 40, 15]);
    const feature = sub(2, [...sub(2, [0, 0]), 24, 3, ...shape]);
    const layer = sub(3, [...str(1, 'building'), ...feature, ...str(3, 'class'), ...sub(4, str(1, 'house')), 40, 128, 32, 120, 2]);
    const { building } = readTile(Uint8Array.from(layer), { building: ['class'] });
    expect(building).toHaveLength(1);
    expect(building[0].facts.class).toBe('house');
    expect([...building[0].parts[0]].slice(0, 6)).toEqual([10, 10, 30, 10, 30, 30]);
  });
});

describe('houses', () => {
  const house = (x: number, y: number, w: number, d: number, facts = {}) => ({ type: 3 as const, facts, parts: [Int32Array.from([x, y, x + w, y, x + w, y + d, x, y + d])] });
  it('finds the box round an outline', () => {
    const b = boxAround([0, 0, 10, 0, 10, 4, 0, 4]);
    expect([b.x, b.z, Math.max(b.w, b.d), Math.min(b.w, b.d)].map((v) => +v.toFixed(3))).toEqual([5, 2, 10, 4]);
  });
  it('builds each house once, in the height the map gives, and never invents a country', () => {
    const t = townOf([house(100, 100, 20, 14, { height: 7.5 }), house(4090, 100, 40, 14), house(-60, 100, 20, 14)], [], 2000, lookOf('Japan'));
    expect(t.kits.length + t.own.length).toBe(1);
    expect(t.kits[0].h + t.kits[0].top).toBeGreaterThan(7.4);
    expect(hasLook('Japan')).toBe(true);
    expect(lookOf('Nowhere').style).toBeTruthy();
  });
  it('takes the shout out of colours', () => {
    const c = colourOf('#0000ff')!;
    expect(Math.max(...c) - Math.min(...c)).toBeLessThan(40);
    expect(colourOf('no such colour')).toBe(null);
  });
});

describe('heights', () => {
  it('gives the measured height where it is known and the rough one elsewhere', () => {
    const r = new Relief();
    for (const m of r.levels) m.centre(0.5001, 0.4001);
    const m: Mosaic = r.levels[0];
    for (const t of m.missing(0.5001, 0.4001)) m.add(t.x, t.y, new Float32Array(m.n * m.n).fill(123));
    expect(r.height(0.5001, 0.4001, () => 7, () => true)).toBeCloseTo(123, 3);
    expect(r.height(0.9, 0.4, () => 7, () => true)).toBe(7);
  });
});

it('knows the yard of a house from the house', () => {
  const rings = [99, 2, 8, 0, 0, 30, 0, 30, 30, 0, 30, 8, 10, 10, 10, 20, 20, 20, 20, 10];
  expect(inside(rings, 1, 5, 5)).toBe(true);
  expect(inside(rings, 1, 15, 15)).toBe(false);
  expect(inside(rings, 1, 31, 5)).toBe(false);
});

describe('what is fetched ahead', () => {
  const at = { lat: 28.6, lon: 77.2, up: 800, speed: 200, heading: 0 };
  it('lies along the way, nearest first, each piece once', () => {
    const keys = keysAhead(at, 4.003e7);
    expect(new Set(keys).size).toBe(keys.length);
    const rows = keys.filter((k) => k.startsWith('buildings/14/')).map((k) => +k.split('/')[3]);
    expect(Math.min(...rows)).toBeLessThan(rows[0] - 2); // north: smaller numbers
    expect(keys.length).toBeLessThan(160);
  });
  it('is nothing at heights and speeds where nobody can tell', () => {
    expect(keysAhead({ ...at, up: 60000 }, 4.003e7)).toEqual([]);
    expect(keysAhead({ ...at, speed: 9000 }, 4.003e7)).toEqual([]);
  });
});
