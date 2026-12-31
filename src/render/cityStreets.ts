import { Vector3 } from 'three';
import type { PlaceData, StreetLines } from '../data/places';
import type { Bricks } from './cityMesh';

/** Side of the squares in which streets are looked up, m. */
const BIN = 44;
/** A street in pieces of about this length, m. */
const STEP = 8;

export interface Piece {
  x: number;
  z: number;
  /** way it runs, and how long it is */
  tx: number;
  tz: number;
  long: number;
  width: number;
  line: number;
  /** its number along the line */
  i: number;
}
interface Knot {
  x: number;
  z: number;
  arms: { tx: number; tz: number; width: number; line: number }[];
}
export interface Crossing {
  x: number;
  z: number;
  tx: number;
  tz: number;
  width: number;
}

const key = (x: number, z: number, side: number): number => Math.floor(x / side) * 8192 + Math.floor(z / side);

/** The streets of a place cut into short pieces, so that kerbs, crossings, lamps and cars find their places along them. */
export class Streets {
  private readonly bins = new Map<number, Piece[]>();
  private readonly cells = new Map<number, Piece[]>();
  private readonly crossings = new Map<number, Crossing[]>();
  readonly roads: { width: number; line: Float32Array }[] = [];

  constructor(data: PlaceData, private readonly cell: number, dry: (x: number, z: number) => boolean) {
    const knots = new Map<string, Knot>();
    const put = <T>(m: Map<number, T[]>, k: number, v: T): void => void (m.get(k)?.push(v) ?? m.set(k, [v]));
    const add = (l: StreetLines): void => {
      for (const r of l.lines) {
        const line = this.roads.push({ width: l.width, line: r }) - 1;
        let count = 0;
        for (let i = 0; i + 3 < r.length; i += 2) {
          const [x0, z0, x1, z1] = [r[i], r[i + 1], r[i + 2], r[i + 3]];
          const long = Math.hypot(x1 - x0, z1 - z0);
          if (long < 0.05) continue;
          const [tx, tz] = [(x1 - x0) / long, (z1 - z0) / long];
          const n = Math.max(1, Math.round(long / STEP));
          for (let k = 0; k < n; k++) {
            const p: Piece = { x: x0 + tx * long * ((k + 0.5) / n), z: z0 + tz * long * ((k + 0.5) / n), tx, tz, long: long / n, width: l.width, line, i: count++ };
            put(this.bins, key(p.x, p.z, BIN), p);
            if (dry(p.x, p.z)) put(this.cells, key(p.x, p.z, cell), p);
          }
          for (const [x, z, s] of [[x0, z0, 1], [x1, z1, -1]]) {
            const name = `${Math.round(x)},${Math.round(z)}`;
            let knot = knots.get(name);
            if (!knot) knots.set(name, (knot = { x, z, arms: [] }));
            if (long > 9) knot.arms.push({ tx: tx * s, tz: tz * s, width: l.width, line });
          }
        }
      }
    };
    for (const l of data.lines) if (l.kind === 0 && !l.bridge && l.width >= 4) add(l);
    for (const k of knots.values()) {
      if (k.arms.length < 3) continue;
      for (const a of k.arms) {
        if (a.width < 6.5) continue;
        // clear of the widest street that crosses here
        const side = Math.max(0, ...k.arms.filter((o) => Math.abs(o.tx * a.tz - o.tz * a.tx) > 0.35).map((o) => o.width));
        if (!side) continue;
        const at = side / 2 + 2.6;
        const c: Crossing = { x: k.x + a.tx * at, z: k.z + a.tz * at, tx: a.tx, tz: a.tz, width: a.width };
        if (dry(c.x, c.z)) put(this.crossings, key(c.x, c.z, cell), c);
      }
    }
  }

  pieces(cx: number, cz: number): Piece[] {
    return this.cells.get(cx * 8192 + cz) ?? [];
  }
  corners(cx: number, cz: number): Crossing[] {
    return this.crossings.get(cx * 8192 + cz) ?? [];
  }

  /** Does another street than `line` run within `room` metres of its own edge here? */
  onRoad(x: number, z: number, line = -1, room = 0): boolean {
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const p of this.bins.get(key(x + i * BIN, z + j * BIN, BIN)) ?? []) {
          if (p.line === line) continue;
          const [dx, dz] = [x - p.x, z - p.z];
          const [a, d] = [Math.abs(dx * p.tx + dz * p.tz), Math.abs(dx * p.tz - dz * p.tx)];
          if (d < p.width / 2 + room && a < p.long / 2 + room) return true;
        }
    return false;
  }
}

