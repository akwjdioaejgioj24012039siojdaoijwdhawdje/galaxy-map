import { expect, it } from 'vitest';
import { glowDrawn } from './galaxyGlow';

it('skips the glow when its exposure is ~0', () => {
  expect(glowDrawn(0)).toBe(false);
  expect(glowDrawn(1e-5)).toBe(false);
  expect(glowDrawn(0.05)).toBe(true);
  expect(glowDrawn(1.3)).toBe(true);
});
