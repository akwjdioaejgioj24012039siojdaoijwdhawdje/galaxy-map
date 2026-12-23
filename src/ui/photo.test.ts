import { describe, expect, it } from 'vitest';
import { cropFor, fileName, FRAMES, type FrameName } from './photo';

describe('photo mode', () => {
  it('keeps every frame inside the screen, in the middle and in shape', () => {
    for (const [w, h] of [[1920, 1080], [390, 844], [800, 800]])
      for (const f of Object.keys(FRAMES) as FrameName[]) {
        const c = cropFor(f, w, h);
        expect(c.x).toBeGreaterThanOrEqual(0);
        expect(c.y).toBeGreaterThanOrEqual(0);
        expect(c.x * 2 + c.w).toBeCloseTo(w);
        expect(c.y * 2 + c.h).toBeCloseTo(h);
        if (FRAMES[f]) expect(c.w / c.h).toBeCloseTo(FRAMES[f]);
      }
  });
  it('makes safe file names', () => {
    expect(fileName('TRAPPIST-1 e')).toBe('TRAPPIST-1 e.jpg');
    expect(fileName('a/b: "c"?')).toBe('a b c.jpg');
    expect(fileName('Sol', 'Raw')).toBe('Sol raw.tif');
    expect(fileName('../..')).toBe('Milky Way.jpg');
  });
});
