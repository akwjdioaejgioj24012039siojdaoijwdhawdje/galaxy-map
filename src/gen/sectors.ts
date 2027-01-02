import type { GenPlanet } from './planets';
import { densityComponents, stellarDensity, type Vec3 } from './galaxyModel';
import { gaussian, hash3, hashString, mulberry32, poisson } from './rng';

/** Deterministic generated stars in 50 pc cubic sectors (scene frame, sector (ix,iy,iz) spans
 *  [ix*50, (ix+1)*50) on each axis). Only the brighter ~0.2% of all stars is generated (masses
 *  0.5-20 Msun plus some giants) so counts stay playable; the UI legend says so. */

export const SECTOR_SIZE = 50;
export const VISIBLE_FRACTION = 0.002;
export const MAX_STARS_PER_SECTOR = 3000;
/** Sectors are generated only outside the real-data bubble ... */
export const MIN_SECTOR_SUN_DIST = 2000;
/** ... and only near the camera. */
export const MAX_SECTOR_CAMERA_DIST = 600;
/** Expected generated stars around the camera; in dense regions (bulge) the selection radius shrinks
 *  below 600 pc so memory and draw cost stay bounded. */
export const SECTOR_STAR_BUDGET = 16_000;

const SECTOR_VOLUME = SECTOR_SIZE ** 3;
/** Sectors with a smaller Poisson mean are always empty (P(any star) < 1e-6), so selection can skip them. */
const MIN_EXPECTED = 1e-6;
const MIN_MASS = 0.5;
const MAX_MASS = 20;
const IMF_ALPHA = 2.3; // Kroupa slope above 0.5 Msun
/** Brightest absolute magnitude a generated star gets. The star layers encode absMag as (M+10)*10 in a byte,
 *  so anything brighter would clamp there anyway; clamping at generation keeps the info panel consistent with
 *  what is drawn. Only the rarest ~20 Msun O stars (~-10.4 mag) are affected. */
export const MIN_GEN_ABS_MAG = -10;

export type SectorIndex = [number, number, number];

export interface GenStar {
  /** "GEN-ix.iy.iz-k" */
  id: string;
  /** scene position, pc */
  pos: [number, number, number];
  massSun: number;
  teff: number;
  absMag: number;
  bpRp: number;
  spect: string;
  /** the few that were made by hand: a name, its planets, the galaxy it's in and a line about it (gen/andromeda.ts) */
  name?: string;
  planets?: GenPlanet[];
  galaxy?: string;
  about?: string;
  /** one of those that are there to be found (gen/hidden.ts) */
  hidden?: boolean;
}

/** How an invented star moves (km/s): much like the real ones around the Sun. */
export function genVelocity(star: GenStar): [number, number, number] {
  if (star.name) return [0, 0, 0];
  const rand = mulberry32(hashString(star.id) ^ 0x5eed);
  return [35 * gaussian(rand) - 10, 18 * gaussian(rand) - 7, 24 * gaussian(rand) + 15];
}

export function sectorCenter(ix: number, iy: number, iz: number): [number, number, number] {
  return [(ix + 0.5) * SECTOR_SIZE, (iy + 0.5) * SECTOR_SIZE, (iz + 0.5) * SECTOR_SIZE];
}

/** Poisson mean of the generated star count (before the 3000 cap). */
export function expectedSectorCount(ix: number, iy: number, iz: number): number {
  return stellarDensity(sectorCenter(ix, iy, iz)) * SECTOR_VOLUME * VISIBLE_FRACTION;
}

/** Kroupa IMF (dN/dM ~ M^-2.3) restricted to [lo, hi] by inverse-CDF sampling. */
function sampleMass(u: number, lo: number, hi: number): number {
  const e = 1 - IMF_ALPHA;
  return (lo ** e + u * (hi ** e - lo ** e)) ** (1 / e);
}

// Teff -> BP-RP (main sequence, approximate; interpolated in log Teff).
const BPRP_TABLE: [number, number][] = [
  [2400, 4.4],
  [3000, 3.2],
  [3500, 2.3],
  [4000, 1.7],
  [5000, 1.1],
  [5772, 0.82],
  [6000, 0.75],
  [7500, 0.4],
  [10000, 0.0],
  [20000, -0.25],
  [40000, -0.4],
];

export function bpRpFromTeff(teff: number): number {
  const t = BPRP_TABLE;
  if (teff <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++) {
    if (teff <= t[i][0]) {
      const f = Math.log(teff / t[i - 1][0]) / Math.log(t[i][0] / t[i - 1][0]);
      return t[i - 1][1] + (t[i][1] - t[i - 1][1]) * f;
    }
  }
  return t[t.length - 1][1];
}

const CLASSES: [string, number, number][] = [
  ['O', 30000, 50000],
  ['B', 10000, 30000],
  ['A', 7500, 10000],
  ['F', 6000, 7500],
  ['G', 5200, 6000],
  ['K', 3700, 5200],
  ['M', 2400, 3700],
];

/** e.g. 5772 K, "V" -> "G2V" */
export function spectralType(teff: number, lum: 'V' | 'III'): string {
  for (const [c, lo, hi] of CLASSES) {
    if (teff >= lo || c === 'M') {
      const sub = Math.min(9, Math.max(0, Math.floor((10 * (hi - teff)) / (hi - lo))));
      return `${c}${sub}${lum}`;
    }
  }
  return `M9${lum}`;
}

