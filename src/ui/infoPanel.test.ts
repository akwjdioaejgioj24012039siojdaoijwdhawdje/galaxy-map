import { describe, expect, it } from 'vitest';
import { describeStar, starName, UNKNOWN, type StarContext } from './infoPanel';
import type { DecodedStars } from '../data/decode';
import type { SystemRecord } from '../data/systems';
import type { GenStar } from '../gen/sectors';

// HYG: 0 = Sun, 1 = star with planets (linked system 1), 2 = star with every value missing
const hyg: DecodedStars = {
  pos: new Float32Array([0, 0, 0, 10, 0, 0, 3, 4, 0]),
  bpRpQ: new Uint8Array([Math.round(((0.82 + 0.5) / 4.5) * 255), 100, 255]),
  absMagQ: new Uint8Array([148, 150, 255]),
  flags: new Uint16Array([3, 2, 0]),
};
const systems: SystemRecord[] = [
  { name: 'Solar System', alt: ['Sol', 'Sun'], pos: [0, 0, 0], hyg: 0, star: { spect: 'G2V', teff: 5772, mass: 1, radius: 1 }, planets: [] },
  {
    name: 'Test Host',
    alt: ['HD 1'],
    pos: [10, 0, 0],
    hyg: 1,
    star: { spect: null, teff: 5000, mass: 0.9, radius: null },
    planets: [{ name: 'Test Host b', massE: null, radiusE: null, aAU: null, periodD: null, ecc: null, teqK: null, method: null, year: null, est: [] }],
  },
  { name: 'Far Host', alt: [], pos: [0, 0, 600], hyg: null, star: { spect: null, teff: null, mass: null, radius: null }, planets: [] },
];
const ctx: StarContext = {
  hyg,
  hygNames: new Map([
    [0, { name: 'Sol', altNames: '', spect: 'G2V' }],
    [1, { name: 'Test Star', altNames: 'HIP 9', spect: '' }],
  ]),
  systems,
  hygSystem: new Map([
    [0, 0],
    [1, 1],
  ]),
};
const value = (info: ReturnType<typeof describeStar>, label: string) => info.rows.find((r) => r.label === label);

