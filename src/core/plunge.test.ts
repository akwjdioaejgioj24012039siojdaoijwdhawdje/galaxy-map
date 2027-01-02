import { describe, expect, it } from 'vitest';
import { CRUSH_KM, FALL_S, heightAt, JUPITER_R, MOMENTS, pressureIn, sunIn, warmthIn, windIn } from './plunge';

describe('the fall into Jupiter', () => {
  it('only ever goes down, and ends near the middle', () => {
    for (let t = 1; t <= FALL_S; t++) expect(heightAt(t)).toBeLessThanOrEqual(heightAt(t - 1) + 1e-6);
    expect(heightAt(MOMENTS.crush)).toBeCloseTo(-CRUSH_KM, 0);
    expect(heightAt(FALL_S)).toBeGreaterThan(-JUPITER_R);
  });
  it('agrees with what the Galileo probe measured', () => {
    expect(warmthIn(0)).toBeCloseTo(166, 0);
    expect(pressureIn(0)).toBeCloseTo(1, 1);
    // its last words: 23 bar and 153 °C
    expect(Math.abs(pressureIn(132) - 22.5)).toBeLessThan(1.5);
    expect(Math.abs(warmthIn(132) - 273 - 153)).toBeLessThan(6);
    expect(Math.abs(pressureIn(-47) - 0.1)).toBeLessThan(0.03); // where its parachute opened
    expect(windIn(60)).toBeCloseTo(610, 0);
  });
  it('gets hotter and tighter all the way, without jumps', () => {
    let [p, w] = [0, 0];
    for (let d = -24; d < JUPITER_R; d += d < 5000 ? 10 : 100) {
      const [a, b] = [pressureIn(d), warmthIn(d)];
      expect(a).toBeGreaterThan(p);
      expect(b).toBeGreaterThanOrEqual(w);
      if (p > 1) expect(a / p).toBeLessThan(1.45);
      [p, w] = [a, b];
    }
    expect(p).toBeGreaterThan(3.5e7);
    expect(pressureIn(10_500)).toBeGreaterThan(8e5); // hydrogen turns into a metal round here
  });
  it('gets dark', () => {
    expect(sunIn(-100)).toBe(1);
    expect(sunIn(300)).toBe(0);
  });
});
