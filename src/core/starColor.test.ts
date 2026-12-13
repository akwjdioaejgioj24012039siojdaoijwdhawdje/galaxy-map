import { describe, expect, it } from 'vitest';
import { bpRpToRGB } from './starColor';

describe('bpRpToRGB', () => {
  it('returns white for unknown colour', () => {
    expect(bpRpToRGB(null)).toEqual([1, 1, 1]);
    expect(bpRpToRGB(NaN)).toEqual([1, 1, 1]);
  });

  it('is blue-ish for hot stars and red for cool stars', () => {
    const [r, , b] = bpRpToRGB(-0.3);
    expect(b).toBeGreaterThan(r);
    const [r2, g2, b2] = bpRpToRGB(4);
    expect(r2).toBeGreaterThan(g2);
    expect(g2).toBeGreaterThan(b2);
  });

  it('keeps red >= blue for bpRp >= 1 and red never decreases with redder colour', () => {
    let prevR = -1;
    for (let c = -0.5; c <= 4.5; c += 0.05) {
      const [r, g, b] = bpRpToRGB(c);
      for (const v of [r, g, b]) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
      expect(r).toBeGreaterThanOrEqual(prevR - 1e-9);
      prevR = r;
      if (c >= 1) expect(r).toBeGreaterThanOrEqual(b);
    }
  });
});
