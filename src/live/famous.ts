import { Vector3 } from 'three';
import type { Solid } from '../data/places';
import type { Bricks } from '../render/cityMesh';
import { beam, box, frame, round } from '../render/monuments';
import { chhatri, pierced } from '../render/mumbai';
import type { Fact } from './mvt';

/** Famous buildings on the real map that are more than their outline: put up by hand, in their real sizes, after photographs. */

type RGB = readonly number[];
export interface Around { x: number; z: number; w: number; d: number; turn: number }
interface PartOf { facts: Record<string, Fact>; rings: Float32Array[] }
interface Piece { solids: Solid[]; more: (b: Bricks) => void; boxes?: number[][] }
interface Famous { lat: number; lon: number; /** m: how far off its middle may lie, and how large it is at least */ reach: number; least: number; build: (a: Around, parts: PartOf[], rings: Float32Array[]) => Piece }

const tone = (c: RGB, k: number): RGB => c.map((v) => Math.min(255, v * k));
const stone = (b: Bricks, c: RGB): void => void ([b.kind, b.mat, b.colour] = [1, 0, c]);
const solid = (rings: Float32Array[], low: number, top: number, ink: RGB, o: Partial<Solid> = {}): Solid => ({ rings, top, low, kind: 1, roof: 0, roofHeight: 0, wall: 0, cover: 1, ink, kin: 0.37, ...o });
/** the box with `w` as its longer side, turned as `frame` has it */
const long = (a: Around): { turn: number } => ({ turn: a.w >= a.d ? -a.turn : -a.turn + Math.PI / 2 });

