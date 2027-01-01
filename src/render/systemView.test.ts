import { describe, expect, it } from 'vitest';
import {
  orbitDisplayRadius,
  orbitPoint,
  planetDisplayRadii,
  sliderSpeed,
  speedText,
  systemModelFor,
  tuck,
} from './systemView';
import type { StarContext } from '../ui/infoPanel';
import type { DecodedStars } from '../data/decode';
import type { SystemRecord } from '../data/systems';
import type { GenStar } from '../gen/sectors';

const hyg: DecodedStars = {
  pos: new Float32Array([0, 0, 0, 10, 0, 0, 3, 4, 0]),
  bpRpQ: new Uint8Array([148, 100, 255]),
  absMagQ: new Uint8Array([148, 150, 255]),
  flags: new Uint16Array([3, 0, 0]),
};
const nullPlanet = { name: 'Odd b', massE: null, radiusE: null, aAU: null, periodD: null, ecc: null, teqK: null, method: null, year: null, est: [] };
const systems: SystemRecord[] = [
  {
    name: 'Solar System',
    alt: [],
    pos: [0, 0, 0],
    hyg: 0,
    star: { spect: 'G2V', teff: 5772, mass: 1, radius: 1 },
    planets: [
      { name: 'Earth', massE: 1, radiusE: 1, aAU: 1, periodD: 365.25, ecc: 0.0167, teqK: 255, method: null, year: null, est: [] },
      { name: 'Pluto', massE: 0.002, radiusE: 0.19, aAU: 39.5, periodD: 90560, ecc: 0.25, teqK: 44, method: null, year: null, est: [] },
    ],
  },
  { name: 'Odd', alt: [], pos: [5, 5, 5], hyg: null, star: { spect: null, teff: null, mass: null, radius: null }, planets: [nullPlanet] },
];
const ctx: StarContext = { hyg, hygNames: new Map(), systems, hygSystem: new Map([[0, 0]]) };
const gen: GenStar = { id: 'GEN-70.0.0-0', pos: [3525, 25, 25], massSun: 1, teff: 5800, absMag: 4.8, bpRp: 0.8, spect: 'G2V' };

describe('orbit geometry', () => {
  it('uses the log display scale 2 + 6·log10(1 + 10a)', () => {
    expect(orbitDisplayRadius(0)).toBe(2);
    expect(orbitDisplayRadius(1)).toBeCloseTo(2 + 6 * Math.log10(11), 10);
    expect(orbitDisplayRadius(30)).toBeGreaterThan(orbitDisplayRadius(5));
  });
  it('stays finite and on the ellipse for huge mean anomalies', () => {
    const A = 10, e = 0.9;
    for (const M of [1e5, -1e5, 123456.789]) {
      const [x, z] = orbitPoint(A, e, M);
      expect(Number.isFinite(x) && Number.isFinite(z)).toBe(true);
      const b = A * Math.sqrt(1 - e * e);
      expect(((x + A * e) / A) ** 2 + (z / b) ** 2).toBeCloseTo(1, 6);
    }
  });
  it('puts the star at a focus of the ellipse', () => {
    const [x0, z0] = orbitPoint(10, 0, 1.2);
    expect(Math.hypot(x0, z0)).toBeCloseTo(10, 6);
    const [xp, zp] = orbitPoint(10, 0.5, 0);
    expect(xp).toBeCloseTo(5, 6); // periapsis a(1-e)
    expect(zp).toBeCloseTo(0, 6);
    const [xa] = orbitPoint(10, 0.5, Math.PI);
    expect(xa).toBeCloseTo(-15, 6); // apoapsis a(1+e)
    expect(orbitPoint(10, NaN, 1).every(Number.isFinite)).toBe(true);
  });
});

describe('systemModelFor', () => {
  it('never invents planets for real stars without known planets', () => {
    const g = systemModelFor({ kind: 'gaia', id: '42', pos: [1, 2, 3], absMagQ: 150, bpRpQ: 100 }, ctx);
    expect(g.planets).toEqual([]);
    expect(g.planetsText).toBe('No known planets');
    expect(g.generated).toBe(false);
    const h = systemModelFor({ kind: 'hyg', index: 2 }, ctx);
    expect(h.planets).toEqual([]);
    expect(h.planetsText).toBe('No known planets');
    expect(h.star.teff).toBeNull(); // no colour, no catalogue value
  });
  it('builds the Solar System from systems.json index 0', () => {
    const m = systemModelFor({ kind: 'hyg', index: 0 }, ctx);
    expect(m.solar).toBe(true);
    expect(m.title).toBe('Solar System');
    expect(m.planets.map((p) => p.cls)).toEqual(['temperate-rocky', 'ice']);
    expect(m.planetsText).toContain('Pluto');
  });
  it('handles a planet with every value missing', () => {
    const m = systemModelFor({ kind: 'system', index: 1 }, ctx);
    const p = m.planets[0];
    expect(p.cls).toBe('unknown-rocky');
    expect(p.orbitKnown).toBe(false);
    expect(Number.isFinite(p.drawA) && Number.isFinite(p.drawP)).toBe(true);
    expect(planetDisplayRadii(m.planets).every(Number.isFinite)).toBe(true);
  });
  it('gives generated stars deterministic generated planets', () => {
    const a = systemModelFor({ kind: 'gen', star: gen }, ctx);
    const b = systemModelFor({ kind: 'gen', star: gen }, ctx);
    expect(a.generated).toBe(true);
    expect(a).toEqual(b);
    for (const p of a.planets) expect(p.est).toContain('radiusE');
  });
});

describe('planetDisplayRadii', () => {
  it('keeps neighbouring planets from overlapping', () => {
    const m = systemModelFor({ kind: 'hyg', index: 0 }, ctx);
    const rs = planetDisplayRadii(m.planets);
    const A = m.planets.map((p) => orbitDisplayRadius(p.drawA));
    expect(rs[0] + rs[1]).toBeLessThan(A[1] - A[0]);
    expect(rs[0]).toBeLessThan(A[0] - 1);
  });
});

describe('time slider', () => {
  it('maps 0 to paused and 50 to the base speed', () => {
    expect(sliderSpeed(0, 9)).toBe(0);
    expect(sliderSpeed(50, 9)).toBe(9);
    expect(sliderSpeed(70, 9)).toBeCloseTo(90, 6);
    expect(speedText(0)).toBe('Paused');
    expect(speedText(0.5)).toBe('12 hours / s');
    expect(speedText(8.8)).toBe('8.8 days / s');
    expect(speedText(730.5)).toBe('2 years / s');
  });
});

describe('tuck', () => {
  it('leaves near moons where they are and keeps far ones, in order, out of the next orbit', () => {
    expect(tuck(0.2, 1.55)).toBe(0.2);
    expect(tuck(2.18, 1.55)).toBeLessThan(0.45 * 1.55);
    expect(tuck(2.18, 1.55)).toBeGreaterThan(tuck(0.75, 1.55));
  });
});
