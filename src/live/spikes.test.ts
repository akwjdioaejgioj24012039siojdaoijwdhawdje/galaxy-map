import { expect, it } from 'vitest';
import { calmSea, despike } from './spikes';

const N = 64;
const land = (f: (i: number, j: number) => number): Float32Array => Float32Array.from({ length: N * N }, (_, k) => f(k % N, Math.floor(k / N)));

it('takes out needles and pits between tall towers, and their feet', () => {
  const h = land((i, j) => 5 + Math.sin(i) + Math.cos(j));
  [h[20 * N + 20], h[20 * N + 21], h[40 * N + 9]] = [1150, 403, -1191];
  expect(despike(h, N, 124)).toBe(3);
  expect(Math.max(...h)).toBeLessThan(8);
  expect(Math.min(...h)).toBeGreaterThan(2);
});

it('leaves steep mountains and lone rocks as they are', () => {
  const alps = land((i, j) => 3000 - 110 * Math.hypot(i - 30, j - 30) + 200 * Math.sin(i * 0.7));
  const rock = land((i, j) => Math.max(0, 390 - 32 * Math.hypot(i - 30, j - 30)));
  expect(despike(alps, N, 30)).toBe(0);
  expect(despike(rock, N, 31)).toBe(0);
});

it('sinks mountains that stand in the sea and keeps real cliffs', () => {
  const sea = Uint8Array.from({ length: N * N }, (_, k) => (k % N > 30 ? 1 : 0));
  const cliff = land((i) => (i < 32 ? 200 : 0)); // the land reaches a point too far
  calmSea(cliff, sea, N, 38);
  expect(cliff[20 * N + 30]).toBe(200);
  expect(cliff[20 * N + 31]).toBe(-3);
  const ghost = land((i, j) => (Math.abs(j - 30) < 6 && i > 27 && i < 40 ? 300 : i < 31 ? 12 : 0));
  expect(calmSea(ghost, sea, N, 38)).toBeGreaterThan(90);
  expect(ghost[30 * N + 35]).toBe(-3);
  expect(Math.max(...ghost)).toBeLessThan(70);
});
