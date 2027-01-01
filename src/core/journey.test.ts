import { describe, expect, it } from 'vitest';
import { between, clarity, dotRadius, ENTER_PC, FAR_OUT, sideways, STARLIGHT, starlight, toGalaxy, toSystem, turnShare } from './journey';

describe('from the galaxy to a system and back', () => {
  it('meets at the same place both ways', () => {
    expect(toSystem(ENTER_PC)).toBeCloseTo(FAR_OUT);
    expect(toGalaxy(toSystem(0.0051))).toBeCloseTo(0.0051);
  });
});

describe('sideways', () => {
  it('keeps the goal on screen all the way in', () => {
    // a planet 20 units from its star, first seen from 40: 27 degrees to the side at most
    for (let d = 40; d > 0.3; d *= 0.97) expect((20 * sideways(d, 0.5, 40)) / d).toBeLessThanOrEqual(0.5 + 1e-9);
    expect(sideways(0.5, 0.5, 40)).toBe(0);
    expect(sideways(90, 0.5, 40)).toBe(1);
  });
  it('has no leaps', () => {
    for (let d = 45; d > 0.3; d *= 0.99) expect(Math.abs(sideways(d, 0.5, 40) - sideways(d * 0.99, 0.5, 40))).toBeLessThan(0.025);
  });
});

it('between goes from 0 to 1', () => {
  expect(between(1, 2, 8)).toBe(0);
  expect(between(4, 2, 8)).toBeCloseTo(0.5);
  expect(between(9, 2, 8)).toBe(1);
});

it('a turn is finished on arrival, however it is cut up', () => {
  let [left, d] = [1, 30];
  for (const step of [0.9, 0.5, 0.8, 0.7, 0.6]) {
    const next = Math.max(2, d * step);
    left *= 1 - turnShare(d, next, 2);
    d = next;
  }
  for (; d > 2; d = Math.max(2, d * 0.8)) left *= 1 - turnShare(d, Math.max(2, d * 0.8), 2);
  expect(left).toBeCloseTo(0);
});

describe('planets on the way out', () => {
  it('never outgrow the system around them', () => {
    for (const overview of [6.25, 39.4, 113]) {
      let last = Infinity;
      for (let d = overview * 1.5; d < FAR_OUT; d *= 1.05) {
        // as wide as on screen: a part of the system's own width
        const part = dotRadius(1e-5, 0.02, d, overview, clarity(d, overview)) / overview;
        expect(part).toBeLessThanOrEqual(last);
        last = part;
      }
      expect(dotRadius(1e-5, 0.02, FAR_OUT, overview, clarity(FAR_OUT, overview))).toBe(1e-5);
    }
  });
  it('are all there while the system fills the view', () => {
    expect(clarity(39, 39)).toBe(1);
    expect(dotRadius(1e-5, 0.02, 30, 39, 1)).toBeCloseTo(0.6);
    expect(dotRadius(2, 0.02, 30, 39, 1)).toBe(2);
  });
});

describe('starlight', () => {
  it('dims the stars on the way in, without a jump where the system begins', () => {
    expect(starlight(FAR_OUT, 40)).toBe(1);
    expect(starlight(40, 40)).toBeLessThan(0.36);
    let last = 1;
    for (let d = FAR_OUT; d > 1; d *= 0.95) {
      const now = starlight(d, 40);
      expect(now).toBeLessThanOrEqual(last);
      expect(last - now).toBeLessThan(0.08);
      last = now;
    }
    expect(last).toBe(STARLIGHT);
  });
});
