import { expect, it } from 'vitest';
import { growWeb, sinceText, yearsAt } from './cosmos';

it('tells the time since the beginning', () => {
  expect(sinceText(yearsAt(0))).toBe('Less than a second in');
  expect(sinceText(yearsAt(8))).toBe('3 minutes in');
  expect(sinceText(yearsAt(19))).toBe('380,000 years in');
  expect(sinceText(yearsAt(48))).toBe('280 million years in');
  expect(sinceText(yearsAt(120))).toBe('13.8 billion years in');
  for (let t = 1; t < 120; t++) expect(yearsAt(t)).toBeGreaterThanOrEqual(yearsAt(t - 1));
});
it('gathers matter where it was a little thicker', () => {
  const w = growWeb(10, 24);
  let sum = 0;
  let sq = 0;
  for (let i = 0; i < w.count; i++) {
    sum += w.pull[i * 4 + 3];
    sq += w.pull[i * 4 + 3] ** 2;
  }
  expect(Math.abs(sum / w.count)).toBeLessThan(0.35);
  expect(Math.sqrt(sq / w.count)).toBeGreaterThan(0.6);
  expect(Math.sqrt(sq / w.count)).toBeLessThan(1.4);
});
