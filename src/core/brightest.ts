/** Which stars to draw when there is only room for some: those that look brightest from where the camera is. */

/** Absolute magnitudes are kept as (M + 10) * 10 in a byte. */
const STEPS = 256;

export interface Ranked {
  /** star numbers, brightest first */
  order: Uint16Array | Uint32Array;
  /** how many stars have a stored magnitude of at most this */
  upTo: Uint32Array;
}

/** Sort stars by absolute magnitude. `unknown`: what a star without one counts as. */
export function rank(absMagQ: Uint8Array, unknown: number): Ranked {
  const n = absMagQ.length;
  const q = (i: number): number => (absMagQ[i] === 255 ? unknown : absMagQ[i]);
  const upTo = new Uint32Array(STEPS);
  for (let i = 0; i < n; i++) upTo[q(i)]++;
  for (let k = 1; k < STEPS; k++) upTo[k] += upTo[k - 1];
  const next = new Uint32Array(STEPS);
  next.set(upTo.subarray(0, STEPS - 1), 1);
  const order = n > 65535 ? new Uint32Array(n) : new Uint16Array(n);
  for (let i = 0; i < n; i++) order[next[q(i)]++] = i;
  return { order, upTo };
}

/** Stars of a group at distance `d` (pc) that look at least as bright as magnitude `m`. */
export function brighterThan(r: Ranked, d: number, m: number): number {
  const q = Math.floor((m - 5 * (Math.log10(d) - 1) + 10) * 10);
  return q < 0 ? 0 : r.upTo[Math.min(STEPS - 1, q)];
}

/** The faintest magnitude at which all groups together stay within `most` stars. */
export function faintestFor(groups: readonly { ranked: Ranked; d: number }[], most: number): number {
  let [lo, hi] = [-30, 45];
  for (let i = 0; i < 22; i++) {
    const m = (lo + hi) / 2;
    if (groups.reduce((t, g) => t + brighterThan(g.ranked, g.d, m), 0) <= most) lo = m;
    else hi = m;
  }
  return lo;
}

/** The same star by star, for a catalogue that lies around the Sun: fills `out` and says how many are in it, and how
 *  faint the last one is. */
export function pickBrightest(pos: Float32Array, absMag: Float32Array, cam: readonly [number, number, number], most: number, out: Uint32Array): { n: number; faintest: number } {
  const n = absMag.length;
  const bins = new Uint32Array(1200); // 0.05 mag each, from -20 to 40
  const bin = (i: number): number => {
    const d2 = (pos[i * 3] - cam[0]) ** 2 + (pos[i * 3 + 1] - cam[1]) ** 2 + (pos[i * 3 + 2] - cam[2]) ** 2;
    const m = absMag[i] + 2.5 * Math.log10(Math.max(d2, 1e-12)) - 5;
    return Math.min(1199, Math.max(0, Math.floor((m + 20) * 20)));
  };
  const of = new Uint16Array(n);
  for (let i = 0; i < n; i++) bins[(of[i] = bin(i))]++;
  let last = -1;
  for (let sum = 0; last < 1199 && sum + bins[last + 1] <= most; ) sum += bins[++last];
  let k = 0;
  for (let i = 0; i < n; i++) if (of[i] <= last) out[k++] = i;
  return { n: k, faintest: (last + 1) / 20 - 20 };
}
