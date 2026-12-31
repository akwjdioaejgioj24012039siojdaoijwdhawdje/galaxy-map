// @ts-expect-error the tests run in Node, the page doesn't
import { readFileSync, readdirSync } from 'node:fs';
// @ts-expect-error as above
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { Blocks, PlaceField } from '../render/city';
import { cityTerrain } from '../render/surfaceView';
import { decodePlace, EARTH_PLACES } from './places';

const open = (id: string) => {
  const b = gunzipSync(readFileSync(`public/data/places/${id}.bin`));
  return decodePlace(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
};

describe('real places', () => {
  it('has a file for every place and a place for every file', () => {
    expect(readdirSync('public/data/places').sort()).toEqual(EARTH_PLACES.flatMap((p) => [`${p.id}.bin`, `${p.id}.jpg`]).sort());
  });
  it('unpacks to sensible buildings, heights and trees', () => {
    for (const { id } of EARTH_PLACES) {
      const p = open(id);
      expect(p.solids.length, id).toBeGreaterThan(1500);
      expect(p.solids.every((s) => s.top > s.low && s.top < 900 && s.rings[0].length >= 6 && s.rings[0].every((v) => Math.abs(v) < 3500)), id).toBe(true);
      expect(p.near.h.every((h) => h > -10 && h < 700), id).toBe(true);
      expect(p.far.h.every((h) => h > -60 && h < 1500), id).toBe(true);
      expect(Math.hypot(...p.stand), id).toBeLessThan(800);
      expect(p.trees.every((v) => Math.abs(v) < 1500), id).toBe(true);
    }
  });
  it('knows how high the famous ones are', () => {
    const top = (id: string): number => Math.max(...open(id).solids.map((s) => s.top));
    expect(top('dubai')).toBeCloseTo(828, -1);
    expect(top('newyork')).toBeCloseTo(472, -1);
  });
  it('stands on real ground, dry where you arrive', () => {
    for (const { id } of EARTH_PLACES) {
      const d = open(id);
      const f = new PlaceField(cityTerrain(d.areas[0].length > 0), d, null);
      expect(f.height(...d.stand), id).toBeGreaterThan(0);
      expect(Number.isFinite(f.height(40000, -90000)), id).toBe(true);
    }
  });
  it('knows walls, roofs and what is under an arch', () => {
    const b = new Blocks();
    const s = { rings: [new Float32Array([0, 0, 10, 0, 10, 10, 0, 10])], top: 20, low: 0, kind: 0, roof: 0, roofHeight: 0, wall: 0, cover: 0 };
    b.add(s, 5);
    b.add({ ...s, rings: [new Float32Array([10, 0, 20, 0, 20, 10, 10, 10])], low: 12 }, 5);
    expect(b.blocks(5, 5, 5)).toBe(true);
    expect(b.blocks(5, 5, 25)).toBe(false);
    expect(b.under(5, 5, 25)).toBe(25);
    expect(b.under(5, 5, 5)).toBe(-Infinity);
    expect(b.blocks(15, 5, 5)).toBe(false); // walk through
    expect(b.blocks(15, 5, 16)).toBe(true);
    expect(b.blocks(25, 5, 5)).toBe(false);
  });
});
