import { SHIPS } from './ships';
import { Color, Group, ShaderMaterial, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { Ribbon, TRAIL_LIFE, Trails } from './trails';

const ages = (r: Ribbon): number[] => {
  const a = r.mesh.geometry.getAttribute('aTrail');
  const n = r.mesh.geometry.drawRange.count / 6 + 1;
  return Array.from({ length: n }, (_, i) => a.getY(i * 2));
};

describe('trails', () => {
  it('starts at the ship and gets older along its length', () => {
    const r = new Ribbon();
    let t = 0;
    for (let i = 0; i < 300; i++) r.add(new Vector3(0, 0, -i), (t += 1 / 60), 1 / 60, 1, 0);
    expect(r.mesh.geometry.getAttribute('position').getZ(0)).toBe(-299);
    const a = ages(r);
    expect(a[0]).toBeCloseTo(0);
    expect(a).toEqual([...a].sort((x, y) => x - y));
    expect(a.at(-1)).toBeGreaterThan(0.95);
    expect(r.mesh.visible).toBe(true);
  });
  it('is gone some time after the engines stop', () => {
    const r = new Ribbon();
    for (let t = 0; t < 2; t += 0.02) r.add(new Vector3(t, 0, 0), t, 0.02, 1, 0);
    for (let t = 2; t < 2.2 + TRAIL_LIFE * 1.3; t += 0.02) r.add(new Vector3(t, 0, 0), t, 0.02, 0, 0);
    expect(r.mesh.visible).toBe(false);
  });
  it('draws no line across the land when the ship is moved', () => {
    const t = new Trails({}, () => new ShaderMaterial(), new Color());
    const ship = new Group();
    const s = { thrust: 1, strain: 0, air: 1, low: 0, ground: 0, pixels: 600, dust: new Color() };
    for (let i = 0; i < 60; i++) t.update(1 / 60, ship, SHIPS[0], s);
    ship.position.set(9000, 0, 0);
    t.update(1 / 60, ship, SHIPS[0], s);
    expect(t.group.children.slice(0, 4).every((m) => !m.visible)).toBe(true);
  });
});