const SAND: RGB = [198, 164, 120];
/** 42 m high; the great arch 9 m wide and 21 m high, a smaller one through its sides. */
function indiaGate(a: Around): Piece {
  const { turn } = long(a);
  const at = frame(a.x, 0, a.z, turn);
  const side = (c: number): typeof at => (x, u, e) => at(c + e, u, -x);
  const piers = [-1, 1].flatMap((s) => [-1, 1].map((e) => { const p = at(s * 9.4, 0, e * 6.1); return [p.x, p.z, 4.8, 3.4, -turn, 0, 42, -1]; }));
  return {
    solids: [], boxes: piers,
    more: (b) => {
      for (const s of [-1, 1]) {
        pierced(b, at, -14.1, 14.1, 31, s < 0 ? -9.4 : 4.6, s < 0 ? -4.6 : 9.4, [[0, 4.6, 16.4, 21.4]], SAND);
        pierced(b, side(s * 9.35), -4.6, 4.6, 31, -4.75, 4.75, [[0, 2.5, 8.6, 11.4]], SAND);
      }
      const band = (u: number, h: number, w: number, d: number, k = 1.08): void => { b.small(0, tone(SAND, k)); box(b, at, -w, w, u, u + h, -d, d); };
      // feet of the piers, and the red stone they stand on
      for (const s of [-1, 1]) for (const e of [-1, 1]) {
        const [x0, x1] = s < 0 ? [-14.7, -4.3] : [4.3, 14.7];
        const [d0, d1] = e < 0 ? [-10, -2.4] : [2.4, 10];
        b.small(0, tone(SAND, 0.96));
        box(b, at, x0, x1, -3, 1.9, d0, d1);
        b.small(0, tone(SAND, 1.06));
        box(b, at, s < 0 ? -14.4 : 4.35, s < 0 ? -4.35 : 14.4, 16, 16.7, e < 0 ? -9.75 : 2.5, e < 0 ? -2.5 : 9.75);
        // the sun and the crown on both sides of the arch
        const c = at(s * 9.3, 25.4, e * 9.5);
        for (const r of [1.5, 0.8]) { b.small(0, tone(SAND, r > 1 ? 1.1 : 0.9)); const q = at(s * 9.3, 25.4, e * (9.55 + (1.5 - r) * 0.2)); for (let i = 0; i < 12; i++) { const [p0, p1] = [i, i + 1].map((k) => { const t = (k / 12) * 2 * Math.PI; return at(s * 9.3 + Math.cos(t) * r, 25.4 + Math.sin(t) * r, e * (9.55 + (1.5 - r) * 0.2)); }); b.sheet([q, p0, p1], [[0, 0], [1, 0], [1, 1]]); } }
        void c;
      }
      b.small(0, [150, 92, 70]);
      box(b, at, -17, 17, -3, 0.25, -12.5, 12.5);
      band(30.4, 0.5, 14.5, 9.8);
      band(31, 1.1, 15.2, 10.5);
      stone(b, SAND);
      box(b, at, -14, 14, 32.1, 37, -9.3, 9.3);
      band(36.6, 0.7, 14.6, 9.9);
      stone(b, tone(SAND, 1.02));
      box(b, at, -11.8, 11.8, 37.3, 39.3, -7.8, 7.8);
      box(b, at, -9.4, 9.4, 39.3, 40.8, -6.3, 6.3);
      band(40.6, 0.3, 9.7, 6.6);
      const p = at(0, 0, 0);
      b.small(0, tone(SAND, 1.05));
      round(b, p.x, 40.8, p.z, [[3, 0], [2.4, 0.4], [3.4, 1.2], [3.6, 1.6], [3.1, 1.7], [0.03, 1.5]], 24);
      // INDIA on both fronts
      const letters: [number, number, number, number][][] = [[[0, 0, 0, 1]], [[-0.5, 0, -0.5, 1], [-0.5, 1, 0.5, 0], [0.5, 0, 0.5, 1]], [[-0.45, 0, -0.45, 1], [-0.45, 1, 0.2, 1], [0.2, 1, 0.5, 0.7], [0.5, 0.7, 0.5, 0.3], [0.5, 0.3, 0.2, 0], [0.2, 0, -0.45, 0]], [[0, 0, 0, 1]], [[-0.5, 0, 0, 1], [0, 1, 0.5, 0], [-0.25, 0.4, 0.25, 0.4]]];
      b.small(0, [86, 64, 46]);
      for (const e of [-1, 1]) letters.forEach((l, i) => {
        for (const [x0, y0, x1, y1] of l) {
          const long = Math.hypot((x1 - x0) * 1.5, (y1 - y0) * 2.4);
          const [sx, sy] = [(-(y1 - y0) * 2.4 * 0.21) / long, ((x1 - x0) * 1.5 * 0.21) / long];
          const on = (x: number, y: number, k: number): Vector3 => at(e * ((i - 2) * 2.6 + x * 1.5 + k * sx), 33.3 + y * 2.4 + k * sy, e * 9.5);
          b.sheet([on(x0, y0, -1), on(x1, y1, -1), on(x1, y1, 1), on(x0, y0, 1)], [[0, 0], [long, 0], [long, 0.4], [0, 0.4]]);
        }
      });
    },
  };
}

