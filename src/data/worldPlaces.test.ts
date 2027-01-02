// @ts-expect-error the tests run in Node, the page doesn't
import { readFileSync } from 'node:fs';
// @ts-expect-error as above
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { GlobeField } from '../render/globeField';
import { LANDERS } from '../render/landerShapes';
import { Hull } from '../render/shipHull';
import { distance, Patch } from './earth';
import { GlobeMap, unpackHeights } from './globe';
import { SITES } from './spacecraft';
import { WORLD_PLACES, worldOf, worldPlace } from './worldPlaces';

const heights = unpackHeights(new Uint8Array(gunzipSync(readFileSync('public/data/globes.bin'))), 2);
const N = 1440 * 720;
const moon = new GlobeMap('Moon', heights.subarray(0, N));
const mars = new GlobeMap('Mars', heights.subarray(N));
const at = (m: GlobeMap, lat: number, lon: number): number => m.height((lon + 180) / 360, 0.5 - lat / 180);

describe('the real Moon and Mars', () => {
  it('has heights that match what is known', () => {
    expect(at(mars, 18.65, -133.8)).toBeGreaterThan(17000); // Olympus Mons
    expect(at(mars, -42.4, 70.5)).toBeLessThan(-6000); // Hellas
    expect(at(mars, -13.3, -61.4)).toBeLessThan(at(mars, -18, -61.4) - 4000); // Valles Marineris
    expect(at(moon, 5.4, -158.6)).toBeGreaterThan(7000); // the highest land of the Moon
    expect(at(moon, -43.3, -10.2)).toBeLessThan(at(moon, -43.3, -9.2) - 1500); // the floor of Tycho
  });
  it('joins up where the map begins and ends', () => {
    for (const m of [moon, mars]) for (const v of [0.2, 0.5, 0.8]) expect(Math.abs(m.height(0, v) - m.height(1, v))).toBeLessThan(1);
  });
  it('names every place once and knows its world', () => {
    const all = Object.entries(WORLD_PLACES).flatMap(([w, l]) => l.map((p) => ({ w, p })));
    expect(new Set(all.map((a) => a.p.id)).size).toBe(all.length);
    for (const { w, p } of all) {
      expect(worldOf(p.id)).toBe(w);
      expect(worldPlace(p.id)).toBe(p);
      expect(Math.abs(p.lat)).toBeLessThan(80);
      expect(Math.abs(p.lon)).toBeLessThanOrEqual(180);
    }
  });
  it('measures ways on a smaller world', () => {
    expect(distance({ lat: 0, lon: 0 }, { lat: 0, lon: 90 }, moon.radius)).toBeCloseTo((moon.radius * Math.PI) / 2, 0);
    const p = new Patch({ lat: -13, lon: 179.5 }, mars.radius);
    const g = { lat: -12.4, lon: -179.6 };
    const [x, z] = p.local(g);
    expect(Math.hypot(x, z) / distance(p.at, g, mars.radius)).toBeCloseTo(1, 2);
    const back = p.geo(x, z);
    expect(back.lat).toBeCloseTo(g.lat, 6);
    expect(back.lon).toBeCloseTo(g.lon, 6);
  });
  it('keeps the same made-up ground when another piece of land takes over', () => {
    for (const m of [moon, mars]) {
      const [a, b] = [{ lat: 10, lon: 20 }, { lat: 10, lon: 22 }].map((g) => new GlobeField(m, new Patch(g, m.radius)));
      for (const lon of [20.5, 21, 21.7]) {
        const g = { lat: 10, lon };
        expect(a.height(...a.patch.local(g)) + a.level).toBeCloseTo(b.height(...b.patch.local(g)) + b.level, 3);
      }
    }
  });
  it('lets machines stand on gentle ground', () => {
    for (const m of [moon, mars])
      for (const s of SITES[m.name]) {
        const f = new GlobeField(m, new Patch(s, m.radius));
        f.calm = [{ x: 0, z: 0 }];
        for (let i = 0; i < 40; i++) expect(f.slope(Math.cos(i) * (4 + i * 2), Math.sin(i) * (4 + i * 2)), s.name).toBeLessThan(0.75); // a slope, not a wall
      }
  });
  it('has a machine for every landing site, standing on the ground in its real size', () => {
    for (const s of [...SITES.Moon, ...SITES.Mars]) {
      const l = LANDERS[s.name];
      expect(l, s.name).toBeDefined();
      const h = new Hull();
      l.draw(h);
      const g = h.build(l.blocks);
      g.computeBoundingBox();
      const { min, max } = g.boundingBox!;
      expect(min.y, s.name).toBeGreaterThan(-0.06);
      expect(min.y, s.name).toBeLessThan(0.06);
      expect(max.y, s.name).toBeLessThan(4);
      expect(g.getAttribute('position').array.every((v) => Number.isFinite(v)), s.name).toBe(true);
    }
  });
});
