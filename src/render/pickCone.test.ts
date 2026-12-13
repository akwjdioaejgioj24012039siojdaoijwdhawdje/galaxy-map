import { describe, expect, it } from 'vitest';
import { Ray, Vector3 } from 'three';
import { ConePick } from './pickCone';

const ray = new Ray(new Vector3(0, 0, 0), new Vector3(1, 0, 0));

describe('ConePick', () => {
  it('ignores stars fainter than the shader magLimit even when closest to the ray', () => {
    const c = new ConePick(ray, 0.004);
    // m = 10 + 5 (log10 100 - 1) = 15 > 9
    expect(c.offer(100, 0.05, 0, 10, 9)).toBe(false);
    expect(c.found).toBe(false);
    // m = 5 <= 9
    expect(c.offer(100, 0.3, 0, 0, 9)).toBe(true);
    expect(c.bestMag).toBeCloseTo(5);
  });

  it('prefers the brightest apparent magnitude, then the nearest angle', () => {
    const c = new ConePick(ray, 0.004);
    c.offer(100, 0.1, 0, 3, 9); // m 8, angle 0.001
    expect(c.offer(100, 0.3, 0, 0, 9)).toBe(true); // m 5: brighter wins although further off the ray
    expect(c.offer(100, 0.2, 0, 1, 9)).toBe(false); // m 6
    expect(c.offer(100, 0.1, 0, 0, 9)).toBe(true); // same m, smaller angle
    expect(c.bestA2).toBeCloseTo(1e-6);
  });

  it('rejects stars outside the cone or behind the origin', () => {
    const c = new ConePick(ray, 0.004);
    expect(c.offer(100, 1, 0, -10, 9)).toBe(false); // 0.01 rad off
    expect(c.offer(-100, 0, 0, -10, 9)).toBe(false);
    expect(c.offer(0, 0, 0, -10, 9)).toBe(false);
  });

  it('culls spheres that cannot touch the cone, keeps ones that can', () => {
    const c = new ConePick(ray, 0.004);
    expect(c.mayHit(100, 0, 0, 1)).toBe(true);
    expect(c.mayHit(100, 50, 0, 10)).toBe(false);
    expect(c.mayHit(-100, 0, 0, 10)).toBe(false);
    expect(c.mayHit(5, 3, 0, 10)).toBe(true); // origin inside the sphere
    // a point at the sphere's surface inside the cone is never culled
    expect(c.mayHit(100, 0.3 + 5, 0, 5)).toBe(true);
  });
});
