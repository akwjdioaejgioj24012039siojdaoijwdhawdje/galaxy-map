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
  it('maps galactic l=90°, b=0 to -Z (scene Z = -galactic y)', () => {
    close(equatorialToScene(318.00439, 48.32964, 100), [0, 0, -100], 1e-3);
  });
  it('maps zero distance to the origin', () => {
    close(equatorialToScene(0, 0, 0), [0, 0, 0], 1e-12);
  });
  it('exposes the Galactic Centre constant', () => {
    expect(GALACTIC_CENTER_SCENE).toEqual([8178, 20.8, -0]);
  });
});
