import { BufferGeometry, CanvasTexture, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping } from 'three';
import type { RGB } from '../data/ground';
import { BLACK, DARK, Hull, round, slice, STEEL, THIN, type Outline } from './shipHull';
import { FOIL, METAL, PAINT } from './shipShaders';

/** The Saturn V of Apollo 11 in metres, along +y from the ends of its big engines (y = 0) to the tip (110.6). Heights and widths are the real ones; the paint and the small
 *  parts are simplified. Engines and fins lie along x and z. */

/** The skin that takes its paint from the sheet made by `paintSheet`. */
export const SKIN = 11;
export const PITCH = 10; // concrete, in the shader of the rocket
/** How much of the rocket the paint sheet covers. */
export const PAINTED = 86;
const [R1, R3, RS] = [5.03, 3.3, 1.955];
/** Heights at which the parts meet. */
export const AT = { skirt: 42.9, second: 47.64, inter: 66.92, third: 72.2, unit: 84.79, adapter: 85.7, service: 94.24, cabin: 98.2, tip: 110.64 } as const;
/** Where the engines sit, round the middle one. */
export const F1_AT = 4.62;
export const J2_AT = 2.67;

const WHITE: RGB = [0.8, 0.795, 0.775];
const SILVER: RGB = [0.56, 0.56, 0.55];
const SOOT: RGB = [0.03, 0.03, 0.033];
const MANY = round(72);
const MORE = round(36);
const SQ: Outline = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
type P = readonly [number, number, number];

/** A straight beam between two points, square across. */
export function beam(h: Hull, a: P, b: P, r: number, c: RGB, kind = PAINT): void {
  const d = [0, 1, 2].map((i) => Math.abs(b[i] - a[i]));
  const k = d[1] >= d[0] && d[1] >= d[2] ? 1 : d[0] > d[2] ? 0 : 2;
  const [p, q] = a[k] < b[k] ? [a, b] : [b, a];
  const long = Math.hypot(...d);
  const [i, j] = k === 1 ? [2, 0] : k === 0 ? [2, 1] : [0, 1];
  const grow = (n: number): number => long / Math.max(1e-6, Math.hypot(d[k], d[n === i ? j : i]));
  const at = (v: P): ReturnType<typeof slice> => slice(v[k], v[i], v[j], r * grow(i), r * grow(j));
  h.loft((['x', 'y', 'z'] as const)[k], SQ, [at(p), at(q)], c, kind, { plain: true });
}
export const block = (h: Hull, [x, y, z]: P, [w, t, d]: P, c: RGB, kind = PAINT): void => h.loft('z', SQ, [slice(z - d, x, y, w, t), slice(z + d, x, y, w, t)], c, kind, { plain: true });
/** Rings round the axis: [height, radius]. */
function turned(h: Hull, rows: readonly (readonly [number, number])[], c: RGB, kind = PAINT, o: { inside?: boolean; outline?: Outline; x?: number; z?: number } = {}): void {
  h.loft('y', o.outline ?? MORE, rows.map(([y, r]) => slice(y, o.z ?? 0, o.x ?? 0, r, r)), c, kind, { open: true, inside: o.inside });
}
const lid = (h: Hull, y: number, r: number, c: RGB, kind = PAINT): void => h.loft('y', MANY, [slice(y - 0.05, 0, 0, r, r), slice(y, 0, 0, r, r)], c, kind, { plain: true });