/** 44 m: a white shaft on a red base, a bronze lotus and a star of glass on top. */
function jaipurColumn(a: Around): Piece {
  const at = frame(a.x, 0, a.z, -a.turn);
  const [WHITE, RED]: RGB[] = [[210, 198, 176], [158, 90, 68]];
  return {
    solids: [], boxes: [[a.x, a.z, 3.4, 3.4, a.turn, 0, 44, -1]],
    more: (b) => {
      stone(b, RED);
      box(b, at, -6, 6, -3, 0.5, -6, 6);
      box(b, at, -4.6, 4.6, 0.5, 1.1, -4.6, 4.6);
      box(b, at, -3.3, 3.3, 1.1, 4.4, -3.3, 3.3);
      stone(b, WHITE);
      box(b, at, -3, 3, 4.4, 8.6, -3, 3);
      b.small(0, tone(WHITE, 1.05));
      box(b, at, -3.5, 3.5, 8.6, 9.2, -3.5, 3.5);
      box(b, at, -2.5, 2.5, 9.2, 10, -2.5, 2.5);
      round(b, a.x, 10, a.z, [[2.3, 0], [2.3, 0.5], [1.9, 0.8], [1.85, 1.2], [1.8, 10], [1.5, 26.4], [1.5, 26.8]], 24);
      box(b, at, -2.1, 2.1, 36.8, 37.5, -2.1, 2.1);
      round(b, a.x, 37.5, a.z, [[1.5, 0], [1.9, 0.7], [1.7, 1.6], [1, 2.3], [0.5, 2.6]], 20);
      // the lotus
      b.small(1, [132, 104, 62]);
      for (let i = 0; i < 8; i++) { const t = (i / 8) * 2 * Math.PI; const [c, s] = [Math.cos(t), Math.sin(t)]; const p = (r: number, u: number, k = 0): Vector3 => new Vector3(a.x + c * r - s * k, 40 + u, a.z + s * r + c * k); b.sheet([p(0.3, 0), p(0.9, 0.8, -0.42), p(1.15, 2), p(0.9, 0.8, 0.42)], [[0, 0], [1, 0], [1, 1], [0, 1]]); }
      b.small(3, [255, 244, 214]);
      for (let i = 0; i < 6; i++) { const t = (i / 6) * Math.PI; for (const k of [0, 1]) { const [dx, dz] = k ? [Math.cos(0.8) * Math.cos(t), Math.sin(0.8) * Math.cos(t)] : [Math.cos(t), 0]; beam(b, new Vector3(a.x - dx * 1.1, 42.6 - Math.sin(t) * 1.1, a.z - dz * 1.1), new Vector3(a.x + dx * 1.1, 42.6 + Math.sin(t) * 1.1, a.z + dz * 1.1), 0.16); } }
    },
  };
}

