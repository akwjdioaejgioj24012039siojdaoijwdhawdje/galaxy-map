import { describe, expect, it } from 'vitest';
import { brighterThan, faintestFor, pickBrightest, rank } from './brightest';

const bright = rank(new Uint8Array([200, 90, 255, 90, 10]), 150);

describe('the brightest stars', () => {
  it('come first', () => {
    expect([...bright.order]).toEqual([4, 1, 3, 2, 0]);
    // at 10 pc a star looks as bright as its absolute magnitude: stored 90 is -1
    expect(brighterThan(bright, 10, -1)).toBe(3);
    expect(brighterThan(bright, 10, -1.2)).toBe(1);
    expect(brighterThan(bright, 100, -1)).toBe(1);
  });
  it('share the room between groups near and far', () => {
    const groups = [{ ranked: bright, d: 10 }, { ranked: bright, d: 1000 }];
    for (const most of [1, 3, 5, 8, 10]) {
      const m = faintestFor(groups, most);
      const [near, far] = groups.map((g) => brighterThan(g.ranked, g.d, m));
      expect(near + far).toBeLessThanOrEqual(most);
      expect(near).toBeGreaterThanOrEqual(far);
    }
    expect(brighterThan(bright, 10, faintestFor(groups, 100))).toBe(5);
  });
  it('are picked by how they look from the camera', () => {
    const pos = new Float32Array([10, 0, 0, 0, 100, 0, 0, 0, 20]);
    const mag = new Float32Array([5, 1, 5]);
    const out = new Uint32Array(3);
    expect(pickBrightest(pos, mag, [0, 0, 0], 1, out).n).toBe(1);
    expect(out[0]).toBe(0);
    expect(pickBrightest(pos, mag, [0, 99, 0], 1, out).n).toBe(1);
    expect(out[0]).toBe(1);
    expect(pickBrightest(pos, mag, [0, 0, 0], 9, out).n).toBe(3);
  });
});
