import { describe, expect, it } from 'vitest';
import { distanceWords, holeSuns, shadowAngle, slowWords } from '../render/objectView';
import { OBJECTS, objectById, PLACES, spinText, widthText } from './objects';
import { periodDays, SMALL_BODIES, smallBody, smallBodyAt, smallBodyPath, VISITOR_EDGE_AU } from './smallBodies';

describe('near a black hole', () => {
  it('fills half the sky at one and a half times its size', () => {
    expect(shadowAngle(1.5)).toBeCloseTo(Math.PI / 2, 1);
    expect(shadowAngle(1.001)).toBeGreaterThan(3);
    expect(shadowAngle(30)).toBeCloseTo(0.085, 2);
  });
  it('tells how far the edge is and how time runs', () => {
    expect(holeSuns(objectById('sgr-a')!)).toBeCloseTo(4.3e6);
    expect(holeSuns(objectById('cyg-x1')!)).toBeCloseTo(17.5);
    expect(distanceWords(12.7e6)).toBe('13 million km');
    expect(slowWords(4 / 3)).toBe('One hour here is 2.0 hours back home.');
    expect(slowWords(30)).toBe('One hour here is 61 minutes back home.');
  });
});

describe('objects', () => {
  it('has unique ids and names, and places every object at its distance', () => {
    expect(new Set(OBJECTS.map((o) => o.id)).size).toBe(OBJECTS.length);
    expect(new Set(OBJECTS.map((o) => o.name)).size).toBe(OBJECTS.length);
    for (const o of OBJECTS) expect(Math.abs(Math.hypot(...o.pos) - o.distPc) / o.distPc, o.name).toBeLessThan(0.001);
    for (const id of PLACES) expect(objectById(id), id).toBeDefined();
  });
  it('puts them in the right part of the sky', () => {
    const dir = (id: string) => objectById(id)!.pos.map((v) => v / objectById(id)!.distPc);
    expect(dir('orion')[0]).toBeLessThan(-0.7); // away from the galactic centre
    expect(dir('tarantula')[1]).toBeLessThan(-0.4); // south of the disc
    expect(dir('m13')[1]).toBeGreaterThan(0.5); // north of it
    expect(dir('lagoon')[0]).toBeGreaterThan(0.98); // toward the centre
  });
  it('writes sizes and spins plainly', () => {
    expect(spinText(0.0334)).toBe('30 times a second');
    expect(spinText(7.06)).toBe('once every 7.1 seconds');
    expect(widthText(3.7)).toBe('about 24 light-years');
  });
});

describe('small bodies', () => {
  const r = (p: readonly number[]) => Math.hypot(...p);
  it('gives known periods', () => {
    const years = (n: string) => periodDays(smallBody(n)!)! / 365.25;
    expect(years('Ceres')).toBeCloseTo(4.6, 1);
    expect(years('Halley’s Comet')).toBeGreaterThan(74);
    expect(years('Halley’s Comet')).toBeLessThan(78);
    expect(years('Comet Encke')).toBeCloseTo(3.3, 1);
    expect(periodDays(smallBody('3I/ATLAS')!)).toBeNull();
  });
  it('is closest to the Sun at its perihelion, and never closer', () => {
    for (const b of SMALL_BODIES) {
      expect(r(smallBodyAt(b, -b.t0)), b.name).toBeCloseTo(b.q, 3);
      for (let d = 0; d < 4000; d += 37) {
        const x = r(smallBodyAt(b, d));
        expect(x).toBeGreaterThan(b.q - 1e-6);
        if (b.e > 1) expect(x).toBeLessThan(VISITOR_EDGE_AU + 0.1);
      }
    }
  });
  it('keeps every body on its drawn path and tilted by its inclination', () => {
    for (const b of SMALL_BODIES) {
      const path = smallBodyPath(b, 4000);
      const p = smallBodyAt(b, 10);
      expect(Math.min(...path.map((q) => Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]))), b.name).toBeLessThan(0.02 * Math.max(1, r(p)));
      const top = Math.max(...path.map((q) => Math.abs(q[1]) / r(q)));
      expect(top).toBeLessThan(Math.sin((b.inc * Math.PI) / 180) + 1e-6);
    }
  });
});
