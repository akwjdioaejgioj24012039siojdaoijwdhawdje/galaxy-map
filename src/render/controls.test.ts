import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { flightAt, MAX_DISTANCE, MIN_DISTANCE } from './controls';

describe('flightAt', () => {
  const a = new Vector3(0, 0, 0);
  const b = new Vector3(8178, 20.8, 0);

  it('starts at the origin state and ends at the target state', () => {
    const s0 = flightAt(a, b, 10, 1, 0);
    expect(s0.focus.toArray()).toEqual([0, 0, 0]);
    expect(s0.distance).toBeCloseTo(10);
    const s1 = flightAt(a, b, 10, 1, 1);
    expect(s1.focus.x).toBeCloseTo(8178);
    expect(s1.distance).toBeCloseTo(1);
  });

  it('rises mid-flight on long hops and stays within distance limits', () => {
    const mid = flightAt(a, b, 10, 1, 0.5);
    expect(mid.distance).toBeGreaterThan(1000);
    for (let t = 0; t <= 1; t += 0.05) {
      const s = flightAt(a, new Vector3(1e6, 0, 0), 1e-9, 1e9, t);
      expect(Number.isFinite(s.distance)).toBe(true);
      expect(s.distance).toBeGreaterThanOrEqual(MIN_DISTANCE);
      expect(s.distance).toBeLessThanOrEqual(MAX_DISTANCE);
    }
  });

  it('does not rise or produce NaN for a zero-length hop', () => {
    const s = flightAt(a, a, 1, 1, 0.5);
    expect(s.distance).toBeCloseTo(1);
    expect(s.focus.toArray()).toEqual([0, 0, 0]);
  });
});
