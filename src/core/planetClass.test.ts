import { describe, expect, it } from 'vitest';
import { classifyPlanet, planetSeed, radiusFromMass, PLANET_CLASS_LABELS, type PlanetClass } from './planetClass';

const c = (radiusE: number | null, massE: number | null, teqK: number | null): PlanetClass =>
  classifyPlanet({ radiusE, massE, teqK });

describe('classifyPlanet', () => {
  it('classifies the brief examples', () => {
    expect(c(1, 1, 255)).toBe('temperate-rocky'); // Earth
    expect(c(11.2, 317.8, 110)).toBe('gas-giant'); // Jupiter
    expect(c(null, 146, 1250)).toBe('hot-jupiter'); // 51 Peg b
    expect(c(null, null, null)).toBe('unknown-rocky');
    expect(c(3.88, 17.1, 47)).toBe('ice-giant'); // Neptune
  });

  it('applies the rocky temperature ladder', () => {
    expect(c(1, null, 1500)).toBe('lava');
    expect(c(1, null, 700)).toBe('hot-rocky');
    expect(c(1, null, 400)).toBe('desert');
    expect(c(1, null, 300)).toBe('temperate-rocky');
    expect(c(1.4, null, 300)).toBe('ocean');
    expect(c(1, null, 150)).toBe('ice');
  });

  it('splits super-Earths and Neptunes by size and temperature', () => {
    expect(c(2, null, 300)).toBe('ocean');
    expect(c(2, null, 600)).toBe('sub-neptune');
    expect(c(4, null, 600)).toBe('sub-neptune');
    expect(c(4, null, 100)).toBe('ice-giant');
    expect(c(8, null, 1100)).toBe('hot-jupiter');
  });

  it('uses mass for size when the radius is missing', () => {
    expect(c(null, 1, 255)).toBe('temperate-rocky');
    expect(c(null, 3, 1200)).toBe('lava');
    expect(c(null, 317, 120)).toBe('gas-giant');
  });

  it('never throws on partial or odd data and always returns a class', () => {
    expect(c(null, null, 300)).toBe('temperate-rocky'); // size unknown: rocky by temperature
    expect(c(1, null, null)).toBe('unknown-rocky');
    expect(c(20, null, null)).toBe('gas-giant');
    expect(c(4, null, null)).toBe('sub-neptune');
    expect(c(NaN, -1, Infinity)).toBe('unknown-rocky');
    for (const cls of [c(0, 0, 0), c(1e9, 1e9, 1e9)]) expect(PLANET_CLASS_LABELS[cls]).toBeTruthy();
  });
});

describe('radiusFromMass', () => {
  it('follows a rocky / Neptunian / Jovian mass-radius relation', () => {
    expect(radiusFromMass(1)).toBeCloseTo(1, 1);
    expect(radiusFromMass(17)).toBeGreaterThan(3);
    expect(radiusFromMass(17)).toBeLessThan(6);
    expect(radiusFromMass(318)).toBeGreaterThan(10);
    expect(radiusFromMass(318)).toBeLessThan(15);
  });
});

describe('planetSeed', () => {
  it('is FNV-1a 32-bit', () => {
    expect(planetSeed('')).toBe(0x811c9dc5);
    expect(planetSeed('a')).toBe(0xe40c292c);
    expect(planetSeed('foobar')).toBe(0xbf9cf968);
  });
  it('is deterministic and differs between names', () => {
    expect(planetSeed('Earth')).toBe(planetSeed('Earth'));
    expect(planetSeed('TRAPPIST-1 e')).not.toBe(planetSeed('TRAPPIST-1 f'));
  });
});