/** The President's House: red stone below, cream above, a colonnade to the east and the great copper dome. Outline and heights of its parts from the map. */
function rashtrapati(a: Around, parts: PartOf[], whole: Float32Array[]): Piece {
  const [CREAM, RED]: RGB[] = [[204, 178, 138], [158, 90, 68]];
  const mid = (r: Float32Array): [number, number, number] => { let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity]; for (let i = 0; i < r.length; i += 2) [x0, x1, z0, z1] = [Math.min(x0, r[i]), Math.max(x1, r[i]), Math.min(z0, r[i + 1]), Math.max(z1, r[i + 1])]; return [(x0 + x1) / 2, (z0 + z1) / 2, Math.min(x1 - x0, z1 - z0) / 2]; };
  const main = parts.find((p) => !(Number(p.facts.min_height) > 0) && mid(p.rings[0])[2] > 60);
  const body = main?.rings ?? whole;
  const solids = [solid(body, 0, 5.6, RED), solid(body, 5.6, 20, CREAM)];
  const domes: [number, number][] = [];
  let great: [number, number, number] = [0, 0, 0];
  for (const p of parts) {
    const [lo, hi] = [Number(p.facts.min_height) || 0, Number(p.facts.height) || 0];
    if (!hi || p === main) continue;
    const m = mid(p.rings[0]);
    if (lo >= 43 && m[2] > 7) great = m;
    else if (lo === 20 && m[2] < 6) domes.push([m[0], m[1]]);
    else if (lo < 43 && m[2] > 9) solids.push(solid(p.rings, lo, hi, lo >= 27 && hi < 36 ? RED : CREAM));
  }
  const ring = body[0];
  return {
    solids,
    more: (b) => {
      // the wide shelf of stone that shades the walls, windows in their shade, and the edge of the roof
      for (const r of body) {
        for (let i = 0; i < r.length; i += 2) {
          const [x, z, x1, z1] = [r[i], r[i + 1], r[(i + 2) % r.length], r[(i + 3) % r.length]];
          const w = Math.hypot(x1 - x, z1 - z);
          if (w < 1) continue;
          const at = frame(x, 0, z, Math.atan2(z1 - z, x1 - x));
          b.small(0, tone(RED, 1.04));
          box(b, at, -0.3, w + 0.3, 16.2, 16.6, -2, 2);
          b.small(0, tone(CREAM, 1.06));
          box(b, at, -0.4, w + 0.4, 5.4, 5.9, -0.4, 0.4);
          box(b, at, 0, w, 19.6, 21, -0.35, 0.35);
          const n = Math.floor(w / 5.2);
          for (let k = 0; k < n; k++) {
            const c = ((k + 0.5) / n) * w;
            b.small(0, tone(CREAM, 1.08));
            box(b, at, c - 1.25, c + 1.25, 7, 13, -0.14, 0.14);
            b.small(2, [52, 54, 60]);
            box(b, at, c - 0.85, c + 0.85, 7.4, 12.5, -0.2, 0.2);
            box(b, at, c - 0.8, c + 0.8, 1.2, 3.9, -0.12, 0.12);
          }
        }
      }
      // twelve columns before the main door, on steps, in front of the dome
      let east = -Infinity;
      let way: [number, number, number, number] = [0, 0, 0, 1];
      for (let i = 0; i < ring.length; i += 2) {
        const [x, z, x1, z1] = [ring[i], ring[i + 1], ring[(i + 2) % ring.length], ring[(i + 3) % ring.length]];
        if ((z - great[1]) * (z1 - great[1]) > 0 || z === z1) continue;
        const at_ = x + ((great[1] - z) / (z1 - z)) * (x1 - x);
        if (at_ > east) [east, way] = [at_, z1 > z ? [x, z, x1, z1] : [x1, z1, x, z]];
      }
      const at = frame(east, 0, great[1], Math.atan2(way[3] - way[1], way[2] - way[0]));
      const out = -1; // away from the wall, to the east
      const sit = (d: number): number => d * out;
      const slab = (x0: number, x1: number, u0: number, u1: number, d0: number, d1: number): void => box(b, at, x0, x1, u0, u1, Math.min(sit(d0), sit(d1)), Math.max(sit(d0), sit(d1)));
      for (let s = 0; s < 6; s++) { b.small(0, tone(CREAM, 0.9 + 0.02 * s)); slab(-24, 24, -3, 0.9 * (s + 1), -1, 16 - 1.5 * s); }
      for (let k = 0; k < 12; k++) {
        const p = at((k - 5.5) * 3.6, 0, sit(6));
        b.small(0, tone(CREAM, 1.06));
        round(b, p.x, 5.4, p.z, [[1.15, 0], [1.15, 0.4], [0.86, 0.7], [0.74, 8.8], [1, 9.2], [1.1, 9.8]], 14);
      }
      b.small(0, CREAM);
      slab(-22, 22, 15.2, 18.6, -0.5, 7.4);
      b.small(0, tone(RED, 1.04));
      slab(-23.4, 23.4, 16.2, 16.7, -0.5, 9);
      for (const [x, z] of domes) {
        b.small(0, CREAM);
        const g = frame(x, 0, z, 0);
        box(b, g, -3, 3, 19.8, 21.2, -3, 3);
        chhatri(b, new Vector3(x, 21.2, z), 2, CREAM);
      }
      // the drum with its railing like that of Sanchi, and the dome of dark copper
      const [x, z, r] = great;
      if (!r) return;
      b.small(0, CREAM);
      round(b, x, 35, z, [[r * 1.3, 0], [r * 1.3, 0.5], [r * 1.12, 0.6], [r * 1.12, 7.6], [r * 1.2, 7.8], [r * 1.2, 8.4], [r * 0.9, 8.5]], 32);
      b.small(0, [64, 56, 50]);
      for (let i = 0; i < 24; i++) { const t = (i / 24) * 2 * Math.PI; const g = frame(x + Math.cos(t) * r * 1.12, 0, z + Math.sin(t) * r * 1.12, t + Math.PI / 2); box(b, g, -0.55, 0.55, 36.6, 41, -0.08, 0.08); }
      b.small(1, [92, 94, 88]);
      round(b, x, 43.4, z, [[r * 1.02, 0], [r * 1.05, r * 0.25], [r * 1, r * 0.52], [r * 0.84, r * 0.82], [r * 0.56, r * 1.06], [r * 0.24, r * 1.18], [r * 0.12, r * 1.2]], 36);
      b.small(0, CREAM);
      round(b, x, 43.4 + r * 1.18, z, [[r * 0.16, 0], [r * 0.16, 1], [0.1, 1.2], [0.08, 6]], 10);
    },
  };
}

