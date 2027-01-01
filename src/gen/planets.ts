import { hashString, mulberry32 } from './rng';
import type { GenStar } from './sectors';

/** Generated planets for generated stars only (real stars never get invented planets).
 *  Same shape as a systems.json planet; every value is generated, so every field is listed in `est`. */
export interface GenPlanet {
  name: string;
  massE: number;
  radiusE: number;
  aAU: number;
  periodD: number;
  ecc: number;
  teqK: number;
  method: null;
  year: null;
  est: string[];
}

export const GEN_PLANET_FIELDS = ['name', 'massE', 'radiusE', 'aAU', 'periodD', 'ecc', 'teqK'] as const;

/** P(0..8 planets) */
const COUNT_WEIGHTS = [0.18, 0.12, 0.12, 0.13, 0.13, 0.11, 0.09, 0.07, 0.05];
const LETTERS = 'bcdefghi';
const ALBEDO = 0.3;

const sig = (x: number): number => Number(x.toPrecision(4));

function pickCount(u: number): number {
  for (let i = 0; i < COUNT_WEIGHTS.length; i++) {
    u -= COUNT_WEIGHTS[i];
    if (u < 0) return i;
  }
  return COUNT_WEIGHTS.length - 1;
}

/** Deterministic planets for a generated star (seeded by its id). */
export function generatePlanets(star: GenStar): GenPlanet[] {
  if (star.planets) return star.planets;
  const rand = mulberry32(hashString(star.id) ^ 0x5bd1e995);
  const n = pickCount(rand());
  const L = 10 ** ((4.74 - star.absMag) / 2.5); // ~luminosity, Lsun
  const rStarAU = (Math.sqrt(L) / (star.teff / 5772) ** 2) * 0.00465;
  const snowLine = 2.7 * Math.sqrt(L);
  const out: GenPlanet[] = [];
  let a = (0.04 + 0.5 * rand() ** 2) * Math.max(0.3, L ** 0.25);
  for (let k = 0; k < n; k++) {
    if (k > 0) a *= 1.4 + 0.9 * rand();
    const r = rand();
    let radiusE: number;
    let massE: number;
    let ecc = 0.3 * rand() ** 2;
    if (a < snowLine) {
      if (k === 0 && a < 0.1 && r < 0.1) {
        // hot Jupiter
        massE = 60 + 1500 * rand();
        radiusE = 11 + 5 * rand();
        ecc *= 0.1;
      } else if (r < 0.6) {
        radiusE = 0.4 + 1.2 * rand();
        massE = radiusE ** 3.7;
      } else {
        radiusE = 1.6 + 2.4 * rand();
        massE = 2.7 * radiusE ** 1.3;
      }
    } else if (r < 0.4) {
      massE = 30 * Math.exp(rand() * Math.log(150));
      radiusE = 9 + 4 * rand();
    } else if (r < 0.7) {
      radiusE = 3.5 + 2.5 * rand();
      massE = 10 + 15 * rand();
    } else {
      radiusE = 0.4 + 1.2 * rand();
      massE = radiusE ** 3.7;
    }
    out.push({
      name: `${star.id} ${LETTERS[k]}`,
      massE: sig(massE),
      radiusE: sig(radiusE),
      aAU: sig(a),
      periodD: sig(365.25 * Math.sqrt(a ** 3 / star.massSun)),
      ecc: sig(ecc),
      teqK: Math.round(star.teff * Math.sqrt(rStarAU / (2 * a)) * (1 - ALBEDO) ** 0.25),
      method: null,
      year: null,
      est: [...GEN_PLANET_FIELDS],
    });
  }
  return out;
}
