import { mulberry32 } from '../gen/rng';

/** Seconds into the show → years since the beginning. */
const CLOCK: readonly [number, number][] = [
  [3, 3e-20], [8, 5.7e-6], [13, 3.8e-5], [18, 3.8e5], [21, 3.8e5], [28, 2e6], [38, 1.2e8], [48, 2.8e8], [58, 8e8], [72, 2.4e9], [88, 9.2e9], [92, 9.25e9], [102, 13.8e9], [200, 13.8e9],
];
export function yearsAt(t: number): number {
  for (let i = 1; i < CLOCK.length; i++) {
    const [a, b] = [CLOCK[i - 1], CLOCK[i]];
    if (t <= b[0]) return Math.exp(Math.log(a[1]) + Math.log(b[1] / a[1]) * Math.max(0, (t - a[0]) / (b[0] - a[0])));
  }
  return CLOCK[CLOCK.length - 1][1];
}

/** "3 minutes", "380,000 years", "9.2 billion years". */
export function sinceText(years: number): string {
  const n = (v: number): string => Number(v.toPrecision(2)).toLocaleString('en-US');
  const s = years * 31_557_600;
  if (s < 1) return 'Less than a second in';
  const text = s < 60 ? `${n(s)} seconds` : s < 7200 ? `${n(s / 60)} minutes` : s < 172_800 ? `${n(s / 3600)} hours` : years < 1 ? `${n(years * 365.25)} days` : years < 1e6 ? `${n(years)} years` : years < 1e9 ? `${n(years / 1e6)} million years` : `${Number((years / 1e9).toPrecision(years < 13e9 ? 2 : 3))} billion years`;
  return `${text.replace(/^1 (second|minute|hour|day|year)s/, '1 $1')} in`;
}

export interface Web {
  count: number;
  /** where each piece of matter starts */
  start: Float32Array;
  /** which way gravity takes it, and how crowded it gets there */
  pull: Float32Array;
}

/** Matter spread almost evenly in a ball of radius `R`, and how it gathers into walls, threads and knots
 *  (Zel'dovich 1970: everything keeps going the way it is pulled at the start). */
export function growWeb(R: number, n = 72, seed = 11): Web {
  const r = mulberry32(seed);
  const MODES = 110;
  const step = (2 * R) / n;
  const inside: number[] = [];
  const slot = new Int32Array(n * n * n).fill(-1);
  for (let z = 0, c = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++, c++) {
    const p = [x, y, z].map((v) => -R + (v + 0.5) * step);
    if (Math.hypot(...p) > R) continue;
    slot[c] = inside.length / 3;
    inside.push(...p);
  }
  const count = inside.length / 3;
  const start = Float32Array.from(inside, (v) => v + (r() - 0.5) * step * 0.9);
  const pull = new Float32Array(count * 4);
  let power = 0;
  for (let m = 0; m < MODES; m++) {
    // waves from as wide as the ball to a few times the spacing
    const len = R * 1.0 * (0.12 ** (m / MODES));
    const k = (2 * Math.PI) / len;
    const u = r() * 2 - 1;
    const a = r() * 2 * Math.PI;
    const s = Math.sqrt(1 - u * u);
    const [dx, dy, dz] = [s * Math.cos(a), u, s * Math.sin(a)];
    const amp = Math.sqrt(-2 * Math.log(1 - r() * 0.98)) * (len / R) ** 0.1;
    power += (amp * amp) / 2;
    const phase = r() * 2 * Math.PI;
    const [cs, sn] = [Math.cos(k * dx * step), Math.sin(k * dx * step)];
    for (let z = 0, c = 0; z < n; z++) for (let y = 0; y < n; y++) {
      const p0 = phase + k * (dx * (-R + 0.5 * step) + dy * (-R + (y + 0.5) * step) + dz * (-R + (z + 0.5) * step));
      let co = Math.cos(p0);
      let si = Math.sin(p0);
      for (let x = 0; x < n; x++, c++) {
        const i = slot[c];
        if (i >= 0) {
          const w = (amp / k) * si;
          pull[i * 4] += w * dx;
          pull[i * 4 + 1] += w * dy;
          pull[i * 4 + 2] += w * dz;
          pull[i * 4 + 3] -= amp * co;
        }
        const t = co * cs - si * sn;
        si = si * cs + co * sn;
        co = t;
      }
    }
  }
  const norm = 1 / Math.sqrt(power);
  for (let i = 0; i < pull.length; i++) pull[i] *= norm;
  return { count, start, pull };
}
