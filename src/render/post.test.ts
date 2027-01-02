import { describe, expect, it } from 'vitest';
import { blend, glowSizes, LOOKS, STEPS } from './post';

describe('finishing touches', () => {
  it('halves the glow pictures from a quarter down, never below one pixel', () => {
    const s = glowSizes(1920, 1080);
    expect(s).toHaveLength(STEPS);
    expect(s[0]).toEqual([480, 270]);
    expect(s[1]).toEqual([240, 135]);
    expect(glowSizes(3, 3).flat().every((v) => v === 1)).toBe(true);
  });
  it('meets the look of space where the air ends', () => {
    expect(blend(LOOKS.earth, LOOKS.space, 0)).toEqual(LOOKS.earth);
    const top = blend(LOOKS.ground, LOOKS.space, 1);
    expect(top.deep).toBeCloseTo(LOOKS.space.deep);
    expect(top.contrast).toBeCloseTo(LOOKS.space.contrast);
  });
});
