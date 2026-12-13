import { describe, expect, it } from 'vitest';
import { GEN_PLANET_FIELDS, generatePlanets } from './planets';
import { generateSector, type GenStar } from './sectors';

const stars: GenStar[] = [];
for (let i = 0; stars.length < 300; i++) stars.push(...generateSector(-60 + (i % 30), 0, Math.floor(i / 30)));

describe('generatePlanets', () => {
  it('is deterministic for the same star', () => {
    for (const s of stars.slice(0, 50)) expect(generatePlanets(s)).toEqual(generatePlanets({ ...s }));
  });
  it('gives 0-8 planets, with some variety across stars', () => {
    const counts = stars.map((s) => generatePlanets(s).length);
    for (const c of counts) {
      expect(c).toBeGreaterThanOrEqual(0);
      expect(c).toBeLessThanOrEqual(8);
    }
    expect(new Set(counts).size).toBeGreaterThan(3);
  });
  it('has systems.json planet shape with every field populated and listed in est', () => {
    let seen = 0;
    for (const s of stars) {
      const ps = generatePlanets(s);
      let lastA = 0;
      ps.forEach((p, k) => {
        seen++;
        expect(p.name).toBe(`${s.id} ${'bcdefghi'[k]}`);
        expect(p.method).toBeNull();
        expect(p.year).toBeNull();
        for (const f of GEN_PLANET_FIELDS) expect(p.est).toContain(f);
        for (const f of ['massE', 'radiusE', 'aAU', 'periodD', 'ecc', 'teqK'] as const) {
          expect(Number.isFinite(p[f])).toBe(true);
          expect(p[f]).toBeGreaterThanOrEqual(0);
        }
        expect(p.ecc).toBeLessThan(1);
        expect(p.aAU).toBeGreaterThan(lastA);
        lastA = p.aAU;
      });
    }
    expect(seen).toBeGreaterThan(50);
  });
});
