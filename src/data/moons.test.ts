import { describe, expect, it } from 'vitest';
import { MOONS, moonCountText, moonOrbits, moonsOf } from './moons';

describe('moons', () => {
  it('lists each planet’s moons from the inside out, with periods that grow with distance', () => {
    for (const planet of new Set(MOONS.map((m) => m.planet))) {
      const ms = moonsOf(planet);
      for (let i = 1; i < ms.length; i++) {
        expect(ms[i].orbitKm).toBeGreaterThan(ms[i - 1].orbitKm);
        expect(ms[i].periodD).toBeGreaterThan(ms[i - 1].periodD);
        // Kepler's third law: P^2 / a^3 is the same for all moons of a planet
        const k = (m: (typeof ms)[number]): number => m.periodD ** 2 / m.orbitKm ** 3;
        expect(k(ms[i]) / k(ms[0])).toBeCloseTo(1, 1);
      }
    }
  });
  it('says how many moons there are and how many are shown', () => {
    expect(moonCountText('Venus')).toBe('none');
    expect(moonCountText('Earth')).toBe('1');
    expect(moonCountText('Jupiter')).toBe('over 90, 4 shown');
    expect(moonCountText('TRAPPIST-1 b')).toBeNull();
  });
  it('has big moons close to their planets, in their true order and apart from each other', () => {
    const [moon] = moonOrbits('Earth', 6371);
    expect(moon.orbit).toBeLessThan(5);
    expect(moon.size).toBeGreaterThan(0.45);
    expect(moon.size).toBeLessThan(0.7);
    const o = moonOrbits('Saturn', 58232);
    expect(o[0].orbit - o[0].size).toBeGreaterThan(2.35); // clear of the rings
    expect(o).toHaveLength(7);
    for (let i = 1; i < o.length; i++) expect(o[i].orbit - o[i - 1].orbit).toBeGreaterThan(o[i].size + o[i - 1].size);
  });
});
