import type { RGB } from '../data/ground';
import { BOX, DARK, EIGHT, ROUND, STEEL, THIN, slice, type Block, type Hull, type Outline } from './shipHull';
import { CELLS, FOIL, METAL, PAINT } from './shipShaders';

/** Machines that people have set down on the Moon and on Mars, in metres, standing on y = 0. Their sizes are the real ones; small parts are simplified. */

type P = readonly [number, number, number];

const GOLD: RGB = [0.72, 0.47, 0.15];
const SILVER: RGB = [0.5, 0.49, 0.47];
const WHITE: RGB = [0.78, 0.77, 0.74];
const SOOT: RGB = [0.05, 0.05, 0.055];
const CELL: RGB = [0.016, 0.026, 0.075];

const sq: Outline = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
/** A straight pipe between any two points. */
function rod(h: Hull, a: P, b: P, r: number, c: RGB = SILVER, kind = METAL, r2 = r): void {
  const d = [0, 1, 2].map((i) => Math.abs(b[i] - a[i]));
  const k = d[1] >= d[0] && d[1] >= d[2] ? 1 : d[0] > d[2] ? 0 : 2;
  const [p, q, s, t] = a[k] < b[k] ? [a, b, r, r2] : [b, a, r2, r];
  // a slice lies across the axis: made wider for a pipe that leans
  const long = Math.hypot(...d);
  const [i, j] = k === 1 ? [2, 0] : k === 0 ? [2, 1] : [0, 1];
  const grow = (n: number): number => long / Math.max(1e-6, Math.hypot(d[k], d[n === i ? j : i])) ;
  const at = (v: P, w: number): ReturnType<typeof slice> => slice(v[k], v[i], v[j], w * grow(i), w * grow(j));
  h.loft((['x', 'y', 'z'] as const)[k], THIN, [at(p, s), at(q, t)], c, kind, { plain: true });
}
const box = (h: Hull, [x, y, z]: P, [w, t, d]: P, c: RGB, kind = PAINT, plain = false): void => h.loft('z', BOX, [slice(z - d, x, y, w, t), slice(z + d, x, y, w, t)], c, kind, { plain });
const disc = (h: Hull, [x, y, z]: P, r: number, t: number, c: RGB, kind = PAINT): void => h.loft('y', ROUND, [slice(y, z, x, r, r), slice(y + t, z, x, r, r)], c, kind, { plain: true });
const wheel = (h: Hull, x: number, z: number, r: number, w: number, c: RGB = STEEL): void => {
  h.loft('x', ROUND, [slice(x - w / 2, z, r, r * 0.95, r * 0.95), slice(x - w / 2 + 0.02, z, r, r, r), slice(x + w / 2 - 0.02, z, r, r, r), slice(x + w / 2, z, r, r * 0.95, r * 0.95)], c, METAL, { open: true });
  h.loft('x', ROUND, [slice(x - w / 2, z, r, r * 0.95, r * 0.95), slice(x - w / 2, z, r, r * 0.86, r * 0.86), slice(x + w / 2, z, r, r * 0.86, r * 0.86), slice(x + w / 2, z, r, r * 0.95, r * 0.95)], STEEL, METAL, { open: true, inside: true });
  h.loft('x', THIN, [slice(x - w * 0.3, z, r, r * 0.32, r * 0.32), slice(x + w * 0.3, z, r, r * 0.32, r * 0.32)], DARK, PAINT, { plain: true });
  for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3; rod(h, [x, r, z], [x, r + Math.sin(a) * r * 0.93, z + Math.cos(a) * r * 0.93], r * 0.05, SILVER); }
};
/** A dish on its side: its hollow looks up and toward -z. */
function dish(h: Hull, [x, y, z]: P, r: number): void {
  h.loft('y', ROUND, [[0, 0.03], [0.07, 0.45], [0.17, 0.75], [0.3, 1]].map(([t, w]) => slice(y + t * r, z - t * r * 0.35, x, w * r, w * r)), WHITE, PAINT, { open: true });
  h.loft('y', ROUND, [[0.03, 0.02], [0.1, 0.45], [0.2, 0.74], [0.3, 0.98]].map(([t, w]) => slice(y + t * r, z - t * r * 0.35, x, w * r, w * r)), WHITE, PAINT, { open: true, inside: true });
  rod(h, [x, y + 0.05 * r, z], [x, y + 0.55 * r, z - 0.2 * r], 0.014, DARK, PAINT);
}
/** Flat panel of solar cells, with a rim. */
function cells(h: Hull, [x, y, z]: P, w: number, d: number, tilt = 0): void {
  h.loft('x', sq, [slice(x - w, z, y - tilt * w, d, 0.012), slice(x + w, z, y + tilt * w, d, 0.012)], SILVER, METAL, { plain: true });
  h.loft('x', sq, [slice(x - w * 0.98, z, y + 0.014 - tilt * w, d * 0.97, 0.006), slice(x + w * 0.98, z, y + 0.014 + tilt * w, d * 0.97, 0.006)], CELL, CELLS, { plain: true });
}
/** Legs all round: from the body at `r0`, `y0` to pads at `r1`. */
function legs(h: Hull, n: number, turn: number, r0: number, y0: number, r1: number, pad: number, thick = 0.07, c: RGB = SILVER): void {
  for (let i = 0; i < n; i++) {
    const a = turn + (i * 2 * Math.PI) / n;
    const at = (r: number, y: number, off = 0): P => [Math.cos(a + off) * r, y, Math.sin(a + off) * r];
    rod(h, at(r0, y0), at(r1, pad * 0.3), thick, c);
    rod(h, at(r0, y0), at(r0 + (r1 - r0) * 0.55, y0 * 0.48), thick * 1.5, GOLD, FOIL);
    for (const s of [-1, 1]) rod(h, at(r0 * 0.98, y0 * 0.42, s * 0.42), at(r0 + (r1 - r0) * 0.72, y0 * 0.33), thick * 0.55, c);
    const [x, , z] = at(r1, 0);
    h.loft('y', ROUND, [slice(0, z, x, pad * 0.72, pad * 0.72), slice(pad * 0.22, z, x, pad, pad), slice(pad * 0.25, z, x, pad * 0.96, pad * 0.96), slice(pad * 0.16, z, x, pad * 0.1, pad * 0.1)], GOLD, FOIL, { open: true });
  }
}
const bell = (h: Hull, y0: number, y1: number, r: number, c: RGB = DARK): void => {
  h.loft('y', ROUND, [slice(y0, 0, 0, r, r), slice(y0 + (y1 - y0) * 0.5, 0, 0, r * 0.72, r * 0.72), slice(y1, 0, 0, r * 0.3, r * 0.3)], c, METAL, { open: true });
  h.loft('y', ROUND, [slice(y0, 0, 0, r * 0.97, r * 0.97), slice(y1, 0, 0, r * 0.28, r * 0.28)], SOOT, PAINT, { open: true, inside: true });
};

