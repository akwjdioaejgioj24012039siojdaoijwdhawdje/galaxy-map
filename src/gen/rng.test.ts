import { describe, expect, it } from 'vitest';
import { hash3, hashString, mulberry32, poisson } from './rng';

describe('rng', () => {
  it('mulberry32 is deterministic and in [0,1)', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    for (let i = 0; i < 1000; i++) {
      const x = a();
      expect(x).toBe(b());
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });
  it('hash3 is a uint32 that differs for neighbours and sign', () => {
    const hs = new Set<number>();
    for (let x = -3; x <= 3; x++)
      for (let y = -3; y <= 3; y++)
        for (let z = -3; z <= 3; z++) {
          const h = hash3(x, y, z);
          expect(Number.isInteger(h) && h >= 0 && h < 2 ** 32).toBe(true);
          hs.add(h);
        }
    expect(hs.size).toBe(343);
  });
  it('hashString is FNV-1a', () => {
    expect(hashString('')).toBe(0x811c9dc5);
    expect(hashString('a')).toBe(0xe40c292c);
  });
  it('poisson has the right mean for small and large lambda and handles 0', () => {
    const r = mulberry32(7);
    expect(poisson(r, 0)).toBe(0);
    for (const lam of [0.5, 4, 25, 400]) {
      let t = 0;
      for (let i = 0; i < 4000; i++) t += poisson(r, lam);
      expect(t / 4000).toBeGreaterThan(lam * 0.93);
      expect(t / 4000).toBeLessThan(lam * 1.07);
    }
  });
});
