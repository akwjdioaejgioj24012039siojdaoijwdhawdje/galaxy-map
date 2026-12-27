import { expect, test } from 'vitest';
import { covered, ECLIPSE_S, MOON_SIZE, moonPath } from './eclipse';

test('how much the Moon hides', () => {
  expect(covered(3, 1, 1)).toBe(0);
  expect(covered(0, 1, 1.05)).toBe(1);
  expect(covered(0, 1, 0.5)).toBeCloseTo(0.25);
  expect(covered(1, 1, 1)).toBeCloseTo(0.391, 3);
});

test('it starts and ends with a whole Sun and is dark in the middle', () => {
  const at = (t: number): number => covered(Math.hypot(moonPath(t).x, moonPath(t).y), 1, MOON_SIZE);
  expect(at(0)).toBeLessThan(0.001);
  expect(at(ECLIPSE_S)).toBeLessThan(0.001);
  expect(at(33)).toBe(1);
  expect(at(49)).toBe(1);
  expect(at(31)).toBeLessThan(1);
});
