import { expect, it } from 'vitest';
import { FIRST_VOICE, NOW_YEAR, roughly, starsWithin, travelled } from './radioBubble';

it('has come 120 light-years and passed about 16,000 stars', () => {
  const ly = travelled(FIRST_VOICE, NOW_YEAR);
  expect(ly).toBeCloseTo(120, 1);
  expect(roughly(starsWithin(ly))).toBe('17,000');
  expect(starsWithin(4)).toBeLessThan(1.5);
  expect(travelled(1974, 1950)).toBe(0);
});
