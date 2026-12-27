import { expect, test } from 'vitest';
import { nightSky } from './nightSky';

const stars = { pos: new Float32Array([0, 0, 0, 2.64, 0, 0, 0, 100, 0]), bpRpQ: new Uint8Array(3), absMagQ: new Uint8Array([148, 114, 40]) };
const names = new Map([[0, { name: 'Sol', altNames: '' }], [1, { name: 'Sirius', altNames: 'HIP 32349' }], [2, { name: 'HIP 5', altNames: '' }]]);

test('from the Sun, Sirius is the brightest star and there is no sun among them', () => {
  const g = nightSky([0, 0, 0], stars, names);
  expect(g.sun).toBeNull();
  expect(g.stars.map((s) => s.name)).toEqual(['Sirius']);
  expect(g.stars[0].mag).toBeCloseTo(-1.5, 0);
});

test('from Sirius, our Sun is an ordinary star in the other direction', () => {
  const g = nightSky([2.64, 0, 0], stars, names);
  expect(g.stars).toEqual([]);
  expect(g.sun!.dir[0]).toBeCloseTo(-1);
  expect(g.sun!.mag).toBeCloseTo(1.9, 0);
  expect(g.sun!.ly).toBeCloseTo(8.6, 1);
});
