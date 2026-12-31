import { describe, expect, it } from 'vitest';
import { zoomGoal, type OnScreen } from './zoomGoal';

const at = (x: number, y: number, small = false, r = 4): OnScreen => ({ x, y, r, front: true, small });
const idle = { aimed: -1, fixed: -1, fallback: 2, atStar: false };
const bodies = [at(100, 100), at(160, 100), at(500, 300), at(520, 300, true)];

describe('what zooming in heads for', () => {
  it('is what was picked before, for every body and any pointer', () => {
    bodies.forEach((_, fixed) => bodies.forEach((b) => {
      expect(zoomGoal(bodies, b.x, b.y, { ...idle, fixed })).toBe(fixed);
      expect(zoomGoal(bodies, b.x, b.y, { ...idle, fixed, aimed: fixed })).toBe(fixed);
    }));
  });
  it('is the planet near the pointer at first', () => {
    expect(zoomGoal(bodies, 90, 130, idle)).toBe(0);
    expect(zoomGoal(bodies, 170, 90, idle)).toBe(1);
  });
  it('stays the same while the pointer only comes near something else', () => {
    expect(zoomGoal(bodies, 190, 110, { ...idle, aimed: 0 })).toBe(-1);
    expect(zoomGoal(bodies, 161, 101, { ...idle, aimed: 0 })).toBe(1);
  });
  it('is a small body only when that is pointed at', () => {
    expect(zoomGoal(bodies, 521, 301, idle)).toBe(3);
    expect(zoomGoal(bodies, 560, 300, idle)).toBe(2);
  });
  it('is the usual one in empty space or on the star', () => {
    expect(zoomGoal(bodies, 900, 900, idle)).toBe(2);
    expect(zoomGoal(bodies, 100, 100, { ...idle, atStar: true })).toBe(2);
  });
});
