import { expect, it } from 'vitest';
import { density, owns, type Quarter } from './townHouses';

const town = (x: number, own: number): Quarter => ({ x, z: 0, radius: 3000, own, people: 500, town: {} as never });

it('gives every spot between two towns to one of them only', () => {
  const all = [town(0, 0.2), town(2500, 0.7), town(900, 0.45)];
  let shared = 0;
  for (let x = -3000; x < 5500; x += 130) for (let z = -2800; z < 2800; z += 170) {
    const theirs = all.filter((q) => density(x, z, q) >= 0.45);
    if (theirs.length > 1) shared++;
    if (theirs.length) expect(theirs.filter((q) => owns(x, z, q, all)).length).toBe(1);
  }
  expect(shared).toBeGreaterThan(50); // they do meet
});