/** A rocket engine whose end is at `y`, `r` wide there and `long` high. */
function engine(h: Hull, x: number, z: number, y: number, r: number, long: number, c: RGB, kind: number): void {
  const bell: [number, number][] = [[0, 1], [0.12, 0.955], [0.3, 0.85], [0.5, 0.68], [0.66, 0.48], [0.76, 0.3], [0.8, 0.27]].map(([t, w]) => [y + t * long, w * r]);
  turned(h, bell, c, kind, { x, z });
  turned(h, bell.map(([a, b]) => [a + 0.01, b * 0.97] as [number, number]), SOOT, PAINT, { x, z, inside: true });
  // stiffening rings, then pumps and pipes over the throat
  for (const t of [0.03, 0.17, 0.32, 0.47]) turned(h, [[y + t * long - 0.05, r * (1.02 - t * t * 1.15)], [y + t * long + 0.05, r * (1.02 - t * t * 1.15)]], STEEL, METAL, { x, z });
  turned(h, [[y + 0.78 * long, r * 0.3], [y + 0.84 * long, r * 0.46], [y + 0.95 * long, r * 0.44], [y + long, r * 0.2]], STEEL, METAL, { x, z });
  for (const s of [-1, 1]) {
    h.loft('y', THIN, [slice(y + 0.55 * long, z + s * r * 0.72, x, r * 0.2, r * 0.2), slice(y + 0.92 * long, z + s * r * 0.52, x, r * 0.24, r * 0.24)], SILVER, METAL);
    beam(h, [x + s * r * 0.62, y + 0.5 * long, z], [x + s * r * 0.3, y + 1.05 * long, z], r * 0.06, SILVER, METAL);
  }
}

