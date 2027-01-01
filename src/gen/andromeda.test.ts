import { describe, expect, it } from 'vitest';
import { GALACTIC_CENTER_SCENE } from '../core/coords';
import { classifyPlanet } from '../core/planetClass';
import { ANDROMEDA_STARS, fromAndromeda, MIDDLE, POLE, RADIUS, RIGHT, toAndromeda } from './andromeda';
import { generatePlanets } from './planets';
import { genVelocity } from './sectors';
import { buildIndex, search, searchEntries } from '../ui/search';
import { looksLikePlace, placeFromHash, placeToHash } from '../ui/shareLink';

const DATA = import.meta.glob<string>(['../../public/data/galaxies.json', '../../public/data/shapes/shapes.json'], { query: '?raw', import: 'default', eager: true });
const read = (f: string): unknown[][] => JSON.parse(DATA[`../../public/data/${f}`]) as unknown[][];

describe('Andromeda', () => {
  it('can be found by name and shared as a link', () => {
    const star = ANDROMEDA_STARS[0];
    const hash = placeToHash({ ref: { kind: 'gen', star }, body: 'Halcyon', ground: true }, 'Cassia', []);
    expect(hash).toBe('m31-cassia--halcyon--ground');
    expect(looksLikePlace(hash!)).toBe(true);
    expect(placeFromHash(hash!, [], () => generatePlanets(star).map((p) => p.name))).toEqual({ ref: { kind: 'gen', star }, close: true, body: 'Halcyon', ground: true });
    const found = search(buildIndex(searchEntries(new Map(), [])), 'halcyon')[0];
    expect(found).toMatchObject({ label: 'Cassia', match: 'Halcyon', ref: { kind: 'gen' } });
  });
  it('lies where the catalogue and the picture put it', () => {
    const g = read('galaxies.json').find((r) => r[0] === 'Andromeda Galaxy')!;
    expect(MIDDLE).toEqual((g.slice(2, 5) as number[]).map((v) => expect.closeTo(v * 1000, 3)));
    expect(RADIUS).toBeCloseTo((g[5] as number) * 1000, 3);
    const s = read('shapes/shapes.json').find((r) => r[0] === 'NGC0224')!;
    expect(RIGHT).toEqual(s.slice(3, 6));
    const up = s.slice(6, 9) as number[];
    const pole = [RIGHT[1] * up[2] - RIGHT[2] * up[1], RIGHT[2] * up[0] - RIGHT[0] * up[2], RIGHT[0] * up[1] - RIGHT[1] * up[0]];
    POLE.forEach((v, k) => expect(v).toBeCloseTo(pole[k], 6));
  });
  it('goes there and back without bending', () => {
    const p = [1234, 56, -7890];
    fromAndromeda(toAndromeda(p)).forEach((v, k) => expect(v).toBeCloseTo(p[k], 0));
    expect(toAndromeda(GALACTIC_CENTER_SCENE)).toEqual(MIDDLE);
  });
  it('has two stars with worlds to walk on, and they stay put', () => {
    expect(ANDROMEDA_STARS.map((s) => s.name)).toEqual(['Cassia', 'Cephea']);
    for (const s of ANDROMEDA_STARS) {
      const kinds = generatePlanets(s).map((p) => classifyPlanet(p));
      expect(kinds).toContain('ocean');
      expect(kinds).toContain('gas-giant');
      expect(new Set(kinds).size).toBe(5);
      expect(genVelocity(s)).toEqual([0, 0, 0]);
      expect(Math.hypot(...s.pos.map((v, k) => v - MIDDLE[k]))).toBeLessThan(RADIUS);
    }
  });
});