/** What Apollo left behind: the lower half of the lunar module. The upper half took the crew back up. */
function eagle(h: Hull, flagDown: boolean, car: boolean): void {
  const big: Outline = [[1, 0.43], [0.43, 1], [-0.43, 1], [-1, 0.43], [-1, -0.43], [-0.43, -1], [0.43, -1], [1, -0.43]];
  h.loft('y', big, [slice(1.25, 0, 0, 2.08, 2.08), slice(2.86, 0, 0, 2.11, 2.11)], GOLD, FOIL);
  // black heat shields on the four slanting sides, silver ones on two of the others
  for (const s of [-1, 1]) for (const t of [-1, 1]) h.loft('y', sq, [slice(1.45, t * 1.5, s * 1.5, 0.42, 0.42), slice(2.66, t * 1.5, s * 1.5, 0.42, 0.42)], SOOT, PAINT, { plain: true });
  for (const s of [-1, 1]) box(h, [s * 2.1, 2.05, 0], [0.04, 0.6, 0.72], SILVER, FOIL, true);
  h.loft('y', big, [slice(2.86, 0, 0, 1.95, 1.95), slice(2.93, 0, 0, 1.9, 1.9)], DARK, PAINT);
  // the hole the upper engine blew into, and the cut ends of pipes round it
  disc(h, [0, 2.93, 0], 0.85, 0.05, SILVER, METAL);
  disc(h, [0, 2.97, 0], 0.66, 0.03, SOOT);
  for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + (i * Math.PI) / 2; rod(h, [Math.cos(a) * 1.35, 2.9, Math.sin(a) * 1.35], [Math.cos(a) * 1.35, 3.18, Math.sin(a) * 1.35], 0.07); }
  box(h, [0.9, 3.0, 1.2], [0.3, 0.09, 0.2], GOLD, FOIL);
  box(h, [-1.1, 2.99, -0.7], [0.18, 0.07, 0.3], SILVER, FOIL);
  bell(h, 0.42, 1.4, 0.75);
  legs(h, 4, 0, 2.08, 2.75, 4.2, 0.47, 0.085);
  // the ladder on the front leg and the porch over it
  for (const s of [-1, 1]) rod(h, [s * 0.24, 0.75, -3.72], [s * 0.24, 2.85, -2.35], 0.022, WHITE, PAINT);
  for (let i = 0; i < 9; i++) { const t = i / 8; rod(h, [-0.24, 0.75 + 2.1 * t, -3.72 + 1.37 * t], [0.24, 0.75 + 2.1 * t, -3.72 + 1.37 * t], 0.016, WHITE, PAINT); }
  box(h, [0, 2.95, -2.25], [0.42, 0.035, 0.42], SILVER, METAL);
  // the flag, bleached by decades of sunlight
  const f: P = [-6.6, 0, -6.4];
  if (flagDown) {
    rod(h, [f[0], 0.06, f[2]], [f[0] + 2.1, 0.04, f[2] - 0.7], 0.016);
    box(h, [f[0] + 1.6, 0.05, f[2] - 0.15], [0.6, 0.012, 0.4], WHITE, PAINT, true);
  } else {
    rod(h, f, [f[0], 2.15, f[2]], 0.016);
    rod(h, [f[0], 2.13, f[2]], [f[0] + 1.25, 2.13, f[2]], 0.012);
    h.loft('x', sq, Array.from({ length: 11 }, (_, i) => slice(f[0] + 0.02 + i * 0.122, f[2] + 0.035 * Math.sin(i * 1.7), 1.75 + 0.01 * Math.sin(i * 2.3), 0.006, 0.375)), WHITE, PAINT, { plain: true });
  }
  // boxes of an experiment left standing
  box(h, [7.4, 0.35, 5.2], [0.35, 0.3, 0.33], SILVER, FOIL);
  rod(h, [7.4, 0.6, 5.2], [7.4, 1.5, 5.2], 0.02, WHITE, PAINT);
  box(h, [5.9, 0.12, 7.1], [0.33, 0.1, 0.33], GOLD, FOIL);
  if (car) moonCar(h, 9.5, -5.5);
}
function moonCar(h: Hull, x: number, z: number): void {
  for (const sx of [-0.92, 0.92]) for (const sz of [-1.14, 1.14]) { wheel(h, x + sx, z + sz, 0.41, 0.23); box(h, [x + sx, 0.9, z + sz], [0.17, 0.02, 0.38], [0.6, 0.35, 0.12], PAINT, true); rod(h, [x + sx * 0.8, 0.41, z + sz], [x + sx * 0.45, 0.55, z + sz], 0.04); }
  box(h, [x, 0.52, z], [0.55, 0.05, 1.5], SILVER, METAL);
  box(h, [x, 0.68, z - 1.15], [0.48, 0.13, 0.32], WHITE, FOIL);
  for (const s of [-0.36, 0.36]) { box(h, [x + s, 0.78, z + 0.15], [0.26, 0.03, 0.26], WHITE); rod(h, [x + s - 0.22, 0.8, z + 0.42], [x + s - 0.22, 1.3, z + 0.55], 0.018); rod(h, [x + s + 0.22, 0.8, z + 0.42], [x + s + 0.22, 1.3, z + 0.55], 0.018); box(h, [x + s, 1.08, z + 0.49], [0.24, 0.2, 0.02], WHITE, PAINT, true); }
  box(h, [x, 0.95, z - 0.55], [0.14, 0.22, 0.05], DARK);
  box(h, [x, 0.8, z + 1.2], [0.5, 0.2, 0.22], WHITE);
  rod(h, [x + 0.3, 0.7, z - 1.4], [x + 0.3, 1.75, z - 1.4], 0.025);
  dish(h, [x + 0.3, 1.75, z - 1.4], 0.48);
  box(h, [x - 0.35, 1.15, z - 1.42], [0.09, 0.08, 0.14], GOLD, FOIL);
  rod(h, [x - 0.35, 0.7, z - 1.42], [x - 0.35, 1.1, z - 1.42], 0.02);
}