/** 34 m high, 70 m across: three rings of nine petals of white marble. */
function lotusTemple(a: Around): Piece {
  const WHITE: RGB = [208, 206, 198];
  const petal = (b: Bricks, turn: number, foot: number, wide: number, tall: number, out: (v: number) => number, up = 0): void => {
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    const rows = Array.from({ length: 9 }, (_, i) => Array.from({ length: 9 }, (_, j) => {
      const [u, v] = [i / 4 - 1, j / 8];
      const half = wide * Math.sqrt(1 - v ** 2.2) * (0.86 + 0.5 * v * (1 - v));
      // hollow like a hand, with a fold down its middle
      const r = foot + out(v) - 0.34 * wide * u * u * (1 - 0.5 * v) + 0.06 * wide * (1 - Math.abs(u));
      const t = u * half;
      return new Vector3(a.x + c * r - s * t, up + v * tall, a.z + s * r + c * t);
    }));
    b.small(0, WHITE);
    b.skin(rows);
    b.small(0, tone(WHITE, 0.86));
    b.skin([...rows].reverse());
  };
  const disc = (b: Bricks, r: number, h: number, c: RGB): void => { b.small(0, c); round(b, a.x, 0, a.z, [[r + 0.6, -3], [r, h], [0.03, h + 0.02]], 36); };
  return {
    solids: [], boxes: [[a.x, a.z, 24, 24, 0, 0, 22, -1], [a.x, a.z, 11, 11, 0, 0, 34, -1]],
    more: (b) => {
      disc(b, 37, 1.2, [178, 110, 86]);
      disc(b, 31, 2.2, WHITE);
      b.small(2, [60, 70, 82]);
      round(b, a.x, 2, a.z, [[22, 0], [20, 9], [15, 16]], 27);
      for (let i = 0; i < 9; i++) {
        const t = (i / 9) * 2 * Math.PI;
        const half = Math.PI / 9;
        petal(b, t, 27, 7.6, 12.5, (v) => 7.5 * v * v, 1.5);
        petal(b, t + half, 23, 8.4, 20, (v) => 3 * v - 9 * v * v, 1.5);
        petal(b, t, 15, 6.6, 32, (v) => 5 * v - 17 * v * v, 2);
      }
    },
  };
}

const ALL: readonly Famous[] = [
  { lat: 28.61293, lon: 77.22949, reach: 14, least: 20, build: indiaGate },
  { lat: 28.61425, lon: 77.20179, reach: 25, least: 6, build: jaipurColumn },
  { lat: 28.55349, lon: 77.25880, reach: 30, least: 30, build: lotusTemple },
  { lat: 28.61437, lon: 77.19953, reach: 40, least: 150, build: rashtrapati },
];
/** Those whose middle lies in this tile or close to it: in metres from its middle. */
export function famousIn(t: { z: number; x: number; y: number }, size: number): (Famous & { x: number; z: number })[] {
  const n = 2 ** t.z;
  return ALL.map((f) => {
    const [x, y] = [(f.lon / 360 + 0.5) * n, (0.5 - Math.log(Math.tan(Math.PI / 4 + (f.lat * Math.PI) / 360)) / (2 * Math.PI)) * n];
    return { ...f, x: (x - t.x - 0.5) * size, z: (y - t.y - 0.5) * size };
  }).filter((f) => Math.abs(f.x) < size * 0.6 && Math.abs(f.z) < size * 0.6);
}
