import { BoxGeometry, InstancedMesh, Matrix4, MeshBasicMaterial, PerspectiveCamera, Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { compact, Herd, type Member } from './herd';
import { Sight, Skyline } from './sight';

const north = (): PerspectiveCamera => new PerspectiveCamera(60, 1.6, 0.1, 1e5); // looks along -z

describe('what is in view', () => {
  it('keeps what is ahead and drops what is behind or beside you', () => {
    const s = new Sight().look(north(), new Vector3(), 0);
    expect(s.aside(0, -50, 1)).toBe(false);
    expect(s.aside(0, 50, 1)).toBe(true);
    expect(s.aside(200, -50, 1)).toBe(true);
    expect(s.aside(0, 0.5, 1)).toBe(false); // you stand in it
    expect(s.square(-20, -100, 40, 0, 5)).toBe(true);
    expect(s.square(-20, 60, 40, 0, 5)).toBe(false);
  });
  it('drops nothing to the side when you look straight down', () => {
    const c = north();
    c.rotation.x = -Math.PI / 2;
    const s = new Sight().look(c, new Vector3(), 0);
    expect(s.aside(5, 5, 0.1)).toBe(false);
    expect(s.aside(-5, 5, 0.1)).toBe(false);
  });
  it('follows the curve of a small world', () => {
    const c = north();
    c.rotation.x = 0.55; // looks a little up: flat land far away is still below the view
    expect(new Sight().look(c, new Vector3(), 0).square(-50, -2100, 100, 0, 1200)).toBe(true);
    expect(new Sight().look(c, new Vector3(), 1e-3).square(-50, -2100, 100, 0, 1200)).toBe(false);
  });
});

describe('skyline', () => {
  const eye = new Vector3(0, 2, 0);
  it('hides land behind a wall of hills, not what rises over it or lies before it', () => {
    const s = new Skyline(0);
    s.update(eye, 1, (x, z) => (Math.hypot(x, z) > 180 && Math.hypot(x, z) < 260 ? 100 : 0));
    expect(s.hides(800, -50, 100, 20)).toBe(true);
    expect(s.hides(800, -50, 100, 900)).toBe(false);
    expect(s.hides(80, -20, 40, 20)).toBe(false);
  });
  it('sees through a gap in the hills', () => {
    const s = new Skyline(0);
    s.update(eye, 1, (x, z) => (Math.hypot(x, z) > 180 && Math.hypot(x, z) < 260 && Math.abs(Math.atan2(z, x)) > 0.1 ? 100 : 0));
    expect(s.hides(800, -50, 100, 20)).toBe(false);
    expect(s.hides(-900, -50, 100, 20)).toBe(true);
  });
});

describe('herd', () => {
  it('draws those in view first, far ones simpler, and all near ones for shadows', () => {
    const scene = new Scene();
    const m = new MeshBasicMaterial();
    const h = new Herd(compact(new BoxGeometry()), m, 10, { shape: new BoxGeometry(), material: m, from: 100 }, scene);
    const at = (x: number, z: number): Member => ({ m: new Matrix4().setPosition(x, 0, z), x, z, top: 1, wide: 1, tint: 0.5 });
    for (const p of [at(0, 30), at(0, -30), at(0, -200), at(0, 200)]) h.add(p);
    h.sort(new Sight().look(north(), new Vector3(), 0), { x: 0, z: 0 }, null, false);
    const [near, far] = scene.children as InstancedMesh[];
    expect([near.count, far.count]).toEqual([1, 1]);
    const first = new Matrix4();
    near.getMatrixAt(0, first);
    expect(first.elements[14]).toBe(-30);
    h.shadows = true;
    expect(near.count).toBe(2);
  });
  it('keeps a shape when it is packed smaller', () => {
    const [a, b] = [new BoxGeometry(3.3, 1, 0.7), compact(new BoxGeometry(3.3, 1, 0.7))];
    for (let i = 0; i < 24; i++) for (const n of ['position', 'normal']) expect(Math.abs(a.getAttribute(n).getX(i) - b.getAttribute(n).getX(i))).toBeLessThan(0.01);
  });
});
