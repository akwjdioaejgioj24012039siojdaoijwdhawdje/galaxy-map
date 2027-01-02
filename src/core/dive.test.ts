import { describe, expect, it } from 'vitest';
import { daylightAt, depthAt, DIVES, pressureAt, warmthAt, wayDown } from './dive';

describe('dives', () => {
  it('only ever go down, and never through the sea floor', () => {
    for (const d of Object.values(DIVES)) {
      let before = 0;
      for (let t = 0; t <= d.seconds; t += 0.25) {
        const now = depthAt(d, t);
        expect(now).toBeGreaterThanOrEqual(before - 1e-6);
        expect(now).toBeLessThan(d.floor);
        before = now;
      }
      expect(depthAt(d, 0)).toBe(0);
      expect(d.floor - depthAt(d, d.arrives)).toBeLessThan(30);
    }
  });
  it('have the pressure of the sea tables: 10,000 dbar at 9,713 m', () => {
    expect(pressureAt(0)).toBeCloseTo(1.013);
    expect(pressureAt(9712.65)).toBeCloseTo(1001, 0);
  });
  it('get dark and cold', () => {
    expect(daylightAt(200)).toBeCloseTo(0.01, 2);
    expect(warmthAt(DIVES.mariana, 0)).toBe(29);
    expect(warmthAt(DIVES.mariana, 20_000)).toBe(2.5);
  });
  it('tell how long the way down takes', () => {
    expect(wayDown(0)).toBe('At the surface');
    expect(wayDown(10)).toBe('Less than a minute down');
    expect(wayDown(3800)).toBe('About 1 h 10 min down');
    expect(wayDown(10_935)).toBe('About 3 h 23 min down');
  });
});