/** Curiosity and Perseverance: as big as a small car. */
function bigRover(h: Hull, flying: boolean): void {
  for (const s of [-1, 1]) {
    for (const z of [-1.18, 0, 1.18]) wheel(h, s * 1.18, z, 0.26, 0.4, SILVER);
    rod(h, [s * 0.98, 0.3, -1.18], [s * 0.95, 0.88, -0.35], 0.045, WHITE, PAINT);
    rod(h, [s * 0.95, 0.88, -0.35], [s * 0.95, 0.66, 0.62], 0.05, WHITE, PAINT);
    rod(h, [s * 0.95, 0.66, 0.62], [s * 0.98, 0.3, 0], 0.04, WHITE, PAINT);
    rod(h, [s * 0.95, 0.66, 0.62], [s * 0.98, 0.3, 1.18], 0.04, WHITE, PAINT);
  }
  box(h, [0, 0.86, 0.05], [0.62, 0.2, 0.85], WHITE);
  box(h, [0, 1.08, 0.05], [0.78, 0.025, 0.98], WHITE);
  for (const [x, z, w, d, t] of [[-0.45, 0.3, 0.14, 0.2, 0.05], [0.4, 0.55, 0.16, 0.12, 0.04], [0.1, -0.1, 0.1, 0.14, 0.03], [-0.3, -0.5, 0.18, 0.1, 0.05]]) box(h, [x, 1.1 + t, z], [w, t, d], x > 0 ? DARK : SILVER);
  // the power source at the back, with its fins
  h.loft('z', ROUND, [slice(1.0, 0, 1.02, 0.17, 0.17), slice(1.62, 0, 1.18, 0.17, 0.17)], DARK);
  for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4; rod(h, [Math.cos(a) * 0.25, 1.04 + Math.sin(a) * 0.25, 1.05], [Math.cos(a) * 0.25, 1.17 + Math.sin(a) * 0.25, 1.6], 0.025, SILVER); }
  h.loft('y', EIGHT, [slice(1.1, 0.62, 0.45, 0.13, 0.13), slice(1.4, 0.62, 0.45, 0.13, 0.13)], WHITE);
  rod(h, [-0.55, 1.1, 0.8], [-0.55, 1.5, 0.8], 0.03, DARK, PAINT);
  // mast with its eyes
  rod(h, [0.52, 1.1, -0.72], [0.52, 1.92, -0.72], 0.05, WHITE, PAINT);
  box(h, [0.52, 2.03, -0.74], [0.21, 0.12, 0.13], WHITE);
  h.loft('z', THIN, [slice(-0.9, 0.52, 2.06, 0.07, 0.07), slice(-0.86, 0.52, 2.06, 0.075, 0.075)], SOOT, PAINT);
  for (const s of [-0.14, 0.14]) h.loft('z', THIN, [slice(-0.9, 0.52 + s, 1.98, 0.03, 0.03), slice(-0.86, 0.52 + s, 1.98, 0.035, 0.035)], SOOT);
  // arm, folded half out
  rod(h, [-0.35, 0.82, -0.95], [-0.75, 1.02, -1.7], 0.055, WHITE, PAINT);
  rod(h, [-0.75, 1.02, -1.7], [-0.1, 0.72, -2.25], 0.045, WHITE, PAINT);
  h.loft('z', EIGHT, [slice(-2.42, -0.05, 0.68, 0.18, 0.18), slice(-2.14, -0.05, 0.68, 0.2, 0.2)], SILVER);
  if (!flying) return;
  // the little helicopter, some way off
  const [x, z] = [7, -6];
  box(h, [x, 0.24, z], [0.07, 0.08, 0.07], SILVER, FOIL);
  for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + (i * Math.PI) / 2; rod(h, [x, 0.3, z], [x + Math.cos(a) * 0.3, 0.01, z + Math.sin(a) * 0.3], 0.008, DARK, PAINT); }
  rod(h, [x, 0.3, z], [x, 0.52, z], 0.012);
  for (const [y, a] of [[0.4, 0.4], [0.48, 1.7]]) rod(h, [x - Math.cos(a) * 0.6, y, z - Math.sin(a) * 0.6], [x + Math.cos(a) * 0.6, y, z + Math.sin(a) * 0.6], 0.014, DARK, PAINT);
  cells(h, [x, 0.53, z], 0.08, 0.17);
}

