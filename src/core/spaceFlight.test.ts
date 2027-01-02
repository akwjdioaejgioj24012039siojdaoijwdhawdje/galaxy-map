import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { aimOf, boosted, dirOf, evening, facing, flyingTime, inLight, landfall, leanOf, levelling, moonAt, pullOf, shipSpeed, standing, steepest, turnFor, waiting, wayRound } from './spaceFlight';
import { craftWay, trueWay } from './scale';

describe('boost', () => {
  it('helps a lot near a world, less in the open, and never less than nothing', () => {
    expect(boosted(0, 1)).toBe(1);
    expect(boosted(1, 0.1)).toBeCloseTo(2.5);
    expect(boosted(1, 30)).toBeCloseTo(1.5);
  });
});

describe('flying between the ground and space', () => {
  it('goes slowly close to a world and fast far from it', () => {
    expect(shipSpeed(0.1, 1)).toBeLessThan(shipSpeed(1, 1));
    expect(shipSpeed(1, 1)).toBeLessThan(shipSpeed(30, 1));
    expect(pullOf(0.05)).toBeGreaterThan(pullOf(3));
    expect(levelling(0.7)).toBe(0);
    expect(levelling(0.045)).toBe(1);
  });
  it('puts a moon where its star stands over the meridian it stood over on the ground', () => {
    const star = new Vector3(-0.7, 0, 0.5).normalize();
    for (const noon of [-2, 0.3, 1.5]) {
      const a = moonAt(star, noon);
      // the middle of the map looks to the planet, at -(cos a, 0, sin a)
      const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI - a);
      expect(new Vector3(1, 0, 0).applyQuaternion(turn).angleTo(new Vector3(-Math.cos(a), 0, -Math.sin(a)))).toBeLessThan(1e-6);
      const seen = star.clone().applyQuaternion(turn.invert());
      expect(Math.cos(Math.atan2(-seen.z, seen.x) - noon)).toBeCloseTo(1, 6);
    }
  });
  it('jumps round what is in the way', () => {
    const on = (a: Vector3, b: Vector3, c: Vector3, d: Vector3, t: number): Vector3 => a.clone().multiplyScalar((1 - t) ** 3).addScaledVector(b, 3 * (1 - t) ** 2 * t).addScaledVector(c, 3 * (1 - t) * t * t).addScaledVector(d, t ** 3);
    const least = (a: Vector3, d: Vector3, [b, c]: [Vector3, Vector3], o: Vector3): number => Math.min(...Array.from({ length: 2001 }, (_, i) => on(a, b, c, d, i / 2000).distanceTo(o)));
    const star = { at: new Vector3(), size: 0.3 };
    const [a, b] = [new Vector3(-8, 0, 0.1), new Vector3(14, 0, 0)];
    expect(least(a, b, wayRound(a, b, null, [star]), star.at)).toBeGreaterThan(0.45);
    // from low over one side of a world to something on its other side
    const home = { at: new Vector3(-8, 0, 0), size: 0.1 };
    const c = new Vector3(-8.103, 0, 0);
    expect(least(c, b, wayRound(c, b, home, []), home.at)).toBeGreaterThan(0.1);
  });
  it('says how long the way takes', () => {
    expect(flyingTime(10, 0.1, 1)).toBeGreaterThan(flyingTime(5, 0.1, 1));
    expect(flyingTime(10, 0.1, 0.4)).toBeGreaterThan(flyingTime(10, 0.1, 1));
    expect(flyingTime(10, 0.1, 1)).toBeLessThan(60);
  });
  it('points the ship where it should, belly down', () => {
    const q = facing(new Vector3(1, 0.2, 0), new Vector3(0, 1, 0));
    const way = new Vector3(0, 0, -1).applyQuaternion(q);
    expect(way.angleTo(new Vector3(1, 0.2, 0))).toBeLessThan(1e-5);
    expect(Math.abs(leanOf(q, new Vector3(0, 1, 0)))).toBeLessThan(1e-5);
  });
  it('gives the same direction back', () => {
    for (const d of [new Vector3(1, 0.5, -2), new Vector3(-3, -1, 0.2)]) {
      const { yaw, pitch } = aimOf(d.clone().normalize());
      expect(dirOf(yaw, pitch).angleTo(d)).toBeLessThan(1e-5);
    }
  });
  it('knows where a ship comes down, and when it flies past', () => {
    const at = landfall(new Vector3(0, 0, 3), new Vector3(0, 0, -1), 1)!;
    expect(at.distanceTo(new Vector3(0, 0, 1))).toBeLessThan(1e-6);
    expect(landfall(new Vector3(0, 0, 3), new Vector3(0, 1, 0), 1)).toBeNull();
    expect(landfall(new Vector3(0, 0, 3), new Vector3(0, 0, 1), 1)).toBeNull();
  });
  it('turns a world so that the place you left is under you', () => {
    const frame = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 0.4);
    const lon = 77;
    const spot = (a: number): Vector3 => new Vector3(Math.cos((lon * Math.PI) / 180), 0, -Math.sin((lon * Math.PI) / 180)).applyAxisAngle(new Vector3(0, 1, 0), a).applyQuaternion(frame);
    const out = spot(1.234);
    expect(spot(turnFor(frame, out, lon)).angleTo(out)).toBeLessThan(1e-5);
  });
  it('stands the globe so that the land you leave is below you, north where north was', () => {
    const [up, north] = [new Vector3(0.3, 0.8, -0.2).normalize(), new Vector3(1, 0, 0.4)];
    north.addScaledVector(up, -north.dot(up)).normalize();
    const q = standing(up, north, 48.9, 2.3);
    const at = (lat: number, lon: number): Vector3 => new Vector3(Math.cos(lat) * Math.cos(lon), Math.sin(lat), -Math.cos(lat) * Math.sin(lon)).applyQuaternion(q);
    const [a, o] = [(48.9 * Math.PI) / 180, (2.3 * Math.PI) / 180];
    expect(at(a, o).angleTo(up)).toBeLessThan(1e-5);
    expect(at(a + 0.01, o).sub(at(a, o)).angleTo(north)).toBeLessThan(0.02);
    expect(at(a, o + 0.01).sub(at(a, o)).angleTo(north.clone().cross(up))).toBeLessThan(0.02);
  });
  it('is dark behind a world', () => {
    const sun = new Vector3(1, 0, 0);
    expect(inLight(new Vector3(-2, 0, 0), sun, 1)).toBeLessThan(0.05);
    expect(inLight(new Vector3(2, 0, 0), sun, 1)).toBeGreaterThan(0.95);
  });
  it('undoes the stretched ways round the Earth', () => {
    for (const r of [1.06, 1.5, 4, 6.6]) expect(trueWay(craftWay(r))).toBeCloseTo(r, 4);
  });
  it('turns level with a world from any tilt, slowly, and never the other way', () => {
    const up = new Vector3(0, 1, 0);
    for (const tilt of [0.1, -0.5, 2.9, -3.1]) {
      const q = facing(new Vector3(0.2, -0.3, -1), up).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), tilt));
      let last = Math.abs(leanOf(q, up));
      for (let t = 0; t < 14; t += 0.05) {
        const rate = evening(leanOf(q, up), 0.3);
        expect(Math.abs(rate)).toBeLessThan(0.7);
        q.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), rate * 0.05));
        const now = Math.abs(leanOf(q, up));
        expect(now).toBeLessThanOrEqual(last + 1e-9);
        last = now;
      }
      expect(last).toBeLessThan(0.02);
    }
    expect(evening(1, 3)).toBeCloseTo(0);
  });
  it('comes down without a stop and without a rush', () => {
    let [gap, t] = [3, 0];
    while (gap > 0.0071 && t < 90) {
      const way = steepest(gap, 0.0071);
      const v = shipSpeed(gap, 1, way);
      expect(v).toBeGreaterThan(0.002);
      gap += v * way * 0.02;
      t += 0.02;
    }
    expect(t).toBeGreaterThan(8);
    expect(t).toBeLessThan(25);
    expect(waiting(0.0071, 0.0071)).toBe(0);
    expect(waiting(0.1, 0.0071)).toBe(1);
    expect(shipSpeed(0.5, 1, -0.5, 4)).toBeGreaterThan(shipSpeed(0.5, 1, -0.5, 0));
  });
});
