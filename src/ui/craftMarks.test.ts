import { describe, expect, it } from 'vitest';
import { apart, pathAhead } from './craftMarks';

it('a spacecraft’s path runs from the Sun past where it is now, then fades', () => {
  const p = pathAhead(172.8 / 206_264.8, 16.9);
  expect(p[0]).toEqual({ at: 0, light: 1 });
  expect(p[1].light).toBe(1);
  for (let i = 1; i < p.length; i++) expect(p[i].at).toBeGreaterThanOrEqual(p[i - 1].at);
  // Voyager 1 flies about 0.7 pc in 40,000 years
  expect(p[p.length - 1].at).toBeCloseTo(0.692, 2);
  expect(p[p.length - 1].light).toBe(0);
});

describe('apart', () => {
  it('leaves a mark where it is once it is clear of the Sun', () => {
    expect(apart([100, 100], [100, 300], [])).toEqual([100, 300]);
  });
  it('moves a mark that is on top of the Sun out along its own path', () => {
    const [x, y] = apart([100, 100], [103, 104], []);
    expect((y - 100) / (x - 100)).toBeCloseTo(4 / 3);
    expect(Math.hypot(x - 100, y - 100)).toBeGreaterThan(40);
  });
  it('keeps two marks from covering each other', () => {
    const a = apart([0, 0], [1, 0.1], []);
    const b = apart([0, 0], [1, 0.12], [a]);
    expect(Math.abs(b[0] - a[0])).toBeGreaterThanOrEqual(105);
  });
});