/** Spirit, Opportunity and Zhurong, and smaller: a table of solar cells on six wheels. `k`: size against Spirit. */
function smallRover(h: Hull, k: number, ox = 0, oz = 0, wings = true): void {
  const at = (x: number, y: number, z: number): P => [ox + x * k, y * k, oz + z * k];
  for (const s of [-1, 1]) {
    for (const z of [-0.7, 0, 0.7]) wheel(h, ox + s * 0.52 * k, oz + z * k, 0.13 * k, 0.16 * k);
    rod(h, at(s * 0.47, 0.18, -0.7), at(s * 0.44, 0.44, -0.1), 0.022 * k, SILVER);
    rod(h, at(s * 0.44, 0.44, -0.1), at(s * 0.47, 0.18, 0.7), 0.022 * k, SILVER);
  }
  box(h, at(0, 0.45, 0), [0.3 * k, 0.1 * k, 0.45 * k], GOLD, FOIL);
  cells(h, at(0, 0.58, 0.08), 0.4 * k, 0.72 * k);
  if (wings) for (const s of [-1, 1]) { cells(h, at(s * 0.75, 0.6, 0.15), 0.34 * k, 0.5 * k); cells(h, at(s * 0.3, 0.59, 0.98), 0.26 * k, 0.2 * k); }
  rod(h, at(0, 0.58, -0.5), at(0, 1.4, -0.5), 0.04 * k, WHITE, PAINT);
  box(h, at(0, 1.45, -0.52), [0.17 * k, 0.05 * k, 0.06 * k], WHITE);
  for (const s of [-0.11, 0.11]) h.loft('z', THIN, [slice(oz - 0.62 * k, ox + s * k, 1.45 * k, 0.028 * k, 0.028 * k), slice(oz - 0.56 * k, ox + s * k, 1.45 * k, 0.03 * k, 0.03 * k)], SOOT, PAINT, { plain: true });
  disc(h, at(0.28, 0.72, 0.4), 0.14 * k, 0.03 * k, WHITE);
  rod(h, at(0.28, 0.58, 0.4), at(0.28, 0.72, 0.4), 0.02 * k);
}

