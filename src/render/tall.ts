import type { Solid } from '../data/places';

/** A picture from above of how tall a place is, baked once. The shaders read from it how much sky a street, a wall or a roof sees, and what the glass
 *  of a tower mirrors. Four numbers for each dot: the mean height of what stands within a few metres and within a street or two, the ground, and the top. */

export const TALL = 1024;
/** metres to each side */
export const TALL_HALF = 2400;
/** heights are kept as the root of their share of this, m: fine steps near the street, coarse ones far up */
export const TALLEST = 600;
const DOT = (2 * TALL_HALF) / TALL;

const coded = (h: number): number => Math.round(255 * Math.sqrt(Math.min(1, Math.max(0, h) / TALLEST)));

/** Tops of buildings above the ground, m. */
export function tops(solids: readonly Solid[]): Float32Array {
  const out = new Float32Array(TALL * TALL);
  for (const s of solids) {
    let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
    const r = s.rings[0];
    for (let i = 0; i < r.length; i += 2) [x0, x1, z0, z1] = [Math.min(x0, r[i]), Math.max(x1, r[i]), Math.min(z0, r[i + 1]), Math.max(z1, r[i + 1])];
    const row = (z: number): number => Math.floor((z + TALL_HALF) / DOT);
    for (let j = Math.max(0, row(z0)); j <= Math.min(TALL - 1, row(z1)); j++) {
      const z = (j + 0.5) * DOT - TALL_HALF;
      const cuts: number[] = [];
      for (const q of s.rings)
        for (let i = 0, k = q.length - 2; i < q.length; k = i, i += 2)
          if (q[i + 1] > z !== q[k + 1] > z) cuts.push(q[i] + ((z - q[i + 1]) / (q[k + 1] - q[i + 1])) * (q[k] - q[i]));
      cuts.sort((a, b) => a - b);
      for (let n = 0; n + 1 < cuts.length; n += 2) {
        const from = Math.max(0, Math.ceil((cuts[n] + TALL_HALF) / DOT - 0.5));
        const to = Math.min(TALL - 1, Math.floor((cuts[n + 1] + TALL_HALF) / DOT - 0.5));
        for (let i = from; i <= to; i++) out[j * TALL + i] = Math.max(out[j * TALL + i], s.top);
      }
    }
  }
  return out;
}

/** The mean over a square `r` dots to each side, twice, which comes close to a round one. */
export function spread(from: Float32Array, r: number): Float32Array {
  let was = from;
  for (let turn = 0; turn < 4; turn++) {
    const out = new Float32Array(was.length);
    const [step, line] = turn % 2 ? [TALL, 1] : [1, TALL];
    for (let l = 0; l < TALL; l++) {
      const at = l * line;
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += was[at + Math.max(0, i) * step];
      for (let i = 0; i < TALL; i++) {
        out[at + i * step] = sum / (2 * r + 1);
        sum += was[at + Math.min(TALL - 1, i + r + 1) * step] - was[at + Math.max(0, i - r) * step];
      }
    }
    was = out;
  }
  return was;
}

export function tallPicture(solids: readonly Solid[], ground: (x: number, z: number) => number): Uint8Array {
  const top = tops(solids);
  const [near, wide] = [spread(top, 1), spread(top, 5)];
  const out = new Uint8Array(4 * TALL * TALL);
  for (let j = 0; j < TALL; j++)
    for (let i = 0; i < TALL; i++) {
      const k = j * TALL + i;
      out[4 * k] = coded(near[k]);
      out[4 * k + 1] = coded(wide[k]);
      // the ground changes slowly: every fourth dot is enough
      out[4 * k + 2] = i % 4 ? out[4 * k - 2] : j % 4 ? out[4 * (k - TALL) + 2] : coded(ground((i + 0.5) * DOT - TALL_HALF, (j + 0.5) * DOT - TALL_HALF));
      out[4 * k + 3] = coded(top[k]);
    }
  return out;
}

const inside = (r: ArrayLike<number>, x: number, z: number): boolean => {
  let on = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if (r[i + 1] > z !== r[j + 1] > z && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) on = !on;
  return on;
};

/** The map has parts of buildings that start high up with nothing beneath them. They go down to what there is, or to the street. */
export function grounded(solids: Solid[]): Solid[] {
  const boxes = solids.map((s) => {
    const r = s.rings[0];
    const b = [Infinity, -Infinity, Infinity, -Infinity];
    for (let i = 0; i < r.length; i += 2) [b[0], b[1], b[2], b[3]] = [Math.min(b[0], r[i]), Math.max(b[1], r[i]), Math.min(b[2], r[i + 1]), Math.max(b[3], r[i + 1])];
    return b;
  });
  return solids.map((s, n) => {
    // low roofs over a gate or a station do stand on thin air here; so do bridges between two towers, which touch both
    if (!(s.low > 6) || s.kind === 1 || s.kind === 4) return s;
    const r = s.rings[0];
    const b = boxes[n];
    const [cx, cz] = [(b[0] + b[1]) / 2, (b[2] + b[3]) / 2];
    const looks: [number, number][] = [[cx, cz]];
    for (let i = 0; i < r.length; i += 2) {
      const d = Math.hypot(r[i] - cx, r[i + 1] - cz) || 1;
      for (const out of [-1, 1.5]) looks.push([r[i] + ((r[i] - cx) / d) * out, r[i + 1] + ((r[i + 1] - cz) / d) * out]);
    }
    let best = 0;
    solids.forEach((o, m) => {
      const q = boxes[m];
      if (m === n || o.low >= s.low || o.top <= best || q[0] > b[1] + 2 || q[1] < b[0] - 2 || q[2] > b[3] + 2 || q[3] < b[2] - 2) return;
      if (looks.some(([x, z]) => inside(o.rings[0], x, z))) best = o.top;
    });
    return best < s.low - 2.5 ? { ...s, low: best } : s;
  });
}