const WHITE = [206, 205, 198];
const KERB = [150, 146, 138];

/** Paint and kerbs of one piece of street. */
export function paint(b: Bricks, s: Streets, p: Piece, ground: (x: number, z: number) => number): void {
  const at = (along: number, side: number, up: number): Vector3 => {
    const [x, z] = [p.x + p.tx * along - p.tz * side, p.z + p.tz * along + p.tx * side];
    return new Vector3(x, ground(x, z) + up, z);
  };
  const strip = (a0: number, a1: number, s0: number, s1: number, up: number): void => {
    const q = [at(a0, s1, up), at(a1, s1, up), at(a1, s0, up), at(a0, s0, up)];
    b.fan(q, [[0, 1], [a1 - a0, 1], [a1 - a0, 0], [0, 0]]);
  };
  const half = p.long / 2;
  const w = p.width / 2;
  b.small(0, KERB);
  for (const side of [-1, 1]) {
    const [kx, kz] = [p.x - p.tz * side * w, p.z + p.tx * side * w];
    if (s.onRoad(kx, kz, p.line, 1.5)) continue;
    const [i, o] = side > 0 ? [w, w + 0.3] : [-w - 0.3, -w];
    strip(-half, half, i, o, 0.13);
    // the side towards the road
    const e = side * w;
    const q = side > 0 ? [at(-half, e, -0.1), at(half, e, -0.1), at(half, e, 0.13), at(-half, e, 0.13)] : [at(half, e, -0.1), at(-half, e, -0.1), at(-half, e, 0.13), at(half, e, 0.13)];
    b.fan(q, [[0, 0], [p.long, 0], [p.long, 0.2], [0, 0.2]]);
    const k = e + side * 0.3;
    const f = side < 0 ? [at(-half, k, -0.1), at(half, k, -0.1), at(half, k, 0.13), at(-half, k, 0.13)] : [at(half, k, -0.1), at(-half, k, -0.1), at(-half, k, 0.13), at(half, k, 0.13)];
    b.fan(f, [[0, 0], [p.long, 0], [p.long, 0.2], [0, 0.2]]);
  }
  if (p.width < 6.5 || s.onRoad(p.x, p.z, p.line, 2)) return;
  b.small(0, WHITE);
  const dash = Math.min(1.6, half);
  strip(-dash, dash, -0.07, 0.07, 0.025);
  if (p.width >= 13) for (const x of [-w / 2, w / 2]) strip(-dash, dash, x - 0.06, x + 0.06, 0.025);
  if (p.i % 7 === 3) {
    // a lid over the drains
    b.small(1, [58, 56, 54]);
    const c = at(1, w * 0.45, 0.02);
    b.fan(Array.from({ length: 12 }, (_, i) => new Vector3(c.x + 0.36 * Math.cos(-i * 0.5236), c.y, c.z + 0.36 * Math.sin(-i * 0.5236))), Array.from({ length: 12 }, (_, i) => [Math.cos(i), Math.sin(i)]));
  }
}

/** Stripes to walk across on, and the line where cars stop. */
export function crossing(b: Bricks, c: Crossing, ground: (x: number, z: number) => number, left: boolean): void {
  const at = (along: number, side: number): Vector3 => {
    const [x, z] = [c.x + c.tx * along - c.tz * side, c.z + c.tz * along + c.tx * side];
    return new Vector3(x, ground(x, z) + 0.022, z);
  };
  const strip = (a0: number, a1: number, s0: number, s1: number): void => b.fan([at(a0, s1), at(a1, s1), at(a1, s0), at(a0, s0)], [[0, 1], [a1 - a0, 1], [a1 - a0, 0], [0, 0]]);
  b.small(0, WHITE);
  const w = c.width / 2 - 0.35;
  const n = Math.floor((2 * w + 0.5) / 1);
  for (let i = 0; i < n; i++) {
    const s = (i - (n - 1) / 2) * 1;
    strip(-1.4, 1.4, s - 0.25, s + 0.25);
  }
  const [a, e] = left ? [-w, -0.15] : [0.15, w];
  strip(2.3, 2.65, -e, -a);
}
