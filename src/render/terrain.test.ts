import { MeshBasicMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { airOf, gravityOf, terrainOf } from '../data/ground';
import { MOONS } from '../data/moons';
import { SMALL_BODIES } from '../data/smallBodies';
import { HeightField, TileField } from './terrain';

const NAMES = ['Mercury', 'Venus', 'Earth', 'Mars', 'Pluto', ...MOONS.map((m) => m.name), ...SMALL_BODIES.map((b) => b.name)];

describe('ground', () => {
  it('is finite, repeatable and different for each world', () => {
    const t = terrainOf('desert', null, 6000);
    const [a, b, c] = [new HeightField(t, 7), new HeightField(t, 7), new HeightField(t, 8)];
    for (const [x, z] of [[0, 0], [-812.3, 4410.2], [90000, -70000]]) {
      expect(Number.isFinite(a.height(x, z))).toBe(true);
      expect(a.height(x, z)).toBe(b.height(x, z));
      expect(a.height(x, z)).not.toBe(c.height(x, z));
    }
  });
  it('has no cliffs between neighbouring steps, and a flat dry place to land, on every named world', () => {
    NAMES.forEach((n, i) => {
      const t = terrainOf('unknown-rocky', n, 1000);
      const f = new HeightField(t, i * 991);
      const [x, z] = f.landingSpot();
      expect(f.slope(x, z), n).toBeLessThan(0.45);
      if (t.sea !== null) expect(f.height(x, z)).toBeGreaterThan(t.sea);
      for (let k = 0; k < 200; k++) expect(Math.abs(f.height(x + k * 0.2, z) - f.height(x + k * 0.2 + 0.2, z)), n).toBeLessThan(0.7);
    });
  });
  it('covers the place where you stand with the finest tile, once each', () => {
    const tiles = new TileField(new HeightField(terrainOf('ice', null, 6000), 3), { near: new MeshBasicMaterial(), far: new MeshBasicMaterial() }, 0);
    let n = 0;
    while (!tiles.update(1234, -567, 50) && n++ < 500);
    const over = tiles.squares.filter((t) => 1234 >= t.x && -567 >= t.z && 1234 < t.x + t.size && -567 < t.z + t.size);
    expect(over[0].size).toBe(40);
    expect(over).toHaveLength(1);
    tiles.dispose();
  });
  it('knows gravity and air', () => {
    expect(gravityOf(0.107, 3390)).toBeCloseTo(0.378, 2);
    expect(airOf(null, 'Moon').density).toBe(0);
    expect(airOf(null, 'Mars').density).toBeGreaterThan(0.5);
  });
});
