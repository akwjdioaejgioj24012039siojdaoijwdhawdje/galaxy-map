import { describe, expect, it } from 'vitest';
import { classifyPlanet, planetSeed } from '../core/planetClass';
import { placeFromHash, placeToHash } from '../ui/shareLink';
import { BARRED, GO_AWAY, HIDDEN_STARS, hiddenNamed, isBarred } from './hidden';
import { generatePlanets } from './planets';

describe('hidden stars', () => {
  it('has eight, each in a place of its own and with planets', () => {
    expect(HIDDEN_STARS).toHaveLength(8);
    expect(new Set(HIDDEN_STARS.map((s) => s.id)).size).toBe(8);
    for (const s of HIDDEN_STARS) {
      expect(generatePlanets(s).length).toBeGreaterThan(0);
      for (const t of HIDDEN_STARS) if (t !== s) expect(Math.hypot(...s.pos.map((c, k) => c - t.pos[k]))).toBeGreaterThan(20);
    }
  });
  it('has one in Andromeda', () => {
    expect(HIDDEN_STARS.filter((s) => s.galaxy).map((s) => s.name)).toEqual(['Seravilyn']);
  });
  it('is found by the whole name only', () => {
    expect(hiddenNamed(' SERAVILYN ')?.star.name).toBe('Seravilyn');
    expect(hiddenNamed('seravil')).toBeNull();
    expect(hiddenNamed('vcdi')?.body).toBe(BARRED);
    expect(hiddenNamed('')).toBeNull();
  });
  it('has four planets round Erythselis, each of its own kind', () => {
    const star = HIDDEN_STARS.find((s) => s.name === 'Erythselis')!;
    const four = generatePlanets(star);
    expect(four.map((p) => p.name)).toEqual(['beny', 'bill', 'mami', 'ragy']);
    expect(new Set(four.map((p) => classifyPlanet(p))).size).toBe(4);
    for (const p of four) expect(hiddenNamed(p.name)).toMatchObject({ body: p.name, star: { name: 'Erythselis' } });
  });
  it('can be linked to', () => {
    for (const star of HIDDEN_STARS) {
      const ref = { kind: 'gen' as const, star };
      const hash = placeToHash({ ref }, star.name!, [])!;
      expect(hash).toMatch(/^[a-z0-9-]+$/);
      expect(placeFromHash(hash, [], () => [])).toEqual({ ref });
    }
  });
  it('knows the planet that turns everyone away', () => {
    expect(GO_AWAY).toBe('VCDI says go away');
    expect(isBarred({ seed: planetSeed(BARRED) })).toBe(true);
    expect(isBarred({ seed: planetSeed('Earth') })).toBe(false);
  });
});
