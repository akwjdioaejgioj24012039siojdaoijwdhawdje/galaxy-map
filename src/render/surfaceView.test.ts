import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { MOONS } from '../data/moons';
import { bodyFacts, canLand, moonSite } from './surfaceView';
import { smallToSys } from './systemView';
import { SMALL_BODIES } from '../data/smallBodies';

describe('landing', () => {
  it('works out gravity for moons and small bodies', () => {
    const moon = bodyFacts({} as never, MOONS[0]);
    expect(moon.gravity).toBeCloseTo(0.165, 2);
    for (const b of SMALL_BODIES) {
      const f = bodyFacts(smallToSys(b));
      expect(f.radiusKm, b.name).toBeGreaterThan(0.01);
      expect(f.gravity, b.name).toBeGreaterThan(0);
      expect(canLand(smallToSys(b))).toBe(true);
    }
    const ceres = bodyFacts(smallToSys(SMALL_BODIES[0]));
    expect(ceres.gravity).toBeGreaterThan(0.02);
    expect(ceres.gravity).toBeLessThan(0.05);
  });
  it('lands on a moon where its planet and the sun are both up, when they can be', () => {
    const planet = new Vector3(1, 0, 0);
    const site = moonSite(planet, new Vector3(0.3, 0.2, 1).normalize());
    expect(site.dot(planet)).toBeGreaterThan(0.2);
    expect(site.length()).toBeCloseTo(1);
  });
});
