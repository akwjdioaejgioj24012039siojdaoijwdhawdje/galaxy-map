import { describe, expect, it } from 'vitest';
import { clockText, flightAt, flownAt, SECONDS, secondAt, sunAt, WHEN } from './ascent';

describe('the way up', () => {
  it('goes through the heights that were measured', () => {
    expect(flightAt(WHEN.cutoff).height / 1000).toBeCloseTo(66.1, 0);
    expect(flightAt(WHEN.orbit).height / 1000).toBeCloseTo(191, 0);
    expect(flightAt(WHEN.orbit).way / 1000).toBeCloseTo(2705, 0);
  });
  it('hardly ever sinks before orbit (48 metres at the end, as measured), and never goes back', () => {
    for (let g = 1; g < 709; g++) {
      expect(flightAt(g + 1).height).toBeGreaterThanOrEqual(flightAt(g).height - 12);
      expect(flightAt(g + 1).way).toBeGreaterThanOrEqual(flightAt(g).way);
    }
  });
  it('moves as fast as its speed says', () => {
    for (const g of [30, 50, 75, 110, 150, 250, 350, 500, 620]) {
      const [a, b] = [flightAt(g - 1), flightAt(g + 1)];
      const v = Math.hypot(b.height - a.height, b.way - a.way) / 2;
      expect(v / flightAt(g).speed, `second ${g}`).toBeGreaterThan(0.72);
      expect(v / flightAt(g).speed, `second ${g}`).toBeLessThan(1.35);
    }
  });
  it('shows the flight from start to end without turning back', () => {
    for (let t = 0; t < SECONDS; t += 0.5) expect(flownAt(t + 0.5)).toBeGreaterThan(flownAt(t));
    expect(flownAt(secondAt(WHEN.skirt))).toBeCloseTo(WHEN.skirt, 2);
  });
  it('tells the time', () => {
    expect(clockText(-8.4)).toBe('T−00:09');
    expect(clockText(162.3)).toBe('T+02:42');
  });
  it('has the sun in the east in the morning', () => {
    const [e, u, s] = sunAt(0);
    expect(Math.hypot(e, u, s)).toBeCloseTo(1, 6);
    expect(e).toBeGreaterThan(0.7);
    expect((Math.asin(u) * 180) / Math.PI).toBeCloseTo(36, -1);
  });
});