/** A landing table on four legs, with what it carries. */
function table(h: Hull, o: { w: number; low: number; high: number; reach: number; foil: RGB; wings?: number; top?: boolean }): void {
  h.loft('y', EIGHT, [slice(o.low, 0, 0, o.w, o.w), slice(o.high, 0, 0, o.w * 1.02, o.w * 1.02)], o.foil, FOIL);
  disc(h, [0, o.high, 0], o.w * 0.9, 0.05, SILVER, METAL);
  bell(h, o.low * 0.4, o.low + 0.1, o.w * 0.34);
  legs(h, 4, Math.PI / 4, o.w * 0.95, o.high * 0.9, o.reach, o.w * 0.24, 0.055);
  for (const s of [-1, 1]) if (o.wings) { cells(h, [s * (o.w + o.wings * 1.1), o.high + 0.12, 0], o.wings, o.w * 0.7, s * 0.12); rod(h, [s * o.w * 0.8, o.high, 0], [s * (o.w + 0.1 * o.wings), o.high + 0.05, 0], 0.035); }
  if (o.top) { box(h, [0, o.high + 0.22, 0.2], [o.w * 0.5, 0.18, o.w * 0.36], o.foil, FOIL); rod(h, [o.w * 0.5, o.high, -o.w * 0.5], [o.w * 0.5, o.high + 0.9, -o.w * 0.5], 0.03, WHITE, PAINT); dish(h, [-o.w * 0.5, o.high + 0.35, -o.w * 0.3], 0.3); }
  else { disc(h, [0, o.high + 0.03, 0], o.w * 0.5, 0.05, SOOT); for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 2; rod(h, [Math.cos(a) * o.w * 0.62, o.high, Math.sin(a) * o.w * 0.62], [Math.cos(a) * o.w * 0.62, o.high + 0.3, Math.sin(a) * o.w * 0.62], 0.05); } }
  rod(h, [0.25, o.low, -o.w], [0.25, 0.02, -o.w - o.high * 1.6], 0.03);
  rod(h, [-0.25, o.low, -o.w], [-0.25, 0.02, -o.w - o.high * 1.6], 0.03);
}

