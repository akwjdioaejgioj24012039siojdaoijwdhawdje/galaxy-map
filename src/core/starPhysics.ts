/** Small stellar relations used by the UI (pure, no DOM). */

export const LY_PER_PC = 3.261564;
/** 1 AU in parsecs; apparent magnitudes are evaluated no closer than this (the Sun seen from Earth). */
export const AU_PC = 4.84814e-6;

/** Apparent magnitude of a star of absolute magnitude `absMag` seen from `distPc` (clamped to >= 1 AU).
 *  Same relation as the star shader: m = M + 5 log10(d / 10 pc). */
export function apparentMag(absMag: number, distPc: number): number {
  return absMag + 5 * (Math.log10(Math.max(distPc, AU_PC)) - 1);
}

/** Main-sequence (BP-RP, Teff) pairs, approximately after Pecaut & Mamajek (2013, "A Modern Mean Dwarf
 *  Stellar Color and Effective Temperature Sequence", updated table with Gaia colours): O9V .. M9V. */
const BPRP_TEFF: [number, number][] = [
  [-0.33, 33000],
  [-0.29, 31400],
  [-0.13, 15700],
  [0.0, 9700],
  [0.16, 8180],
  [0.38, 7220],
  [0.59, 6510],
  [0.75, 5920],
  [0.82, 5770],
  [0.86, 5660],
  [0.98, 5270],
  [1.4, 4440],
  [1.84, 3850],
  [2.47, 3410],
  [3.23, 3060],
  [4.2, 2650],
  [4.6, 2400],
];

/** Effective temperature (K) estimated from Gaia BP-RP colour with a piecewise fit of the dwarf sequence
 *  above (linear in BP-RP, log-linear in Teff, clamped at the ends). Ignores reddening and luminosity
 *  class, so it is an estimate: label it "est." in the UI. Returns null for a missing colour. */
export function estimateTeff(bpRp: number | null | undefined): number | null {
  if (bpRp === null || bpRp === undefined || !Number.isFinite(bpRp)) return null;
  const t = BPRP_TEFF;
  if (bpRp <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++) {
    if (bpRp <= t[i][0]) {
      const f = (bpRp - t[i - 1][0]) / (t[i][0] - t[i - 1][0]);
      return Math.round(Math.exp(Math.log(t[i - 1][1]) + f * (Math.log(t[i][1]) - Math.log(t[i - 1][1]))));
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

/** Spectral class with subclass from Teff, e.g. 5772 -> "G2" (no luminosity class). "unknown" if not finite. */
export function spectralClassFromTeff(t: number | null | undefined): string {
  if (t === null || t === undefined || !Number.isFinite(t)) return 'unknown';
  for (const [c, lo, hi] of CLASSES) {
    if (t >= lo || c === 'M') {
      const sub = Math.min(9, Math.max(0, Math.floor((10 * (hi - t)) / (hi - lo))));
      return `${c}${sub}`;
    }
  }
  return 'M9';
}
