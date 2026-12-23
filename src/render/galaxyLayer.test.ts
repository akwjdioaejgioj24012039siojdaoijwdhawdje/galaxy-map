import { Ray, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
// @ts-expect-error no node types in this project
import { readFileSync } from 'node:fs';
import { ABOUT, decodeGalaxies, FAMOUS, galaxyId, MILKY_WAY } from '../data/galaxies';
import { describeStar, lookBack } from '../ui/infoPanel';
import { placeFromHash, placeToHash } from '../ui/shareLink';
import { decodeShapes, REACH, scatterStars } from '../data/shapes';
import { GalaxyLayer, look, outside } from './galaxyLayer';

const all = decodeGalaxies(JSON.parse(readFileSync('public/data/galaxies.json', 'utf8')));
const find = (name: string) => all.find((g) => g.name === name)!;
const MLY = 1e6 / 3.26156;

describe('galaxies', () => {
  it('has the well-known ones in the right place', () => {
    expect(Math.hypot(...find('Andromeda Galaxy').pos) / MLY).toBeCloseTo(2.5, 0);
    expect(Math.hypot(...find('Large Magellanic Cloud').pos) / MLY).toBeCloseTo(0.16, 1);
    // Andromeda is at galactic longitude 121, latitude -22: away from the centre and below the disc
    const [x, y, z] = find('Andromeda Galaxy').pos;
    expect(x).toBeLessThan(0);
    expect(y).toBeLessThan(0);
    expect(Math.atan2(y, Math.hypot(x, z)) * (180 / Math.PI)).toBeCloseTo(-21.6, 0);
  });

  it('gives each its own id, and texts and suggestions lead somewhere', () => {
    expect(new Set(all.map((g) => g.id)).size).toBe(all.length);
    for (const id of [...Object.keys(ABOUT), ...FAMOUS.map(galaxyId)]) expect(all.some((g) => g.id === id), id).toBe(true);
  });

  it('is only the Milky Way from far enough outside', () => {
    expect(outside(60_000)).toBe(0);
    expect(outside(1e6)).toBe(1);
  });

  it('tells early from late spirals', () => {
    const g = { ...MILKY_WAY, hubble: 'SBa' };
    expect(look(g)).toBeCloseTo(1);
    expect(look({ ...g, hubble: 'SBcd' })).toBeGreaterThan(1.2);
    expect(look({ ...g, kind: 'elliptical', hubble: 'E3' })).toBe(3);
  });

  it('picks the one that is pointed at', () => {
    const layer = new GalaxyLayer(all);
    const to = new Vector3(...find('Andromeda Galaxy').pos);
    expect(layer.pick(new Ray(new Vector3(), to.clone().normalize()), 0.01, 9)?.name).toBe('Andromeda Galaxy');
    expect(layer.pick(new Ray(new Vector3(), new Vector3(1, 0, 0)), 0.001, 9)?.name).toBe('Milky Way');
  });

  it('turns the famous ones the way their pictures say', () => {
    const shapes = decodeShapes(JSON.parse(readFileSync('public/data/shapes/shapes.json', 'utf8')));
    const own = decodeGalaxies(JSON.parse(readFileSync('public/data/galaxies.json', 'utf8')));
    new GalaxyLayer(own).useShapes(shapes);
    expect(own.filter((g) => g.shape === 'picture').length).toBe(shapes.length);
    expect(shapes.length).toBeGreaterThan(45);
    // Andromeda is seen 77 degrees from above, the Whirlpool 22
    for (const [name, tilt] of [['Andromeda Galaxy', 77], ['Whirlpool Galaxy', 22]] as const) {
      const g = own.find((x) => x.name === name)!;
      const cos = Math.abs(new Vector3(...g.pole).normalize().dot(new Vector3(...g.pos).normalize()));
      expect((Math.acos(cos) * 180) / Math.PI, name).toBeCloseTo(tilt, 0);
    }
  });

  it('puts stars where the picture is bright, blue ones where it is blue', () => {
    const px = new Uint8ClampedArray(16 * 16 * 4);
    px.set([40, 60, 200, 255], (2 * 16 + 12) * 4); // upper right
    const out = new Float32Array(300);
    scatterStars(px, 16, out);
    for (let i = 0; i < 300; i += 3) {
      expect(out[i]).toBeGreaterThan(0.4 * REACH);
      expect(out[i + 1]).toBeGreaterThan(0.6 * REACH);
      expect(out[i + 2]).toBe(1);
    }
  });

  it('describes them, and says what is a guess', () => {
    const ctx = { hygNames: null, systems: null, hygSystem: null, galaxies: all };
    const d = describeStar({ kind: 'galaxy', id: 'andromeda-galaxy' }, ctx as never);
    expect(d.title).toBe('Andromeda Galaxy');
    expect(d.rows.some((r) => /2\.\d+ million light-years/.test(r.value))).toBe(true);
    expect(d.note).toMatch(/invented/);
    expect(d.closeUp).toBeNull();
    // light from a galaxy that is now 10 billion light-years away left it less long ago
    expect(lookBack(10e9)).toBeGreaterThan(6e9);
    expect(lookBack(10e9)).toBeLessThan(8e9);
  });

  it('can be shared', () => {
    const place = { ref: { kind: 'galaxy' as const, id: 'whirlpool-galaxy' } };
    expect(placeFromHash(placeToHash(place as never, 'Whirlpool Galaxy', null)!, [], () => [])?.ref).toEqual(place.ref);
  });
});
