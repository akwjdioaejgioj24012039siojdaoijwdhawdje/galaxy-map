import { describe, expect, it } from 'vitest';
import { climateOf, spell } from './weather';

const air = { density: 0.9, horizon: [0.8, 0.6, 0.4] as [number, number, number] };

describe('weather', () => {
  it('has none where there is no air', () => {
    expect(climateOf('desert', { ...air, density: 0 }, null)).toBeNull();
    expect(climateOf('unknown-rocky', { ...air, density: 0 }, 'Moon')).toBeNull();
  });
  it('fits the world', () => {
    expect(climateOf('desert', air, null)?.kind).toBe('dust');
    expect(climateOf('ocean', air, null)?.kind).toBe('rain');
    expect(climateOf('ice', air, null)?.kind).toBe('snow');
    expect(climateOf('desert', air, 'Mars')?.known).toBeTruthy();
    expect(climateOf('desert', air, 'Titan')?.storm).toBe('Methane rain');
  });
  it('starts calm, gets bad and clears up again', () => {
    for (const seed of [1, 480, 999]) {
      expect(spell(0, seed)).toBe(0);
      const all = Array.from({ length: 600 }, (_, t) => spell(t, seed));
      expect(Math.max(...all)).toBeGreaterThan(0.8);
      expect(all.filter((v) => v === 0).length).toBeGreaterThan(100);
      expect(all.every((v) => v >= 0 && v <= 1)).toBe(true);
    }
  });
});