function viking(h: Hull): void {
  const six: Outline = [[1, 0.25], [0.3, 1], [-0.3, 1], [-1, 0.25], [-0.72, -0.8], [0.72, -0.8]];
  h.loft('y', six, [slice(0.42, 0, 0, 1.05, 1.05), slice(0.88, 0, 0, 1.05, 1.05)], WHITE);
  legs(h, 3, -Math.PI / 2, 0.95, 0.8, 1.65, 0.17, 0.045);
  for (const s of [-1, 1]) {
    h.loft('y', EIGHT, [slice(0.88, 0.45, s * 0.55, 0.3, 0.3), slice(1.18, 0.45, s * 0.55, 0.24, 0.24)], WHITE);
    h.loft('y', THIN, [slice(0.88, -0.62, s * 0.5, 0.09, 0.09), slice(1.34, -0.62, s * 0.5, 0.09, 0.09)], WHITE);
    h.loft('y', THIN, [slice(1.24, -0.64, s * 0.5, 0.1, 0.06), slice(1.3, -0.64, s * 0.5, 0.1, 0.06)], SOOT);
    h.loft('x', ROUND, [slice(s * 1.3 - 0.25, 0.25, 0.68, 0.24, 0.24), slice(s * 1.3 + 0.25, 0.25, 0.68, 0.24, 0.24)], WHITE);
  }
  rod(h, [0, 0.88, 0.85], [0, 1.7, 0.85], 0.03);
  dish(h, [0, 1.7, 0.85], 0.38);
  // the arm that scooped up soil
  rod(h, [0.1, 0.8, -1.0], [0.3, 0.62, -2.9], 0.035);
  box(h, [0.3, 0.52, -3.0], [0.06, 0.06, 0.16], SILVER, METAL);
  rod(h, [-0.9, 0.9, 0.4], [-1.25, 1.35, 0.9], 0.02);
}
function roundWings(h: Hull, r: number, deck: number, quake: boolean): void {
  h.loft('y', EIGHT, [slice(0.55, 0, 0, deck, deck), slice(0.85, 0, 0, deck, deck)], GOLD, FOIL);
  disc(h, [0, 0.85, 0], deck * 1.02, 0.04, WHITE);
  legs(h, 3, Math.PI / 2, deck * 0.9, 0.75, deck * 1.35, 0.15, 0.045);
  for (const s of [-1, 1]) {
    const x = s * (deck + r * 1.05);
    disc(h, [x, 0.9, 0], r, 0.015, SILVER, METAL);
    disc(h, [x, 0.915, 0], r * 0.98, 0.006, CELL, CELLS);
    for (let i = 0; i < 10; i++) { const a = (i * Math.PI) / 5; rod(h, [x, 0.93, 0], [x + Math.cos(a) * r, 0.93, Math.sin(a) * r], 0.012); }
    rod(h, [s * deck * 0.9, 0.88, 0], [x - s * r * 0.95, 0.9, 0], 0.03);
  }
  box(h, [0.1, 0.99, 0.25], [0.24, 0.1, 0.2], WHITE);
  box(h, [-0.4, 0.96, -0.1], [0.14, 0.07, 0.22], DARK);
  rod(h, [-0.3, 0.88, 0.4], [-0.3, 1.9, 0.4], 0.025);
  box(h, [-0.3, 1.92, 0.4], [0.09, 0.05, 0.06], WHITE);
  rod(h, [0.35, 0.9, -0.45], [0.55, 1.35, -1.2], 0.03);
  rod(h, [0.55, 1.35, -1.2], [0.3, 0.55, -1.95], 0.025);
  if (!quake) return;
  // the dome over the instrument that listens for quakes
  h.loft('y', ROUND, [slice(0, -2.1, 0.2, 0.36, 0.36), slice(0.14, -2.1, 0.2, 0.33, 0.33), slice(0.28, -2.1, 0.2, 0.2, 0.2), slice(0.33, -2.1, 0.2, 0.06, 0.06)], WHITE, PAINT, { plain: true });
  box(h, [-1.1, 0.18, -2.0], [0.07, 0.18, 0.1], DARK);
}
function pathfinder(h: Hull): void {
  // a pyramid that opened like a flower
  box(h, [0, 0.16, 0], [0.45, 0.14, 0.4], GOLD, FOIL);
  for (let i = 0; i < 3; i++) {
    const a = Math.PI / 2 + (i * 2 * Math.PI) / 3;
    const [x, z] = [Math.cos(a) * 1.0, Math.sin(a) * 1.0];
    disc(h, [x, 0.1, z], 0.58, 0.02, SILVER, METAL);
    disc(h, [x, 0.12, z], 0.55, 0.008, CELL, CELLS);
    for (const b of [-0.5, 0.5]) h.loft('y', ROUND, [slice(0, z + 0.85 * Math.sin(a + b), x + 0.85 * Math.cos(a + b), 0.3, 0.3), slice(0.1, z + 0.85 * Math.sin(a + b), x + 0.85 * Math.cos(a + b), 0.24, 0.24)], WHITE, PAINT, { plain: true });
  }
  rod(h, [0, 0.3, 0], [0, 1.45, 0], 0.045);
  box(h, [0, 1.5, 0], [0.13, 0.07, 0.07], GOLD, FOIL);
  disc(h, [0.25, 0.55, 0.1], 0.15, 0.03, WHITE);
  smallRover(h, 0.42, 2.6, -2.4, false);
}
function ball(h: Hull): void {
  const ring = (y: number, r: number): ReturnType<typeof slice> => slice(y, 0, 0, r, r);
  h.loft('y', ROUND, [0, 0.2, 0.45, 0.7, 0.88, 0.98].map((t) => ring(0.02 + 0.58 * t, 0.29 * Math.sqrt(Math.max(0.02, 1 - (2 * t - 1) ** 2)))), SILVER, FOIL, { smooth: 3 });
  for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + (i * Math.PI) / 2; h.loft('y', EIGHT, [slice(0.03, Math.sin(a) * 0.52, Math.cos(a) * 0.52, 0.25, 0.25), slice(0.05, Math.sin(a) * 0.52, Math.cos(a) * 0.52, 0.25, 0.25)], WHITE, PAINT, { plain: true }); rod(h, [Math.cos(a) * 0.15, 0.5, Math.sin(a) * 0.15], [Math.cos(a) * 0.4, 1.15, Math.sin(a) * 0.4], 0.008); }
  h.loft('y', THIN, [ring(0.56, 0.05), ring(0.72, 0.04)], DARK, PAINT, { plain: true });
}
function lunokhod(h: Hull): void {
  for (const s of [-1, 1]) for (const z of [-0.95, -0.32, 0.32, 0.95]) { wheel(h, s * 0.8, z, 0.255, 0.2); rod(h, [s * 0.66, 0.26, z], [s * 0.5, 0.55, z], 0.03); }
  h.loft('y', ROUND, [slice(0.5, 0, 0, 0.62, 0.55), slice(0.75, 0, 0, 0.85, 0.74), slice(1.1, 0, 0, 1.06, 0.93), slice(1.16, 0, 0, 1.08, 0.95)], SILVER, FOIL);
  disc(h, [0, 1.16, 0], 0.9, 0.03, WHITE);
  // the lid, lined with solar cells, stands open at the back
  h.loft('y', ROUND, [slice(1.2, 1.1, 0, 0.1, 0.9), slice(2.1, 1.75, 0, 0.1, 0.9)], SILVER, METAL);
  h.loft('y', sq, [slice(1.25, 1.03, 0, 0.02, 0.6), slice(2.02, 1.58, 0, 0.02, 0.6)], CELL, CELLS, { plain: true });
  for (const s of [-0.2, 0.2]) h.loft('z', THIN, [slice(-1.12, s, 0.92, 0.07, 0.07), slice(-0.9, s, 0.92, 0.08, 0.08)], SOOT);
  rod(h, [0.35, 1.18, -0.6], [0.35, 1.62, -0.75], 0.03);
  h.loft('y', THIN, [slice(1.55, -0.78, 0.35, 0.07, 0.07), slice(1.9, -0.92, 0.35, 0.05, 0.05)], GOLD, FOIL);
  box(h, [-0.3, 0.95, -1.05], [0.16, 0.06, 0.1], DARK);
}

export interface LanderShape {
  draw(h: Hull): void;
  /** the parts that keep light from the rest */
  blocks: readonly Block[];
  /** nobody walks into it: half width, m */
  wide: number;
}
const under = (r: number, y: number): readonly Block[] => [[[0, y, 0], [0, y + 0.1, 0], r]];