describe('describeStar', () => {
  it('shows "unknown" for a star with no colour, magnitude, name or type, without throwing', () => {
    const info = describeStar({ kind: 'hyg', index: 2 }, ctx);
    expect(info.title).toBe('HYG 2');
    expect(value(info, 'Absolute magnitude')!.value).toBe(UNKNOWN);
    expect(value(info, 'Apparent magnitude')!.value).toBe(UNKNOWN);
    expect(value(info, 'Temperature')!.value).toBe(UNKNOWN);
    expect(value(info, 'Spectral type')!.value).toBe(UNKNOWN);
    expect(value(info, 'Distance from Sun')!.value).toContain('light-years');
    expect(info.planets.text).toBe('No known planets');
    for (const r of info.rows) expect(r.value).not.toMatch(/NaN|undefined|null/);
  });

  it('also copes with no data loaded at all and out-of-range indices', () => {
    const empty: StarContext = { hyg: null, hygNames: null, systems: null, hygSystem: null };
    for (const ref of [
      { kind: 'hyg', index: 5 },
      { kind: 'hyg', index: -1 },
      { kind: 'system', index: 99 },
    ] as const) {
      const info = describeStar(ref, empty);
      for (const r of info.rows) expect(r.value).not.toMatch(/NaN|undefined|null/);
    }
    expect(describeStar({ kind: 'hyg', index: 99 }, ctx).title).toBe('HYG 99');
  });

  it('marks the estimated temperature with est. and class gen', () => {
    const info = describeStar({ kind: 'gaia', id: '123', pos: [100, 0, 0], absMagQ: 150, bpRpQ: Math.round(((0.82 + 0.5) / 4.5) * 255) }, ctx);
    expect(info.title).toBe('Gaia DR4 123');
    const t = value(info, 'Temperature est.')!;
    expect(t.gen).toBe(true);
    expect(Math.abs(parseInt(t.value) - 5772)).toBeLessThan(300);
    expect(value(info, 'Spectral type est.')!.gen).toBe(true);
    expect(value(info, 'Apparent magnitude')!.value).toBe('10.00');
    expect(value(info, 'Distance from Sun')!.value).toBe('326 light-years');
    expect(info.planets).toEqual({ text: 'No known planets', gen: false, names: [] });
  });

  it('uses the linked system: measured temperature, known planets, extra ids', () => {
    const info = describeStar({ kind: 'hyg', index: 1 }, ctx);
    expect(value(info, 'Temperature')).toEqual({ label: 'Temperature', value: '5000 K', gen: false });
    expect(info.planets).toEqual({ text: '1 known planet', gen: false, names: ['Test Host b'] });
    expect(info.ids).toBe('HIP 9; Test Host; HD 1');
    expect(info.lead).toBe('An orange star, 32.6 light-years from the Sun, with 1 known planet.');
    expect(value(info, 'Mass')!.value).toBe('0.9 × Sun');
  });

  it('says the planets are loading until systems.json arrives for a flagged star', () => {
    const info = describeStar({ kind: 'hyg', index: 1 }, { ...ctx, systems: null, hygSystem: null });
    expect(info.planets.text).toMatch(/loading/);
    expect(describeStar({ kind: 'hyg', index: 2 }, { ...ctx, systems: null, hygSystem: null }).planets.text).toBe('No known planets');
  });

  it('shows the Sun as home with its real apparent magnitude', () => {
    const info = describeStar({ kind: 'hyg', index: 0 }, ctx);
    expect(value(info, 'Distance from Sun')!.value).toMatch(/Sun/);
    expect(parseFloat(value(info, 'Apparent magnitude')!.value)).toBeLessThan(-26);
    expect(value(info, 'Spectral type')!.value).toBe('G2V');
  });

  it('describes catalogue-only exoplanet hosts with unknowns', () => {
    const info = describeStar({ kind: 'system', index: 2 }, ctx);
    expect(info.title).toBe('Far Host');
    expect(value(info, 'Temperature')!.value).toBe(UNKNOWN);
    expect(info.planets.text).toBe('No known planets');
  });

  it('marks every value of a generated star as generated, with generated planets', () => {
    const star: GenStar = { id: 'GEN-1.2.3-4', pos: [3000, 0, 0], massSun: 1.2, teff: 6100, absMag: 3.9, bpRp: 0.7, spect: 'F9V' };
    const info = describeStar({ kind: 'gen', star }, ctx);
    expect(info.generated).toBe(true);
    for (const r of info.rows) {
      expect(r.gen).toBe(true);
      expect(r.label).toMatch(/\(generated\)|est\./);
    }
    expect(info.planets.gen).toBe(true);
    expect(info.planets.text).toMatch(/\(generated\)$/);
    expect(starName({ kind: 'gen', star }, ctx)).toBe('GEN-1.2.3-4');
  });

  it('shows the planets of a Gaia star that is a catalogued host (position match), else "No known planets"', () => {
    const base = { kind: 'gaia' as const, id: '9', absMagQ: 150, bpRpQ: 100 };
    // matched host without planets in the catalogue: still "No known planets"
    expect(describeStar({ ...base, pos: [0.001, 0, 600] }, ctx).planets.text).toBe('No known planets');
    // a host with planets 600 pc away
    const withPlanets: StarContext = {
      ...ctx,
      systems: [...systems.slice(0, 2), { ...systems[2], planets: systems[1].planets }],
    };
    const hit = describeStar({ ...base, pos: [0.001, 0, 600] }, withPlanets);
    expect(hit.planets.text).toBe('1 known planet');
    expect(hit.planets.names).toEqual(['Test Host b']);
    expect(hit.ids).toContain('Far Host');
    // angular 2" and 10 % distance: 0.5 pc sideways at 600 pc is ~170", too far; 0.004 pc is ~1.4"
    expect(describeStar({ ...base, pos: [0.004, 0, 640] }, withPlanets).planets.names).toEqual(['Test Host b']);
    expect(describeStar({ ...base, pos: [0.5, 0, 600] }, withPlanets).planets.text).toBe('No known planets');
    expect(describeStar({ ...base, pos: [0.004, 0, 700] }, withPlanets).planets.text).toBe('No known planets');
    expect(describeStar({ ...base, pos: [100, 0, 0] }, withPlanets).planets.text).toBe('No known planets');
  });

  it('marks the HYG colour index as estimated (derived from B−V) but not the Gaia one', () => {
    const h = describeStar({ kind: 'hyg', index: 1 }, ctx);
    const c = value(h, 'Colour BP−RP est.');
    expect(c).toBeDefined();
    expect(c!.gen).toBe(true);
    expect(value(h, 'Colour BP−RP')).toBeUndefined();
    const g = describeStar({ kind: 'gaia', id: '1', pos: [100, 0, 0], absMagQ: 150, bpRpQ: 100 }, ctx);
    expect(value(g, 'Colour BP−RP')!.gen).toBe(false);
  });
});
