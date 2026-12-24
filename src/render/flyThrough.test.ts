import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { OBJECTS } from '../data/objects';
import { flyThrough, joinFrom } from './flyThrough';

describe('the way through a nebula', () => {
  it('starts on the Sun’s side, passes close to the middle and never jumps', () => {
    for (const o of OBJECTS.filter((x) => x.type === 'nebula')) {
      const way = flyThrough(o);
      const [eye, look, last] = [new Vector3(), new Vector3(), new Vector3()];
      const middle = new Vector3(...o.pos);
      way(0, eye, look);
      expect(eye.distanceTo(middle) / o.radiusPc!, o.name).toBeCloseTo(2.7, 1);
      expect(eye.length()).toBeLessThan(middle.length());
      let least = Infinity;
      for (let i = 0; i <= 400; i++) {
        last.copy(eye);
        way(i / 400, eye, look);
        least = Math.min(least, eye.distanceTo(middle) / o.radiusPc!);
        expect(eye.distanceTo(last) / o.radiusPc!, `${o.name} ${i}`).toBeLessThan(0.05);
        expect(eye.distanceTo(look)).toBeGreaterThan(0.12 * o.radiusPc!);
      }
      expect(least, o.name).toBeLessThan(0.75);
    }
  });
  it('can set off from anywhere', () => {
    const [eye, look, from] = [new Vector3(), new Vector3(), new Vector3(1, 2, 3)];
    const way = joinFrom(flyThrough(OBJECTS.find((o) => o.id === 'orion')!), from, new Vector3());
    way(0, eye, look);
    expect(eye.distanceTo(from)).toBeLessThan(1e-9);
  });
});
