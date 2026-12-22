import { describe, expect, it } from 'vitest';
import { placeMarker } from './marker';

const at = (x: number, y: number, z: number) => placeMarker({ x, y, z }, 2, 1, 1000, 500, 50);

describe('placeMarker', () => {
  it('puts a visible star at its projected pixel', () => {
    expect(at(0, 0, -1)).toMatchObject({ x: 500, y: 250, edge: false });
    expect(at(1, 0.5, -1)).toMatchObject({ x: 750, y: 125, edge: false });
  });
  it('pins a star outside the view to the nearest edge, pointing at it', () => {
    expect(at(10, 0, -1)).toMatchObject({ x: 950, y: 250, edge: true, angle: 0 });
    expect(at(0, 9, -1).y).toBeCloseTo(50);
  });
  it('never mirrors a star behind the camera into the view', () => {
    expect(at(0.1, 0, 1)).toMatchObject({ x: 950, edge: true });
    const p = at(0, 0, 1);
    expect(p.edge).toBe(true);
    expect(p.x).toBeCloseTo(500);
    expect(p.y).toBeCloseTo(450);
  });
});