/** Rough visual bolometric correction (piecewise quadratic in log Teff, peak 0 near 6450 K). */
function bolometricCorrection(teff: number): number {
  const x = Math.log10(teff) - 3.81;
  return -(x > 0 ? 6 : 20) * x * x;
}

/** Main-sequence star (mass-luminosity / mass-radius power laws), or a red giant. absMag >= MIN_GEN_ABS_MAG. */
export function makeStar(mass: number, giant: boolean, rand: () => number): Omit<GenStar, 'id' | 'pos'> {
  if (giant) {
    const teff = 3900 + 1200 * rand();
    return { massSun: mass, teff, absMag: -0.5 + 1.5 * rand(), bpRp: bpRpFromTeff(teff) + 0.1, spect: spectralType(teff, 'III') };
  }
  const L = mass < 2 ? mass ** 4 : 1.4 * mass ** 3.5;
  const R = mass <= 1 ? mass ** 0.8 : mass ** 0.57;
  const teff = 5772 * (L / (R * R)) ** 0.25;
  return {
    massSun: mass,
    teff,
    absMag: Math.max(MIN_GEN_ABS_MAG, 4.74 - 2.5 * Math.log10(L) + bolometricCorrection(teff)),
    bpRp: bpRpFromTeff(teff),
    spect: spectralType(teff, 'V'),
  };
}

/** The generated stars of one sector. Pure function of (ix, iy, iz). */
export function generateSector(ix: number, iy: number, iz: number): GenStar[] {
  const lambda = expectedSectorCount(ix, iy, iz);
  if (!(lambda >= MIN_EXPECTED)) return [];
  const rand = mulberry32(hash3(ix, iy, iz));
  const n = Math.min(MAX_STARS_PER_SECTOR, poisson(rand, lambda));
  if (n === 0) return [];
  // old bulge population: no massive young stars, more giants
  const c = densityComponents(sectorCenter(ix, iy, iz));
  const all = c.thin + c.thick + c.bulge;
  const fb = all > 0 ? c.bulge / all : 0;
  const maxMass = MAX_MASS - (MAX_MASS - 1.3) * fb;
  const giantProb = 0.08 + 0.3 * fb;
  const x0 = ix * SECTOR_SIZE;
  const y0 = iy * SECTOR_SIZE;
  const z0 = iz * SECTOR_SIZE;
  const out: GenStar[] = new Array(n);
  for (let k = 0; k < n; k++) {
    const pos: [number, number, number] = [x0 + rand() * SECTOR_SIZE, y0 + rand() * SECTOR_SIZE, z0 + rand() * SECTOR_SIZE];
    let mass = sampleMass(rand(), MIN_MASS, maxMass);
    const giant = rand() < giantProb;
    if (giant) mass = Math.min(3, Math.max(0.8, mass));
    out[k] = { id: `GEN-${ix}.${iy}.${iz}-${k}`, pos, ...makeStar(mass, giant, rand) };
  }
  return out;
}

/** Sectors to show for a camera at `cam`: centre > 2000 pc from the Sun and <= 600 pc from the camera,
 *  nearest first, stopping once the expected star count passes `budget`. In another galaxy there is no Sun to keep clear of (`minSun` < 0). Always-empty sectors are skipped. */
export function selectSectors(cam: Vec3, budget = SECTOR_STAR_BUDGET, minSun = MIN_SECTOR_SUN_DIST): SectorIndex[] {
  if (!cam.every(Number.isFinite)) return [];
  const r = MAX_SECTOR_CAMERA_DIST;
  if (Math.hypot(cam[0], cam[1], cam[2]) + r + SECTOR_SIZE < minSun) return [];
  const lo = cam.map((v) => Math.floor((v - r) / SECTOR_SIZE));
  const hi = cam.map((v) => Math.floor((v + r) / SECTOR_SIZE));
  const cands: { d2: number; i: SectorIndex }[] = [];
  const minSun2 = minSun < 0 ? -1 : minSun ** 2;
  for (let ix = lo[0]; ix <= hi[0]; ix++) {
    const cx = (ix + 0.5) * SECTOR_SIZE;
    for (let iy = lo[1]; iy <= hi[1]; iy++) {
      const cy = (iy + 0.5) * SECTOR_SIZE;
      for (let iz = lo[2]; iz <= hi[2]; iz++) {
        const cz = (iz + 0.5) * SECTOR_SIZE;
        if (cx * cx + cy * cy + cz * cz <= minSun2) continue;
        const d2 = (cx - cam[0]) ** 2 + (cy - cam[1]) ** 2 + (cz - cam[2]) ** 2;
        if (d2 <= r * r) cands.push({ d2, i: [ix, iy, iz] });
      }
    }
  }
  cands.sort((a, b) => a.d2 - b.d2);
  const out: SectorIndex[] = [];
  let total = 0;
  for (const { i } of cands) {
    const lambda = expectedSectorCount(...i);
    if (!(lambda >= MIN_EXPECTED)) continue;
    out.push(i);
    total += Math.min(MAX_STARS_PER_SECTOR, lambda);
    if (total > budget) break;
  }
  return out;
}
