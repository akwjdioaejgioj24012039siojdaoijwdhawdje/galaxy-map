import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { aimOf, dirOf, facing, inLight, landfall, leanOf, levelling, pullOf, shipSpeed, standing, steepest, turnFor } from './spaceFlight';
import { craftWay, trueWay } from './scale';

describe('flying between the ground and space', () => {
  it('goes slowly close to a world and fast far from it', () => {
    expect(shipSpeed(0.1, 1)).toBeLessThan(shipSpeed(1, 1));
    expect(shipSpeed(1, 1)).toBeLessThan(shipSpeed(30, 1));
    expect(pullOf(0.05)).toBeGreaterThan(pullOf(3));
    expect(levelling(0.7)).toBe(0);
    expect(levelling(0.045)).toBe(1);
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
  it('never stops on the way down, with or without ground', () => {
    for (const ready of [true, false]) {
      let [gap, t] = [6, 0];
      while (gap > 0.0071 && t < 60) {
        const way = ready ? -1 : steepest(gap, 0.0071, false);
        const v = shipSpeed(gap, 1, way);
        expect(v).toBeGreaterThan(0.002);
        gap += v * way * 0.02;
        t += 0.02;
        if (!ready && way > -0.05) break;
      }
      expect(t).toBeLessThan(12);
    }
    expect(shipSpeed(0.5, 1, -0.5, 4)).toBeGreaterThan(shipSpeed(0.5, 1, -0.5, 0));
  });
});
