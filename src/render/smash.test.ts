import { describe, expect, it } from 'vitest';
import { Group, Mesh, PerspectiveCamera, Color, Vector3 } from 'three';
import { brokenBall, Smash, strike, type Target, type Wound } from './smash';

const world = (name: string): Target => {
  const group = new Group();
  const body = new Mesh();
  group.add(body);
  return { name, slot: 0, moon: '', obj: { group, body }, size: 1 };
};

describe('smashing worlds', () => {
  it('makes a wound bigger when it is hit again, and a new one elsewhere', () => {
    const w: Wound[] = [];
    strike(w, new Vector3(1, 0, 0), 0.1);
    const was = w[0].wide;
    strike(w, new Vector3(1, 0.01, 0), 0.5);
    expect(w).toHaveLength(1);
    expect(w[0].wide).toBeGreaterThan(was);
    strike(w, new Vector3(0, 1, 0), 0.1);
    expect(w).toHaveLength(2);
    for (let i = 0; i < 40; i++) strike(w, new Vector3(Math.cos(i), Math.sin(i * 1.7), Math.sin(i)), 0.01);
    expect(w.length).toBeLessThanOrEqual(10);
  });

  it('breaks a world once after enough fire, and brings it back', () => {
    const s = new Smash();
    const t = world('Mars');
    let broke = 0;
    s.onBreak = () => broke++;
    for (let i = 0; i < 40; i++) s.burn(t, new Vector3(1, 0, 0), 0.1, 3, 1);
    s.update(0.1, [t], new PerspectiveCamera(), 500, new Color(1, 1, 1));
    expect(broke).toBe(1);
    expect(s.gone('Mars')).toBe(true);
    expect(t.obj.group.visible).toBe(false);
    s.mend([t]);
    expect(s.any).toBe(false);
    expect(t.obj.group.visible).toBe(true);
  });

  it('cuts the ball into closed pieces', () => {
    const p = brokenBall(12, 3).getAttribute('position');
    // six times the volume, from the faces: the shell between the surface and the undersides
    let six = 0;
    const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
    for (let i = 0; i < p.count; i += 3) six += a.fromBufferAttribute(p, i).dot(b.fromBufferAttribute(p, i + 1).cross(c.fromBufferAttribute(p, i + 2)));
    expect(six / 6).toBeGreaterThan(1.5);
    expect(six / 6).toBeLessThan(4.19);
  });
});
