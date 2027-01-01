import { describe, expect, it } from 'vitest';
import { Ray, Vector3 } from 'three';
import { markerAlpha, MIN_PICK_ALPHA, SystemLayer, VISIBLE_PC } from './systemLayer';
import type { SystemRecord } from '../data/systems';

const sys = (name: string, z: number): SystemRecord => ({
  name,
  alt: [],
  pos: [0, 0, z],
  hyg: null,
  star: { spect: null, teff: null, mass: null, radius: null },
  planets: [],
});

describe('SystemLayer.pick', () => {
  // index 0 is skipped by the layer (Sun); 1 is near, 2 sits at the edge where the marker has faded out
  const layer = new SystemLayer([sys('Sun', 0), sys('Near', -50), sys('Edge', -(VISIBLE_PC - 0.2))]);
  const ray = (z: number) => new Ray(new Vector3(0, 0, z), new Vector3(0, 0, -1));

  it('alpha is ~0 at the fade edge and picking ignores such markers', () => {
    expect(markerAlpha(VISIBLE_PC - 0.2)).toBeLessThan(MIN_PICK_ALPHA);
    expect(markerAlpha(VISIBLE_PC)).toBe(0);
    expect(markerAlpha(10)).toBeCloseTo(0.2);
    expect(layer.pick(ray(0), 0.01)).toBe(1); // nearest visible one
    const edgeOnly = new SystemLayer([sys('Sun', 0), sys('Edge', -(VISIBLE_PC - 0.2))]);
    expect(edgeOnly.pick(ray(0), 0.01)).toBe(-1);
    expect(edgeOnly.pick(new Ray(new Vector3(0, 0, -100), new Vector3(0, 0, -1)), 0.01)).toBe(1);
  });

  it('rings all stars with planets when lit, but those with a star of their own in the map are picked as that star', () => {
    const far = new SystemLayer([sys('Sun', 0), sys('Far', -900), { ...sys('Star', -20), hyg: 7, planets: [{} as never] }]);
    expect(far.count).toBe(2);
    expect(far.pick(ray(0), 0.01)).toBe(-1);
    far.light(true);
    expect(far.pick(ray(0), 0.01)).toBe(1);
  });

  it('a selected marker stays pickable at any distance', () => {
    const l = new SystemLayer([sys('Sun', 0), sys('Edge', -(VISIBLE_PC - 0.2))]);
    l.setSelected(1);
    expect(l.pick(ray(0), 0.01)).toBe(1);
  });
});
