import { describe, expect, it } from 'vitest';
import { apparentMag, estimateTeff, spectralClassFromTeff } from './starPhysics';

describe('estimateTeff', () => {
  it('gives a Sun-like temperature for the solar colour', () => {
    expect(Math.abs(estimateTeff(0.82)! - 5772)).toBeLessThan(300);
  });
  it('is monotonic (redder = cooler) and clamped', () => {
    let prev = Infinity;
    for (let c = -1; c <= 6; c += 0.05) {
      const t = estimateTeff(c)!;
      expect(t).toBeLessThanOrEqual(prev);
      expect(t).toBeGreaterThanOrEqual(2400);
      expect(t).toBeLessThanOrEqual(33000);
      prev = t;
    }
  });
  it('returns null for a missing colour', () => {
    expect(estimateTeff(null)).toBeNull();
    expect(estimateTeff(undefined)).toBeNull();
    expect(estimateTeff(NaN)).toBeNull();
  });
});

describe('spectralClassFromTeff', () => {
  it('classifies typical stars', () => {
    expect(spectralClassFromTeff(5772)).toBe('G2');
    expect(spectralClassFromTeff(9700)).toMatch(/^A/);
    expect(spectralClassFromTeff(3000)).toMatch(/^M/);
    expect(spectralClassFromTeff(40000)).toMatch(/^O/);
    expect(spectralClassFromTeff(1000)).toBe('M9');
  });
  it('says unknown for a missing temperature', () => {
    expect(spectralClassFromTeff(null)).toBe('unknown');
    expect(spectralClassFromTeff(NaN)).toBe('unknown');
  });
});

describe('apparentMag', () => {
  it('matches the distance modulus and clamps to 1 AU', () => {
    expect(apparentMag(4.83, 10)).toBeCloseTo(4.83);
    expect(apparentMag(4.83, 0)).toBeCloseTo(-26.74, 1);
  });
});
