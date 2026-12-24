import { describe, expect, it } from 'vitest';
import { fateOf, lookAt, novaMag, SHOW_S, stagesOf } from './stellarFate';

describe('how stars end', () => {
  it('tells heavy stars from light ones', () => {
    const betelgeuse = fateOf({ absMag: -5.5, teff: 3600 })!;
    expect(betelgeuse).toMatchObject({ kind: 'supernova', leaves: 'neutron', giant: true });
    expect(betelgeuse.mass).toBeGreaterThan(10);
    expect(betelgeuse.mass).toBeLessThan(25);
    expect(fateOf({ absMag: 4.83, teff: 5770 })).toMatchObject({ kind: 'quiet', leaves: 'dwarf', when: 'in about 5 billion years' });
    expect(fateOf({ absMag: -0.3, teff: 4300 })).toMatchObject({ kind: 'quiet', giant: true }); // Arcturus
    expect(fateOf({ absMag: 1.45, teff: 9900 })).toMatchObject({ kind: 'quiet', giant: false }); // Sirius
    expect(fateOf({ absMag: -6, teff: 42000 })).toMatchObject({ kind: 'supernova', leaves: 'blackhole' });
  });
  it('leaves out red dwarfs, white dwarfs and the unknown', () => {
    expect(fateOf({ absMag: 15.5, teff: 3000 })).toBeNull();
    expect(fateOf({ absMag: 11.3, teff: 25000 })).toBeNull();
    expect(fateOf({ absMag: null, teff: 5000 })).toBeNull();
  });
  it('plays without jumps, apart from the explosion', () => {
    for (const kind of ['supernova', 'quiet'] as const) {
      for (let t = 0; t < SHOW_S; t += 0.05) {
        const [a, b] = [lookAt(kind, t), lookAt(kind, t + 0.05)];
        expect(Math.abs(b.from - a.from) / a.from).toBeLessThan(0.05);
        if (kind === 'quiet') expect(Math.abs(b.star - a.star)).toBeLessThan(0.08);
        expect(b.cloud).toBeGreaterThanOrEqual(a.cloud - 1e-9);
      }
      const stages = stagesOf(fateOf(kind === 'quiet' ? { absMag: 4.83, teff: 5770 } : { absMag: -5.5, teff: 3600 })!, 'X', 150);
      expect(stages[0].at).toBe(0);
      expect(stages[stages.length - 1].at).toBeLessThan(SHOW_S - 4);
    }
  });
  it('would make Betelgeuse about as bright as part of the Moon', () => {
    expect(novaMag(152)).toBeCloseTo(-11.1, 1);
  });
});
