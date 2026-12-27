import { mulberry32 } from '../gen/rng';

/** Two galaxies under each other's pull: thousands of stars without weight of their own, going round two soft lumps of mass.
 *  Lengths in kiloparsecs, times in billions of years, masses in a million million Suns. */
export const G = 4.4985e6;
export const GYR = 10;
/** pictures kept per billion years */
export const PER_GYR = 20;
const FRAMES = GYR * PER_GYR + 1;
const STEP = 1 / (PER_GYR * 8);
/** Int16 to kiloparsecs */
export const UNIT = 0.03;

/** how fast the two slip sideways past each other now, km/s: measured as somewhere between next to nothing and about 80 */
export const CRASH = 30;
export const MISS = 70;

const M = [1.1, 1.5]; // the Milky Way, Andromeda
const SOFT = [24, 30];
/** how much of the mass lies within r, for the pull and for the drag */
const pull = (m: number, soft: number, r: number): number => (G * m) / (r + soft) ** 2;

export interface Merger {
  count: number;
  frames: number;
  /** x, y, z of every star, picture after picture (UNIT) */
  at: Int16Array;
  /** 0..: how far from its galaxy's middle it began, 0..1; +2 for Andromeda's */
  kind: Float32Array;
  /** the two middles, picture after picture: six numbers each */
  middles: Float32Array;
  /** billions of years until they first pass, and how near */
  first: { at: number; kpc: number };
  /** when the two middles have become one; null: not in this time */
  one: number | null;
}

type Vec = [number, number, number];
/** The ways the two discs are tipped: which way is up, and two directions within each. */
export const TIPS: { up: Vec; a: Vec; b: Vec }[] = [[0.35, 0.9, 0.26], [-0.62, 0.5, 0.6]].map((n) => {
  const l = Math.hypot(...n);
  const up = n.map((k) => k / l);
  const a = [up[1], -up[0], 0].map((k) => k / Math.hypot(up[0], up[1]));
  const b = [up[1] * a[2] - up[2] * a[1], up[2] * a[0] - up[0] * a[2], up[0] * a[1] - up[1] * a[0]];
  return { up, a, b } as { up: Vec; a: Vec; b: Vec };
});

export function merge(count: number, side: number): Merger {
  const KMS = 1.0227; // km/s in kpc per billion years
  const total = M[0] + M[1];
  const start = 780;
  // Andromeda comes along x, sideways along y
  const v = [-110 * KMS, side * KMS];
  const c = new Float64Array([-(M[1] / total) * start, 0, 0, (M[0] / total) * start, 0, 0]);
  const cv = new Float64Array([-(M[1] / total) * v[0], -(M[1] / total) * v[1], 0, (M[0] / total) * v[0], (M[0] / total) * v[1], 0]);
  const p = new Float64Array(count * 3);
  const w = new Float64Array(count * 3);
  const kind = new Float32Array(count);
  const r = mulberry32(4000);
  for (let i = 0; i < count; i++) {
    const g = i % 5 < 2 ? 0 : 1;
    const big = g ? 7.5 : 5;
    const bulge = i && r() < 0.16;
    let R = bulge ? 2.6 * Math.abs(r() + r() - 1) + 0.2 : Math.min(big * 5, -big * Math.log(1 - r() * 0.99));
    if (i === 0) R = 8.2; // the Sun
    const a = r() * 2 * Math.PI;
    const h = (r() + r() - 1) * (bulge ? 1.8 : 0.45);
    const { up, a: A, b: B } = TIPS[g];
    const speed = Math.sqrt(R * pull(M[g], SOFT[g], R));
    const [ca, sa] = [Math.cos(a), Math.sin(a)];
    for (let k = 0; k < 3; k++) {
      p[i * 3 + k] = c[g * 3 + k] + R * (A[k] * ca + B[k] * sa) + up[k] * h;
      w[i * 3 + k] = cv[g * 3 + k] + speed * (B[k] * ca - A[k] * sa) + (r() - 0.5) * 24;
    }
    kind[i] = Math.min(0.99, R / (big * 5)) + g * 2;
  }
  const at = new Int16Array(FRAMES * count * 3);
  const middles = new Float32Array(FRAMES * 6);
  const first = { at: 0, kpc: Infinity };
  let one: number | null = null;
  let passed = false;
  const shove = (dt: number): void => {
    const d = [c[3] - c[0], c[4] - c[1], c[5] - c[2]];
    const far = Math.hypot(...d);
    const soft = SOFT[0] + SOFT[1];
    const f = G / (far + soft * 0.6) ** 2 / Math.max(far, 0.5);
    // each ploughs through the other's halo and is slowed
    const drag = 3.1 * Math.exp(-far / 48) * 0.75;
    for (let k = 0; k < 3; k++) {
      const rel = cv[3 + k] - cv[k];
      cv[k] += dt * (M[1] * f * d[k] + (M[1] / total) * drag * rel);
      cv[3 + k] -= dt * (M[0] * f * d[k] + (M[0] / total) * drag * rel);
    }
    for (let i = 0; i < count; i++) {
      const j = i * 3;
      for (let g = 0; g < 2; g++) {
        const [x, y, z] = [c[g * 3] - p[j], c[g * 3 + 1] - p[j + 1], c[g * 3 + 2] - p[j + 2]];
        const q = Math.sqrt(x * x + y * y + z * z) + 0.05;
        const s = (dt * G * M[g]) / ((q + SOFT[g]) * (q + SOFT[g]) * q);
        w[j] += x * s;
        w[j + 1] += y * s;
        w[j + 2] += z * s;
      }
    }
    if (!passed) {
      if (far < first.kpc) first.kpc = far;
      else passed = true;
    }
  };
  let time = 0;
  shove(STEP / 2);
  for (let f = 0; f < FRAMES; f++) {
    for (let i = 0; i < count * 3; i++) at[f * count * 3 + i] = Math.max(-32767, Math.min(32767, Math.round(p[i] / UNIT)));
    middles.set(c, f * 6);
    const apart = Math.hypot(c[3] - c[0], c[4] - c[1], c[5] - c[2]);
    if (apart > 6) one = null;
    else one ??= time;
    if (f === FRAMES - 1) break;
    for (let s = 0; s < 8; s++) {
      for (let k = 0; k < 6; k++) c[k] += cv[k] * STEP;
      for (let i = 0; i < count * 3; i++) p[i] += w[i] * STEP;
      time += STEP;
      const was = passed;
      shove(STEP);
      if (passed && !was) first.at = time;
    }
  }
  return { count, frames: FRAMES, at, kind, middles, first, one };
}
