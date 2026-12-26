import { expect, it } from 'vitest';
import { tearStar, TORN_S } from './torn';

it('tears the star, lets half of it go and feeds the hole with the rest', () => {
  const f = tearStar(600);
  const s = (t: number): number => Math.round(t * 8);
  expect(f.tears / 8).toBeGreaterThan(2);
  expect(f.tears / 8).toBeLessThan(9);
  const far = (t: number): number => {
    let n = 0;
    for (let i = 0; i < f.count; i++) if (Math.hypot(f.at[(s(t) * f.count + i) * 4], f.at[(s(t) * f.count + i) * 4 + 2]) > 45) n++;
    return n / f.count;
  };
  expect(far(TORN_S)).toBeGreaterThan(0.25);
  expect(far(TORN_S)).toBeLessThan(0.75);
  expect(f.fed[s(f.tears / 8 + 4)]).toBeLessThan(0.05);
  expect(f.fed[s(24)]).toBeGreaterThan(0.03);
  expect(f.fed[s(34)]).toBeGreaterThan(0.08);
  expect(f.at.some((v) => !Number.isFinite(v))).toBe(false);
});