/** A ball, or an egg: `k` times as high as wide. */
const ball_ = (h: Hull, [x, y, z]: P, r: number, c: RGB, k = 1, kind = PAINT): void => {
  const s = Array.from({ length: 9 }, (_, i) => { const a = (i / 8) * Math.PI * 0.96 + 0.06; return slice(y - r * k * Math.cos(a), z, x, r * Math.sin(a), r * Math.sin(a)); });
  h.loft('y', ROUND, s, c, kind, { smooth: 2 });
};
interface Someone { skin: RGB; hair: RGB; coat: RGB; trim: RGB; legs: RGB; shoes: RGB; size: number; bob: boolean }
/** Somebody who sits and looks up at the western sky. `s`: the side on which the other one sits, `at`: where, m from the middle. */
function sitting(h: Hull, at: number, s: number, o: Someone): void {
  const k = o.size;
  const p = (x: number, y: number, z: number): P => [x * k + 0.1, 0.46 + y * k, at + z * k];
  // legs over the edge of the rock, one drawn up a little
  for (const [side, up] of [[s, 0], [-s, 0.07]] as const) {
    const [hip, knee, foot] = [p(0, 0.1, side * 0.09), p(-0.44, 0.13 + up, side * 0.11), p(-0.5 - up, -0.3 + up, side * 0.1)];
    rod(h, hip, knee, 0.085 * k, o.legs, PAINT, 0.065 * k);
    ball_(h, knee, 0.068 * k, o.legs);
    rod(h, foot, knee, 0.05 * k, o.legs, PAINT, 0.064 * k);
    h.loft('x', BOX, [slice(foot[0] - 0.2 * k, foot[2], foot[1] - 0.05 * k, 0.04 * k, 0.03 * k), slice(foot[0] - 0.08 * k, foot[2], foot[1] - 0.03 * k, 0.05 * k, 0.05 * k), slice(foot[0] + 0.07 * k, foot[2], foot[1], 0.05 * k, 0.08 * k)], o.shoes);
  }
  // the coat leans back a little, and toward the other one
  const spine = (y: number, w: number, d: number): ReturnType<typeof slice> => slice(0.46 + y * k, at + s * 0.06 * y * k, 0.1 + (0.03 + 0.1 * y) * k, w * k, d * k);
  h.loft('y', EIGHT, [spine(0.0, 0.17, 0.13), spine(0.14, 0.175, 0.13), spine(0.34, 0.19, 0.125), spine(0.5, 0.2, 0.115), spine(0.57, 0.13, 0.09)], o.coat, PAINT, { smooth: 3 });
  h.loft('y', EIGHT, [spine(0.01, 0.182, 0.142), spine(0.05, 0.184, 0.143)], o.trim);
  h.loft('y', EIGHT, [spine(0.545, 0.115, 0.1), spine(0.63, 0.105, 0.095)], o.trim);
  const q = (x: number, y: number, z: number): P => { const v = p(x, y, z); return [v[0] + 0.1 * y * k, v[1], v[2] + s * 0.06 * y * k]; };
  // the outer hand rests behind on the rock, the inner one lies between the two
  for (const [side, elbow, hand] of [[-s, q(0.16, 0.25, -s * 0.27), q(0.26, 0.03, -s * 0.29)], [s, q(-0.08, 0.24, s * 0.25), p(-0.2, 0.11, s * 0.25)]] as const) {
    const top = q(0.02, 0.49, side * 0.19);
    ball_(h, top, 0.07 * k, o.coat);
    rod(h, elbow, top, 0.052 * k, o.coat, PAINT, 0.064 * k);
    ball_(h, elbow, 0.053 * k, o.coat);
    rod(h, hand, elbow, 0.04 * k, o.coat, PAINT, 0.05 * k);
    ball_(h, hand, 0.042 * k, o.skin);
  }
  // the head, tipped back to look up
  const c = q(0.03, 0.78, s * 0.03);
  rod(h, q(0.03, 0.58, s * 0.01), [c[0], c[1] - 0.05 * k, c[2]], 0.05 * k, o.skin, PAINT);
  ball_(h, c, 0.098 * k, o.skin, 1.18);
  rod(h, [c[0] - 0.09 * k, c[1] + 0.005, c[2]], [c[0] - 0.115 * k, c[1] + 0.02 * k, c[2]], 0.012 * k, o.skin, PAINT);
  for (const e of [-1, 1]) ball_(h, [c[0] - 0.084 * k, c[1] + 0.035 * k, c[2] + e * 0.036 * k], 0.013 * k, SOOT);
  const hair = (x: number, y: number, z: number, r: number, t: number): void => ball_(h, [c[0] + x * k, c[1] + y * k, c[2] + z * k], r * k, o.hair, t);
  hair(0.025, 0.035, 0, 0.11, 1.05);
  if (o.bob) {
    // cut level at the chin, longer at the sides
    for (const e of [-1, 1]) { hair(0.01, -0.035, e * 0.078, 0.05, 1.9); hair(-0.05, 0.075, e * 0.045, 0.05, 0.9); }
    hair(0.06, -0.03, 0, 0.075, 1.5);
  } else {
    // swept up and back
    for (let i = 0; i < 5; i++) hair(-0.065 + 0.04 * i, 0.125 - 0.012 * i * i * 0.5, 0, 0.05 - 0.003 * i, 1.15);
  }
}
/** Two people on a rock on the Moon, side by side, looking at the Earth. */
function dreamers(h: Hull): void {
  const ROCK: RGB = [0.06, 0.058, 0.056];
  h.loft('y', EIGHT, [slice(-0.3, 0, 0.35, 1.25, 0.72), slice(0.1, 0.03, 0.34, 1.18, 0.66), slice(0.36, -0.02, 0.32, 1.02, 0.55), slice(0.46, 0, 0.3, 0.86, 0.46)], ROCK, PAINT, { smooth: 2 });
  h.loft('y', EIGHT, [slice(-0.2, 1.35, 0.7, 0.4, 0.34), slice(0.14, 1.33, 0.68, 0.3, 0.25), slice(0.22, 1.32, 0.68, 0.16, 0.14)], ROCK);
  sitting(h, 0.27, -1, { skin: [0.4, 0.28, 0.22], hair: [0.5, 0.47, 0.6], coat: [0.34, 0.33, 0.37], trim: [0.12, 0.11, 0.15], legs: [0.07, 0.065, 0.085], shoes: [0.5, 0.48, 0.55], size: 0.96, bob: true });
  sitting(h, -0.29, 1, { skin: [0.3, 0.19, 0.13], hair: [0.05, 0.035, 0.03], coat: [0.42, 0.27, 0.02], trim: [0.1, 0.16, 0.17], legs: [0.06, 0.07, 0.09], shoes: [0.3, 0.06, 0.05], size: 1.04, bob: false });
}
/** Not on any list: you have to come across them. */
export const SECRETS: Record<string, readonly { lat: number; lon: number; shape: LanderShape; say: string }[]> = {
  Moon: [{ lat: 0.67655, lon: 23.47005, shape: { draw: dreamers, blocks: under(0.5, 0.5), wide: 1.3 }, say: 'Lucy and David. They made it to the Moon.' }],
};

