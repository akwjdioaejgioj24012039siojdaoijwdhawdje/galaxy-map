import { describe, expect, it } from 'vitest';
import { WAVES } from '../core/battle';
import { clock, ease, roll } from './battle';
import { FOES, friend } from './foes';
import { SHIPS } from './ships';

describe('what is written in a battle', () => {
  it('names every wave, in words that fit its numbers', () => {
    expect(WAVES.map((_, i) => roll(i, 0))).toEqual(['3 Darts', '3 Darts and 2 Talons', '2 Darts, 3 Talons and 1 Red Talon', '3 Darts, 2 Talons and the warship Anvil']);
    expect(roll(0, 2)).toBe('5 Darts');
  });
  it('writes the time as minutes and seconds', () => {
    expect([0, 65.9, 600].map(clock)).toEqual(['0:00', '1:05', '10:00']);
  });
  it('steers calmly around the middle and fully at the edge', () => {
    expect(ease(0.04)).toBeCloseTo(0);
    expect(ease(1)).toBe(1);
    expect(ease(-0.5)).toBeCloseTo(-ease(0.5));
    expect(ease(0.5)).toBeLessThan(0.5);
  });
});

describe('the ships of a battle', () => {
  const all = [...Object.values(FOES), ...SHIPS.map(friend)];
  it('have no broken corners, and a flame behind every engine', () => {
    for (const l of all) {
      const g = l.geometry();
      expect([...g.getAttribute('position').array].every(Number.isFinite)).toBe(true);
      g.computeBoundingBox();
      for (const [x, , z, r] of l.engines) {
        expect(z).toBeGreaterThan(0);
        expect(Math.abs(x) + r).toBeLessThan(g.boundingBox!.max.x + 0.5);
      }
    }
  });
});
