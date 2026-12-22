import { describe, expect, it } from 'vitest';
import { describePlanet, GENERATED_NOTE, MAP_NOTE, SOLAR_NOTE } from './planetView';
import { planetLook } from './planetMaterial';
import { PLANET_CLASS_LABELS, solarTypeLabel, type PlanetClass } from '../core/planetClass';
import type { SysPlanet } from './systemView';

const base: SysPlanet = {
  name: '51 Peg b', massE: 146.2, radiusE: 14.25, aAU: 0.052, periodD: 4.231, ecc: 0, teqK: 1260, method: 'RV', year: 1995,
  est: ['radiusE'], cls: 'hot-jupiter', seed: 1, drawA: 0.052, drawP: 4.231, orbitKnown: true, phase: 0,
};

describe('Solar System planet types', () => {
  const sol = { title: 'Solar System', generated: false, solar: true };
  const expected: Record<string, string> = {
    Mercury: 'Terrestrial planet', Venus: 'Terrestrial planet', Earth: 'Terrestrial planet', Mars: 'Terrestrial planet',
    Jupiter: 'Gas giant', Saturn: 'Gas giant', Uranus: 'Ice giant', Neptune: 'Ice giant', Pluto: 'Dwarf planet',
  };
  for (const [name, type] of Object.entries(expected)) {
    it(`${name} is a plain "${type}" with the generated look named separately`, () => {
      const info = describePlanet({ ...base, name, cls: 'ice' }, sol);
      expect(info.rows.find((r) => r.label === 'Type')).toMatchObject({ value: type, gen: false });
      expect(info.rows.find((r) => r.label === 'Look (generated)')).toMatchObject({ value: 'Ice world', gen: true });
      expect(info.rows.some((r) => /est\./.test(r.label) && r.label.startsWith('Type'))).toBe(false);
      expect(solarTypeLabel(name)).toBe(type);
    });
  }
  it('drops the generated look once a real map is shown', () => {
    const info = describePlanet({ ...base, name: 'Mars', cls: 'ice', radiusE: 0.532 }, sol, true);
    expect(info.note).toBe(MAP_NOTE);
    expect(info.rows.some((r) => r.label.startsWith('Look'))).toBe(false);
    expect(info.rows.find((r) => r.label.startsWith('Radius'))?.value).toBe('0.532 × Earth');
  });
  it('does not treat inherited keys or other systems as Solar System types', () => {
    expect(solarTypeLabel('constructor')).toBeNull();
    expect(describePlanet({ ...base, name: 'Mars' }, { title: 'X', generated: false, solar: false }).rows[0].label).toBe('Type est.');
  });
});

describe('describePlanet', () => {
  it('marks estimated values with est. and class gen, measured ones plain', () => {
    const info = describePlanet(base, { title: '51 Peg', generated: false, solar: false });
    const r = (l: string) => info.rows.find((x) => x.label === l);
    expect(r('Radius est.')).toMatchObject({ gen: true });
    expect(r('Mass')).toMatchObject({ gen: false });
    expect(r('Type est.')).toMatchObject({ value: 'Hot Jupiter', gen: true });
    expect(r('Discovered')?.value).toBe('1995, by the wobble of its star');
    expect(info.note).toBe(GENERATED_NOTE);
    expect(GENERATED_NOTE).toBe('Surface is generated from the data above; no real image of this planet exists');
  });
  it('labels everything of a generated planet "(generated)"', () => {
    const info = describePlanet(base, { title: 'GEN-1', generated: true, solar: false });
    expect(info.rows.every((r) => r.gen && r.label.endsWith('(generated)'))).toBe(true);
  });
  it('uses the Solar System note and shows unknown for missing values', () => {
    const p = { ...base, name: 'X', massE: null, radiusE: null, teqK: null, ecc: null, method: null, year: null, est: [] };
    const info = describePlanet(p, { title: 'Solar System', generated: false, solar: true });
    expect(info.note).toBe(SOLAR_NOTE);
    expect(SOLAR_NOTE).toBe('Real planet; look is a generated approximation');
    expect(info.rows.find((r) => r.label === 'Radius')?.value).toBe('unknown');
    expect(info.rows.some((r) => r.label === 'Discovered')).toBe(false);
  });
});

describe('planetLook', () => {
  it('is deterministic and defined for every class', () => {
    for (const cls of Object.keys(PLANET_CLASS_LABELS) as PlanetClass[]) {
      expect(planetLook(cls, 7)).toEqual(planetLook(cls, 7));
      const l = planetLook(cls, 7);
      expect(l.palette.flat().every((v) => v >= 0 && v <= 1)).toBe(true);
    }
    expect(planetLook('gas-giant', 1).mode).toBe(1);
    expect(planetLook('lava', 1).emissiveMode).toBe(1);
    expect(planetLook('hot-jupiter', 1).emissiveMode).toBe(2);
  });
  it('nudges Solar System looks without other changes to the rules', () => {
    expect(planetLook('gas-giant', 3, 'Saturn').rings).not.toBeNull();
    expect(planetLook('gas-giant', 3, 'Jupiter').rings).toBeNull();
    expect(planetLook('temperate-rocky', 3, 'Earth').seaLevel).toBeGreaterThan(-1);
  });
});
