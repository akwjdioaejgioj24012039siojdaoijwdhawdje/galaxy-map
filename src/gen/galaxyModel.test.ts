import { describe, expect, it } from 'vitest';
import { armInfo, densityComponents, galactocentricToScene, sceneToGalactocentric, stellarDensity } from './galaxyModel';
import { GALACTIC_CENTER_SCENE } from '../core/coords';

describe('galactocentric frame', () => {
  it('puts the Sun at R=8178, phi=pi and round-trips', () => {
    const s = sceneToGalactocentric([0, 0, 0]);
    expect(s.R).toBeCloseTo(8178, 6);
    expect(Math.abs(s.phi)).toBeCloseTo(Math.PI, 6);
    const p = galactocentricToScene(5000, 1.2, 100);
    const q = sceneToGalactocentric(p);
    expect(q.R).toBeCloseTo(5000, 6);
    expect(q.phi).toBeCloseTo(1.2, 6);
    expect(q.z).toBeCloseTo(100, 6);
  });
});

describe('stellarDensity', () => {
  it('is about 0.1 stars/pc^3 at the Sun', () => {
    const d = stellarDensity([0, 0, 0]);
    expect(d).toBeGreaterThan(0.05);
    expect(d).toBeLessThan(0.15);
  });
  it('is finite and ~0 at (1e5, 0, 0)', () => {
    const d = stellarDensity([1e5, 0, 0]);
    expect(Number.isFinite(d)).toBe(true);
    expect(d).toBeGreaterThanOrEqual(0);
    expect(d).toBeLessThan(1e-9);
  });
  it('is finite and peaks at the Galactic Centre', () => {
    const d = stellarDensity(GALACTIC_CENTER_SCENE);
    expect(Number.isFinite(d)).toBe(true);
    expect(d).toBeGreaterThan(stellarDensity([4000, 0, 0]));
  });
  it('falls off away from the plane', () => {
    expect(stellarDensity([0, 1000, 0])).toBeLessThan(stellarDensity([0, 0, 0]) / 5);
  });
});

describe('spiral arms', () => {
  it('has arms crossing the Sun azimuth near R~7 kpc and R~9.8 kpc, and a gap at ~8.6 kpc', () => {
    const at = (R: number) => armInfo(R, Math.PI).arm;
    expect(at(7000)).toBeGreaterThan(0.9);
    expect(at(9770)).toBeGreaterThan(0.9);
    expect(at(8650)).toBeLessThan(0.2);
  });
  it('arms trail: moving outward along an arm goes against the clockwise rotation (phi increases)', () => {
    // at R=8000 the inner arm has moved to a larger phi than at R=7000
    let best = 0;
    let bestPhi = 0;
    for (let phi = Math.PI; phi < Math.PI + 1.2; phi += 0.001) {
      const a = armInfo(8000, phi).arm;
      if (a > best) [best, bestPhi] = [a, phi];
    }
    expect(bestPhi).toBeGreaterThan(Math.PI + 0.3);
  });
  it('arm factor and dust stay in [0,1] everywhere, also at the GC', () => {
    for (const R of [0, 1, 500, 3000, 8178, 20000, 1e5]) {
      for (const phi of [-3, -1, 0, 1, 3]) {
        const { arm, dust } = armInfo(R, phi);
        expect(arm).toBeGreaterThanOrEqual(0);
        expect(arm).toBeLessThanOrEqual(1);
        expect(dust).toBeGreaterThanOrEqual(0);
        expect(dust).toBeLessThanOrEqual(1);
      }
    }
    const c = densityComponents(GALACTIC_CENTER_SCENE);
    for (const v of Object.values(c)) expect(Number.isFinite(v)).toBe(true);
  });
});
