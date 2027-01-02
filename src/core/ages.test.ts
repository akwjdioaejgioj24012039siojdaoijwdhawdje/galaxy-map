import { describe, expect, it } from 'vitest';
import tracks from '../data/ages.json';
import { ageAt, agoText, DOOM, DOOM_LONG, iceReach, ICE_AGES, layersAt, OLDEST, placeAt, plantsAt, secondOf, SECONDS, STEP } from './ages';

describe('the Earth through time', () => {
  it('goes from the oldest map to today without turning back', () => {
    expect(ageAt(0)).toBe(OLDEST);
    expect(ageAt(SECONDS)).toBe(0);
    for (let t = 0.1; t <= SECONDS; t += 0.1) expect(ageAt(t)).toBeLessThanOrEqual(ageAt(t - 0.1) + 1e-9);
  });
  it('finds the second of an age', () => {
    for (const a of [540, 400, 252, 200, 66, 50, 34, 1, 0.02]) expect(ageAt(secondOf(a))).toBeCloseTo(a, 6);
    expect(secondOf(66)).toBe(DOOM);
    expect(ageAt(DOOM + DOOM_LONG)).toBe(66);
  });
  it('mixes neighbouring maps and never jumps', () => {
    const count = OLDEST / STEP + 1 + ICE_AGES.length;
    const weights = (age: number): Map<number, number> => {
      const l = layersAt(age);
      expect(l.part).toBeGreaterThanOrEqual(0);
      expect(l.part).toBeLessThanOrEqual(1);
      expect(Math.max(l.a, l.b)).toBeLessThan(count);
      const m = new Map([[l.a, 1 - l.part]]);
      return m.set(l.b, (m.get(l.b) ?? 0) + l.part);
    };
    for (const age of [0.0025, 0.01, 0.04, 0.08, 5, 65, 250, 535]) {
      const [x, y] = [weights(age - 1e-7), weights(age + 1e-7)];
      for (const k of new Set([...x.keys(), ...y.keys()])) expect(Math.abs((x.get(k) ?? 0) - (y.get(k) ?? 0))).toBeLessThan(1e-3);
    }
    expect(layersAt(540).b).toBe(108);
  });
  it('has ice when there was ice', () => {
    expect(iceReach(300)[1]).toBeLessThan(60);
    expect(iceReach(100)).toEqual([91, 91]);
    expect(iceReach(20)[1]).toBeLessThan(72);
    expect(iceReach(20)[0]).toBeGreaterThan(84);
    expect(plantsAt(500)).toBe(0);
    expect(plantsAt(300)).toBe(1);
  });
  it('carries places with their continents', () => {
    const t = tracks as Record<string, number[]>;
    expect(placeAt(t.India, 0)![0]).toBeCloseTo(21, 0);
    expect(placeAt(t.India, 66)![0]).toBeLessThan(-10); // south of the equator
    expect(placeAt(t.Mumbai, 120)![0]).toBeLessThan(-35);
    const [lat, lon] = placeAt(t._crater, 66)!;
    expect(lat).toBeGreaterThan(15);
    expect(lat).toBeLessThan(35);
    expect(lon).toBeLessThan(-60);
    expect(placeAt(t.Tokyo, 400)).toBeNull();
  });
  it('says when it is', () => {
    expect(agoText(252.3)).toBe('252 million years ago');
    expect(agoText(0.0212)).toBe('21,000 years ago');
    expect(agoText(0)).toBe('Today');
  });
});
