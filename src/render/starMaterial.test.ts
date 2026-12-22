import { describe, expect, it } from 'vitest';
import { realStarFade } from './starMaterial';

describe('realStarFade', () => {
  it('is 1 within 6 kpc of the Sun, 0 beyond 20 kpc, and decreases smoothly between', () => {
    expect(realStarFade(0)).toBe(1);
    expect(realStarFade(6000)).toBe(1);
    expect(realStarFade(20000)).toBe(0);
    expect(realStarFade(45000)).toBe(0);
    let prev = 1;
    for (let d = 6000; d <= 20000; d += 500) {
      const f = realStarFade(d);
      expect(f).toBeLessThanOrEqual(prev);
      expect(f).toBeGreaterThanOrEqual(0);
      prev = f;
    }
    expect(realStarFade(13000)).toBeCloseTo(0.5, 5);
  });
  it('treats non-finite distances as far (no NaN alpha)', () => {
    expect(realStarFade(Number.NaN)).toBe(0);
    expect(realStarFade(Infinity)).toBe(0);
  });
});
