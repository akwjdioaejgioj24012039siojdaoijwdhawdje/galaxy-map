import { describe, it, expect } from 'vitest';
import { equatorialToScene, GALACTIC_CENTER_SCENE } from './coords';

const close = (a: number[], b: number[], tol: number) =>
  a.forEach((v, i) => expect(Math.abs(v - b[i])).toBeLessThan(tol));

describe('equatorialToScene', () => {
  it('maps the Galactic Centre direction to +X', () => {
    close(equatorialToScene(266.40499, -28.93617, 8178), [8178, 0, 0], 5);
  });
  it('maps the North Galactic Pole to +Y', () => {
    close(equatorialToScene(192.85948, 27.12825, 1), [0, 1, 0], 1e-4);
  });
  it('maps zero distance to the origin', () => {
    close(equatorialToScene(0, 0, 0), [0, 0, 0], 1e-12);
  });
  it('exposes the Galactic Centre constant', () => {
    expect(GALACTIC_CENTER_SCENE).toEqual([8178, 20.8, -0]);
  });
});