function first(): BufferGeometry {
  const h = new Hull();
  turned(h, [[5.47, R1], [12.2, R1], [18.2, R1], [24.9, R1], [38.2, R1], [AT.skirt, R1]], WHITE, SKIN, { outline: MANY });
  lid(h, 5.5, R1, DARK);
  lid(h, AT.skirt - 0.6, R1 * 0.995, STEEL, METAL);
  // the oxygen tank's round top, seen when the stage has dropped off
  turned(h, [[AT.skirt - 0.6, 4.85], [AT.skirt + 0.5, 4.3], [AT.skirt + 1.2, 3], [AT.skirt + 1.5, 1.2], [AT.skirt + 1.55, 0.02]], SILVER, METAL, { outline: MANY });
  // heat shield under the floor
  turned(h, [[3.9, R1 * 0.96], [5.5, R1]], [0.34, 0.33, 0.32], METAL, { outline: MANY });
  lid(h, 3.95, R1 * 0.96, [0.3, 0.29, 0.28], FOIL);
  engine(h, 0, 0, 0, 1.86, 5.2, [0.5, 0.49, 0.47], FOIL);
  for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    engine(h, x * F1_AT, z * F1_AT, 0, 1.86, 5.2, [0.5, 0.49, 0.47], FOIL);
    // fairing over the engine, and a fin on it
    h.loft('y', MORE, [[2.6, 5.0, 2.28], [4.6, 4.95, 2.2], [8.4, 4.6, 1.55], [11.6, 4.35, 0.95], [13.4, 4.25, 0.72]].map(([y, m, r]) => slice(y, z * m, x * m, r, r)), WHITE, PAINT, { open: true });
    h.loft('y', MORE, [slice(2.6, z * 5, x * 5, 2.2, 2.2), slice(5.4, z * 4.9, x * 4.9, 2.1, 2.1)], SOOT, PAINT, { open: true, inside: true });
    const fin = (y: number, from: number, to: number, t: number): ReturnType<typeof slice> => {
      const [m, w] = [(from + to) / 2, (to - from) / 2];
      return x ? slice(y, 0, x * m, t, w) : slice(y, z * m, 0, w, t);
    };
    h.loft('y', SQ, [fin(3.1, 6.2, 9.55, 0.12), fin(4.4, 6.2, 9.55, 0.26), fin(5.6, 6.1, 9.2, 0.24), fin(8.6, 5.4, 6.3, 0.1)], SILVER, METAL, { open: true });
    h.loft('y', SQ, [fin(3.08, 6.2, 9.55, 0.12), fin(3.12, 6.2, 9.55, 0.12)], SILVER, METAL, { plain: true });
  }
  // the tunnels for cables and pipes up the side
  for (const a of [0.9, 4.1]) {
    const [x, z] = [Math.cos(a) * R1, Math.sin(a) * R1];
    h.loft('y', THIN, [slice(12, z, x, 0.02, 0.02), slice(13, z, x, 0.34, 0.34), slice(40, z, x, 0.34, 0.34), slice(41, z, x, 0.02, 0.02)], WHITE);
  }
  return h.build([[[0, 8, 0], [0, 40, 0], R1]]);
}
/** The ring round the second stage's engines, dropped half a minute later. */
function ring(): BufferGeometry {
  const h = new Hull();
  const rows = [[AT.skirt, R1], [AT.second, R1]] as [number, number][];
  turned(h, rows, WHITE, SKIN, { outline: MANY });
  turned(h, rows.map(([y, r]) => [y, r * 0.985] as [number, number]), [0.32, 0.36, 0.25], PAINT, { outline: MANY, inside: true });
  for (let i = 1; i < 5; i++) turned(h, [[AT.skirt + i, R1 * 0.985], [AT.skirt + i, R1 * 0.955], [AT.skirt + i + 0.12, R1 * 0.955], [AT.skirt + i + 0.12, R1 * 0.985]], [0.28, 0.31, 0.22], PAINT, { outline: MANY, inside: true });
  // small solid rockets that settle the fuel
  for (let i = 0; i < 4; i++) {
    const a = 0.4 + (i * Math.PI) / 2;
    const [x, z] = [Math.cos(a) * (R1 + 0.2), Math.sin(a) * (R1 + 0.2)];
    h.loft('y', THIN, [slice(AT.skirt + 0.3, z, x, 0.16, 0.16), slice(AT.skirt + 0.9, z, x, 0.3, 0.3), slice(AT.second - 1.6, z, x, 0.3, 0.3), slice(AT.second - 0.7, z * 0.97, x * 0.97, 0.03, 0.03)], WHITE);
  }
  return h.build([]);
}
function second(): BufferGeometry {
  const h = new Hull();
  turned(h, [[AT.second, R1], [56, R1], [AT.inter, R1], [AT.third, R3 + 0.05]], WHITE, SKIN, { outline: MANY });
  // the round bottom of the tank and the frame that holds the engines
  turned(h, [[AT.second + 0.02, R1], [AT.second - 0.5, 4.6], [AT.second - 1.3, 3.2], [AT.second - 1.5, 0.02]], [0.42, 0.4, 0.34], FOIL, { outline: MANY });
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    beam(h, [0, AT.second - 1.6, 0], [Math.cos(a) * 4.8, AT.second - 0.3, Math.sin(a) * 4.8], 0.16, STEEL, METAL);
  }
  for (const [x, z] of [[0, 0], [J2_AT, 0], [-J2_AT, 0], [0, J2_AT], [0, -J2_AT]]) engine(h, x, z, AT.second - 4.55, 1, 3.3, [0.42, 0.41, 0.4], METAL);
  turned(h, [[AT.third - 0.1, R3], [AT.third - 2, 2.2], [AT.third - 2.6, 0.02]], [0.3, 0.33, 0.24], PAINT, { inside: false });
  h.loft('y', THIN, [slice(48, 1.6, -R1 + 0.25, 0.02, 0.02), slice(49, 1.6, -R1 + 0.25, 0.4, 0.4), slice(65, 1.6, -R1 + 0.25, 0.4, 0.4), slice(66, 1.6, -R1 + 0.25, 0.02, 0.02)], WHITE);
  return h.build([]);
}
function third(): BufferGeometry {
  const h = new Hull();
  turned(h, [[AT.third, R3], [AT.unit, R3], [AT.adapter, R3], [AT.service, RS]], WHITE, SKIN, { outline: MANY });
  turned(h, [[AT.third + 0.05, R3], [AT.third - 0.2, 2.9], [AT.third - 1, 1.7], [AT.third - 1.3, 0.02]], [0.45, 0.43, 0.38], FOIL, { outline: MANY });
  engine(h, 0, 0, AT.third - 4.3, 1, 3.3, [0.42, 0.41, 0.4], METAL);
  // two packs of small thrusters
  for (const s of [-1, 1]) h.loft('y', MORE, [slice(73, 0, s * R3, 0.1, 0.1), slice(73.6, 0, s * (R3 + 0.15), 0.5, 0.42), slice(75.2, 0, s * (R3 + 0.15), 0.5, 0.42), slice(76, 0, s * R3, 0.05, 0.05)], WHITE);
  // the service module, silver with white radiators
  turned(h, [[AT.service, RS], [AT.cabin, RS]], [0.62, 0.62, 0.61], METAL, { outline: MANY });
  for (const a of [0.35, 2.4, 3.5, 5.5]) {
    const o = MANY.filter((_, i) => Math.abs((((i / 72) * Math.PI * 2 - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI) < 0.42);
    const arc = [...o, ...o.map(([x, y]) => [x * 0.9, y * 0.9] as const).reverse()];
    h.loft('y', arc, [slice(AT.service + 0.4, 0, 0, RS * 1.008, RS * 1.008), slice(AT.service + (a > 3 ? 1.9 : 3.3), 0, 0, RS * 1.008, RS * 1.008)], WHITE, PAINT, { plain: true });
  }
  for (let i = 0; i < 4; i++) {
    const a = 0.1 + (i * Math.PI) / 2;
    const [x, z] = [Math.cos(a) * RS * 1.03, Math.sin(a) * RS * 1.03];
    block(h, [x, 96.9, z], [0.14, 0.5, 0.14], SILVER);
    for (const s of [-1, 1]) turned(h, [[96.9 + s * 0.32, 0.03], [96.9 + s * 0.62, 0.12]], DARK, METAL, { x: x * 1.09, z: z * 1.09, outline: THIN });
  }
  // the cabin of the crew
  turned(h, [[AT.cabin, RS], [AT.cabin + 0.3, RS], [AT.cabin + 2.9, 0.62], [AT.cabin + 3.3, 0.45], [AT.cabin + 3.35, 0.02]], [0.6, 0.6, 0.6], METAL, { outline: MANY });
  for (const a of [0.9, 1.5, 2.1]) block(h, [Math.cos(a) * 1.25, AT.cabin + 1.6, Math.sin(a) * 1.25], [0.14, 0.14, 0.14], SOOT, METAL);
  return h.build([]);
}
/** The cover over the cabin with the rocket that would have pulled it away. */
function escape(): BufferGeometry {
  const h = new Hull();
  const y = AT.cabin;
  turned(h, [[y + 0.25, RS + 0.05], [y + 2.95, 0.7], [y + 3.5, 0.36]], WHITE, PAINT, { outline: MANY });
  turned(h, [[y + 0.25, RS + 0.02], [y + 2.95, 0.66]], DARK, PAINT, { outline: MANY, inside: true });
  const [lo, hi] = [y + 2.7, y + 6];
  const at = (i: number, t: number): P => [Math.cos(0.785 + (i * Math.PI) / 2) * (0.78 - 0.36 * t), lo + (hi - lo) * t, Math.sin(0.785 + (i * Math.PI) / 2) * (0.78 - 0.36 * t)];
  for (let i = 0; i < 4; i++) {
    beam(h, at(i, 0), at(i, 1), 0.06, WHITE);
    for (let k = 0; k < 3; k++) {
      beam(h, at(i, k / 3), at(i + 1, (k + 1) / 3), 0.03, WHITE);
      beam(h, at(i, (k + 1) / 3), at(i + 1, (k + 1) / 3), 0.035, WHITE);
    }
  }
  turned(h, [[hi - 0.1, 0.4], [hi + 0.5, 0.33], [hi + 4.9, 0.33], [hi + 5.6, 0.18], [AT.tip - 0.05, 0.02]], WHITE);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    turned(h, [[hi - 0.3, 0.24], [hi + 0.2, 0.1]], SOOT, METAL, { x: Math.cos(a) * 0.5, z: Math.sin(a) * 0.5, outline: THIN });
  }
  turned(h, [[hi + 4.4, 0.345], [hi + 4.9, 0.345]], BLACK);
  return h.build([]);
}

export const saturnParts = (): Record<'first' | 'ring' | 'second' | 'third' | 'escape', BufferGeometry> => ({ first: first(), ring: ring(), second: second(), third: third(), escape: escape() });

/** White paint with black squares, by which the cameras saw it roll, and the red letters. Once round the rocket is the width, `PAINTED` metres the height. */
export function paintSheet(): CanvasTexture {
  const [W, H] = [2048, 4096];
  const c = document.createElement('canvas');
  [c.width, c.height] = [W, H];
  const g = c.getContext('2d')!;
  const y = (m: number): number => H * (1 - m / PAINTED);
  const box = (from: number, to: number, lo: number, hi: number, style: string): void => {
    g.fillStyle = style;
    g.fillRect(from * W, y(hi), (to - from) * W, y(lo) - y(hi));
  };
  box(0, 1, 0, PAINTED, '#e9e8e3');
  // the tanks are sprayed in sheets that differ a little
  for (const [m, tone] of [[12.2, '#e4e3dd'], [24.9, '#eceae6'], [38.2, '#e2e1dc'], [49, '#e7e5df'], [56, '#ebeae4'], [63, '#e5e3dd'], [75, '#eae9e4']] as const) box(0, 1, m, m + 4, tone);
  const black = '#15161a';
  const quarters = (lo: number, hi: number, turn: number, wide = 0.125): void => {
    for (let i = 0; i < 4; i++) {
      const a = (turn + i / 4) % 1;
      box(a, a + wide, lo, hi, black);
      if (a + wide > 1) box(0, a + wide - 1, lo, hi, black);
    }
  };
  quarters(5.4, 18.2, 0.0625);
  quarters(18.2, 24.9, 0.1875);
  quarters(38.2, 44.6, 0.0625);
  box(0, 1, 44.6, 45.3, black);
  quarters(66.92, 70.4, 0.0625);
  quarters(72.2, 75.4, 0.0625);
  box(0, 1, AT.unit, AT.unit + 0.07, '#8a8a88');
  // seams
  for (const m of [12.2, 18.2, 24.9, 31.5, 38.2, AT.skirt, AT.second, 49.4, 54, 58.6, 63.2, AT.inter, AT.third, 75.4, 82.4, AT.adapter]) box(0, 1, m - 0.025, m + 0.025, 'rgba(40, 42, 48, 0.5)');
  // flag and letters, on two sides
  const k = W / (2 * Math.PI * R1); // dots per metre round the rocket
  const up = H / PAINTED;
  const word = (text: string, at: number, top: number, size: number): void => {
    g.fillStyle = '#b3121d';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    [...text].forEach((l, i) => {
      if (l === ' ') return;
      g.save();
      g.translate(at * W, y(top - size * 1.12 * (i + 0.5)));
      g.scale(k * size * 1.05, up * size * 1.28);
      g.font = '900 1px "Arial Black", "Helvetica Neue", Arial, sans-serif';
      g.fillText(l, 0, 0.05);
      g.restore();
    });
  };
  for (const a of [0.125, 0.625]) {
    word('UNITED STATES', a, 38, 0.88);
    word('USA', a, 62.5, 2.6);
  }
  for (const a of [0.125, 0.625]) {
    const [w, h] = [3.4, 2.1];
    const [x0, y0] = [a * W - (w / 2) * k, y(22.6)];
    g.fillStyle = '#eeeeea';
    g.fillRect(x0 - 6, y0 - 6, w * k + 12, h * up + 12);
    for (let i = 0; i < 13; i++) {
      g.fillStyle = i % 2 ? '#f2f1ee' : '#b01826';
      g.fillRect(x0, y0 + (i * h * up) / 13, w * k, (h * up) / 13 + 0.6);
    }
    g.fillStyle = '#1d2b5c';
    g.fillRect(x0, y0, w * k * 0.4, (h * up * 7) / 13);
    g.fillStyle = '#f2f1ee';
    for (let r = 0; r < 9; r++) for (let n = 0; n < 6 - (r % 2); n++) g.fillRect(x0 + w * k * 0.4 * ((n + 0.5 + (r % 2) * 0.5) / 6) - 2, y0 + ((h * up * 7) / 13) * ((r + 0.5) / 9) - 2, 4, 4);
  }
  // streaks down the sides
  g.globalAlpha = 0.05;
  for (let i = 0; i < 260; i++) {
    const s = Math.sin(i * 78.233) * 43758.5453;
    const f = s - Math.floor(s);
    g.fillStyle = f > 0.5 ? '#3a3a36' : '#ffffff';
    g.fillRect(((i * 0.6180339) % 1) * W, ((i * 0.381966 + f) % 1) * H, 3 + f * 14, 60 + f * 300);
  }
  const t = new CanvasTexture(c);
  t.wrapS = RepeatWrapping;
  t.colorSpace = NoColorSpace;
  t.minFilter = LinearMipmapLinearFilter;
  t.anisotropy = 4;
  return t;
}
