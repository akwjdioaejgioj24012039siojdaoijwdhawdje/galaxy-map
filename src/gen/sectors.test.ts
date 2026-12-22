import { describe, expect, it } from 'vitest';
import {
  MAX_SECTOR_CAMERA_DIST,
  MAX_STARS_PER_SECTOR,
  MIN_SECTOR_SUN_DIST,
  SECTOR_SIZE,
  SECTOR_STAR_BUDGET,
  expectedSectorCount,
  generateSector,
  MIN_GEN_ABS_MAG,
  makeStar,
  sectorCenter,
  selectSectors,
} from './sectors';
import { GALACTIC_CENTER_SCENE } from '../core/coords';

const toIdx = (p: [number, number, number]) => p.map((v) => Math.floor(v / SECTOR_SIZE)) as [number, number, number];

describe('generateSector', () => {
  it('is deterministic: same sector twice is deep-equal', () => {
    expect(generateSector(80, 0, 3)).toEqual(generateSector(80, 0, 3));
  });
  it('different sectors differ', () => {
    const a = generateSector(80, 0, 3);
    const b = generateSector(81, 0, 3);
    expect(a.length).toBeGreaterThan(0);
    expect(b).not.toEqual(a);
  });
  it('stars lie inside their sector with sane physical values and ids', () => {
    const [ix, iy, iz] = [-70, 0, 12];
    const stars = generateSector(ix, iy, iz);
    expect(stars.length).toBeGreaterThan(0);
    stars.forEach((s, k) => {
      expect(s.id).toBe(`GEN-${ix}.${iy}.${iz}-${k}`);
      expect(s.pos[0]).toBeGreaterThanOrEqual(ix * SECTOR_SIZE);
      expect(s.pos[0]).toBeLessThan((ix + 1) * SECTOR_SIZE);
      expect(s.pos[1]).toBeGreaterThanOrEqual(iy * SECTOR_SIZE);
      expect(s.pos[2]).toBeLessThan((iz + 1) * SECTOR_SIZE);
      expect(s.massSun).toBeGreaterThanOrEqual(0.5);
      expect(s.massSun).toBeLessThanOrEqual(20);
      expect(s.teff).toBeGreaterThan(2500);
      expect(s.teff).toBeLessThan(50000);
      expect(Number.isFinite(s.absMag)).toBe(true);
      expect(Number.isFinite(s.bpRp)).toBe(true);
      expect(s.spect).toMatch(/^[OBAFGKM]\d(V|III)$/);
    });
  });
  it('count follows density: ~density*125000*0.002 near the solar circle', () => {
    // average over many sectors 3 kpc from the Sun on the solar circle
    let n = 0;
    let lam = 0;
    for (let i = 0; i < 40; i++) {
      n += generateSector(-60 + i, 0, 0).length;
      lam += expectedSectorCount(-60 + i, 0, 0);
    }
    expect(n).toBeGreaterThan(lam * 0.7);
    expect(n).toBeLessThan(lam * 1.3);
  });
  it('never exceeds 3000 stars, even at the Galactic Centre', () => {
    const [ix, iy, iz] = toIdx(GALACTIC_CENTER_SCENE);
    const s = generateSector(ix, iy, iz);
    expect(s.length).toBeLessThanOrEqual(MAX_STARS_PER_SECTOR);
    expect(s.length).toBeGreaterThan(1000);
    for (const st of s) expect(st.pos.every(Number.isFinite)).toBe(true);
  });
  it('is empty far outside the galaxy', () => {
    expect(generateSector(2000, 0, 0)).toEqual([]);
  });
});

describe('selectSectors', () => {
  const totalExpected = (sel: [number, number, number][]) =>
    sel.reduce((t, [a, b, c]) => t + Math.min(MAX_STARS_PER_SECTOR, expectedSectorCount(a, b, c)), 0);

  it('selects nothing within 2000 pc of the Sun', () => {
    expect(selectSectors([0, 0, 0])).toEqual([]);
  });
  it('selects only sectors > 2000 pc from the Sun and within 600 pc of the camera, nearest first', () => {
    const cam: [number, number, number] = [3000, 10, 400];
    const sel = selectSectors(cam);
    expect(sel.length).toBeGreaterThan(100);
    let prev = 0;
    for (const s of sel) {
      const c = sectorCenter(...s);
      expect(Math.hypot(...c)).toBeGreaterThan(MIN_SECTOR_SUN_DIST);
      const d = Math.hypot(c[0] - cam[0], c[1] - cam[1], c[2] - cam[2]);
      expect(d).toBeLessThanOrEqual(MAX_SECTOR_CAMERA_DIST);
      expect(d).toBeGreaterThanOrEqual(prev - 1e-9);
      prev = d;
    }
  });
  it('keeps the expected star count bounded at the Galactic Centre', () => {
    const sel = selectSectors(GALACTIC_CENTER_SCENE);
    expect(sel.length).toBeGreaterThan(0);
    expect(totalExpected(sel)).toBeLessThanOrEqual(SECTOR_STAR_BUDGET + MAX_STARS_PER_SECTOR);
  });
  it('is bounded and NaN-free with the camera 100 kpc away', () => {
    const sel = selectSectors([1e5, 0, 0]);
    for (const s of sel) expect(s.every(Number.isFinite)).toBe(true);
    expect(totalExpected(sel)).toBeLessThan(1);
    expect(sel.length).toBe(0); // always-empty sectors are skipped
    expect(selectSectors([0, 1e5, 0]).every((s) => s.every(Number.isFinite))).toBe(true);
  });
  it('ignores non-finite camera positions', () => {
    expect(selectSectors([NaN, 0, 0])).toEqual([]);
  });
});

describe('makeStar', () => {
  it('clamps the most luminous generated stars to the absMag range the renderer can encode', () => {
    // a 20 Msun O star would be ~-10.4 mag; the absMag quantisation floor is -10
    const s = makeStar(20, false, () => 0.5);
    expect(MIN_GEN_ABS_MAG).toBe(-10);
    expect(s.absMag).toBe(-10);
    expect(s.spect.startsWith('O')).toBe(true);
  });
  it('leaves ordinary stars unclamped', () => {
    expect(makeStar(1, false, () => 0.5).absMag).toBeGreaterThan(4);
  });
});
