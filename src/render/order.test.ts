import { expect, it } from 'vitest';
import { layBehind } from './planetView';

it('a planet that is farther off is always drawn behind a nearer one, and behind the one you are at', () => {
  const at = [3, 40, 300, 900, 5000, 80000].map((far) => layBehind(far, 320, 510));
  expect(at).toEqual([...at].sort((a, b) => a - b));
  expect(at[0]).toBeGreaterThan(320);
  expect(at[5]).toBeLessThan(510);
});
