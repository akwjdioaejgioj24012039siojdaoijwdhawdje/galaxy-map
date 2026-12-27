import { expect, it } from 'vitest';
import { CRASH, merge, MISS } from './milkomeda';

it('crashes and becomes one, or slips past', () => {
  const crash = merge(40, CRASH);
  expect(crash.first.at).toBeGreaterThan(3.5);
  expect(crash.first.at).toBeLessThan(5);
  expect(crash.first.kpc).toBeLessThan(60);
  expect(crash.one).toBeGreaterThan(crash.first.at);
  expect(crash.one).toBeLessThan(9);
  const miss = merge(40, MISS);
  expect(miss.first.kpc).toBeGreaterThan(130);
  expect(miss.one).toBeNull();
});