/** What stands at each landing place, by its name in the list of sites. */
export const LANDERS: Record<string, LanderShape> = {
  'Apollo 11': { draw: (h) => eagle(h, true, false), blocks: under(1.9, 2), wide: 3 },
  'Apollo 12': { draw: (h) => eagle(h, false, false), blocks: under(1.9, 2), wide: 3 },
  'Apollo 14': { draw: (h) => eagle(h, false, false), blocks: under(1.9, 2), wide: 3 },
  'Apollo 15': { draw: (h) => eagle(h, false, true), blocks: under(1.9, 2), wide: 3 },
  'Apollo 16': { draw: (h) => eagle(h, false, true), blocks: under(1.9, 2), wide: 3 },
  'Apollo 17': { draw: (h) => eagle(h, false, true), blocks: under(1.9, 2), wide: 3 },
  'Luna 9': { draw: ball, blocks: [], wide: 0.6 },
  'Lunokhod 1': { draw: lunokhod, blocks: under(0.75, 0.9), wide: 1.3 },
  'Chang’e 3': { draw: (h) => { table(h, { w: 1.1, low: 0.9, high: 2, reach: 2.4, foil: GOLD, wings: 1.2, top: true }); smallRover(h, 1, 5.5, -6); }, blocks: under(1, 1.4), wide: 2 },
  'Chang’e 4': { draw: (h) => { table(h, { w: 1.1, low: 0.9, high: 2, reach: 2.4, foil: GOLD, wings: 1.2, top: true }); smallRover(h, 1, 5.5, -6); }, blocks: under(1, 1.4), wide: 2 },
  'Chang’e 6': { draw: (h) => table(h, { w: 1.3, low: 0.9, high: 2.1, reach: 2.7, foil: GOLD, wings: 1.1 }), blocks: under(1.1, 1.5), wide: 2 },
  'Chandrayaan-3': { draw: (h) => { table(h, { w: 0.95, low: 0.75, high: 1.75, reach: 1.9, foil: GOLD, top: true }); smallRover(h, 0.75, 5, -5, false); }, blocks: under(0.85, 1.2), wide: 1.7 },
  'Blue Ghost': { draw: (h) => table(h, { w: 1.35, low: 0.7, high: 1.75, reach: 2.2, foil: SILVER, top: true }), blocks: under(1.2, 1.2), wide: 2 },
  'Viking 1': { draw: viking, blocks: under(0.8, 0.65), wide: 1.6 },
  'Viking 2': { draw: viking, blocks: under(0.8, 0.65), wide: 1.6 },
  Pathfinder: { draw: pathfinder, blocks: [], wide: 1.6 },
  Spirit: { draw: (h) => smallRover(h, 1), blocks: under(0.45, 0.5), wide: 1 },
  Opportunity: { draw: (h) => smallRover(h, 1), blocks: under(0.45, 0.5), wide: 1 },
  Phoenix: { draw: (h) => roundWings(h, 0.9, 0.75, false), blocks: under(0.6, 0.7), wide: 1.5 },
  Curiosity: { draw: (h) => bigRover(h, false), blocks: under(0.6, 0.85), wide: 1.6 },
  InSight: { draw: (h) => roundWings(h, 1.08, 0.8, true), blocks: under(0.65, 0.7), wide: 1.6 },
  Perseverance: { draw: (h) => bigRover(h, true), blocks: under(0.6, 0.85), wide: 1.6 },
  Zhurong: { draw: (h) => smallRover(h, 1.25), blocks: under(0.55, 0.6), wide: 1.3 },
};
