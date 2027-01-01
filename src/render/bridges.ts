import { Vector3 } from 'three';
import type { Solid } from '../data/places';
import type { Bricks } from './cityMesh';
import { beam, box, frame, loft, round } from './monuments';

/** Famous bridges and other landmarks that stand outside the mapped middle of a city, or that its map leaves out. Places and sizes are the real ones,
 *  the shapes simplified. Metres; x east, z south; heights from the water. */

type RGB = readonly number[];
type Spot = readonly [number, number];
type Ground = (x: number, z: number) => number;

const lerp = (a: Vector3, b: Vector3, t: number): Vector3 => a.clone().lerp(b, t);

/** A deck from p to q with a lattice under it, a road on top and rails. */
function deck(b: Bricks, p: Vector3, q: Vector3, wide: number, deep: number, colour: RGB, lattice = true): void {
  const way = q.clone().sub(p).setY(0).normalize();
  const side = new Vector3(-way.z, 0, way.x).multiplyScalar(wide / 2);
  const long = p.distanceTo(q);
  const at = (o: Vector3, s: number, u: number): Vector3 => o.clone().addScaledVector(side, s).add(new Vector3(0, u, 0));
  const quad = (a: Vector3, c: Vector3, d: Vector3, e: Vector3, w: number, h: number): void => b.fan([a, c, d, e], [[0, 0], [w, 0], [w, h], [0, h]]);
  b.small(0, [74, 74, 76]);
  quad(at(p, 1, 0), at(q, 1, 0), at(q, -1, 0), at(p, -1, 0), long, wide);
  b.small(0, [214, 206, 176]);
  for (const s of [-0.42, 0, 0.42]) quad(at(p, s + 0.012, 0.06), at(q, s + 0.012, 0.06), at(q, s - 0.012, 0.06), at(p, s - 0.012, 0.06), long, 1);
  b.small(0, colour);
  quad(at(q, 1, -0.9), at(p, 1, -0.9), at(p, -1, -0.9), at(q, -1, -0.9), long, wide);
  for (const s of [1, -1]) {
    b.small(0, colour);
    const [e, f] = s > 0 ? [q, p] : [p, q];
    quad(at(e, s, -0.9), at(f, s, -0.9), at(f, s, 0.1), at(e, s, 0.1), long, 1);
    b.small(4, colour, 0);
    b.sheet([at(p, s, 0.05), at(q, s, 0.05), at(q, s, 1.25), at(p, s, 1.25)], [[0, 0], [long, 0], [long, 1], [0, 1]]);
    if (!lattice) continue;
    b.small(1, colour);
    beam(b, at(p, s, -deep), at(q, s, -deep), 0.8);
    // one zigzag and its uprights
    const n = Math.max(1, Math.round(long / (deep * 1.3)));
    for (let i = 0; i < n; i++) {
      const [a, c] = [lerp(p, q, i / n), lerp(p, q, (i + 1) / n)];
      beam(b, at(a, s, i % 2 ? -0.6 : -deep), at(c, s, i % 2 ? -deep : -0.6), 0.55);
      beam(b, at(a, s, -deep), at(a, s, -0.6), 0.4);
    }
  }
}

/** What you stand on and bump into along a deck from p to q: short pieces, so that they climb in steps no one notices. */
export function slabs(p: Vector3, q: Vector3, wide: number, deep: number): Solid[] {
  const way = q.clone().sub(p).setY(0).normalize();
  const side = new Vector3(-way.z, 0, way.x).multiplyScalar(wide / 2);
  const n = Math.max(1, Math.ceil(Math.abs(q.y - p.y) / 0.4));
  return Array.from({ length: n }, (_, i) => {
    const [a, c] = [lerp(p, q, i / n), lerp(p, q, (i + 1) / n)];
    const y = (a.y + c.y) / 2;
    const ring = new Float32Array([a.clone().add(side), c.clone().add(side), c.clone().sub(side), a.clone().sub(side)].flatMap((v) => [v.x, v.z]));
    return { rings: [ring], low: Math.max(0.2, y - deep), top: y, kind: 1, roof: 0, roofHeight: 0, wall: 0, cover: 0 };
  });
}

/** The road from the end of a bridge down to the land, on posts: from `from` m along, toward `way` (1 or -1), starting `high` up. */
function ramp(b: Bricks, at: ReturnType<typeof frame>, way: 1 | -1, from: number, high: number, wide: number, colour: RGB, ground: Ground, turn: number): Solid[] {
  const out: Solid[] = [];
  const LONG = 32;
  const land = (k: number): number => { const p = at(way * (from + k * LONG), 0, 0); return ground(p.x, p.z); };
  // as gently as it can, but it does come down: 6 in 100 at most
  let n = 1;
  while (n < 30 && high - n * 1.9 > land(n)) n++;
  const fall = Math.min(1.9, Math.max(0, high - land(n)) / n);
  for (let k = 0; k < n; k++) {
    const y = (j: number): number => high - j * fall + (j === n ? 0.1 : 0);
    const [p, q] = [at(way * (from + k * LONG), 0, 0).setY(y(k)), at(way * (from + (k + 1) * LONG), 0, 0).setY(y(k + 1))];
    const [a, c] = way > 0 ? [p, q] : [q, p];
    deck(b, a, c, wide, 3, colour, false);
    out.push(...slabs(a, c, wide, 3));
    if (q.y - land(k + 1) < 3) continue;
    b.small(0, [176, 170, 158]);
    const u = frame(q.x, 0, q.z, turn);
    for (const s of [-1, 1]) box(b, u, -1.1, 1.1, land(k + 1) - 4, q.y - 1, s * wide * 0.33 - 1.1, s * wide * 0.33 + 1.1);
  }
  return out;
}

interface Hung {
  /** the land at both ends, and the towers between them */
  from: Spot;
  towers: readonly Spot[];
  to: Spot;
  /** height of the road, of the towers, and of the cable at its lowest */
  road: number;
  high: number;
  low: number;
  wide: number;
  deep: number;
  colour: RGB;
  cable?: RGB;
  tower: (b: Bricks, at: (along: number, up: number, side: number) => Vector3) => void;
}

/** A suspension bridge. */
function hung(b: Bricks, g: Hung, ground: Ground): Solid[] {
  const spots = [g.from, ...g.towers, g.to].map(([x, z]) => new Vector3(x, 0, z));
  const out: Solid[] = [];
  const way = spots[spots.length - 1].clone().sub(spots[0]).normalize();
  const turn = Math.atan2(way.z, way.x);
  const side = new Vector3(-way.z, 0, way.x).multiplyScalar(g.wide / 2);
  const last = spots.length - 1;
  const ends = [ground(...g.from), ground(...g.to)];
  for (let i = 0; i < last; i++) {
    const [p, q] = [spots[i], spots[i + 1]];
    const main = i > 0 && i < last - 1;
    const long = p.distanceTo(q);
    const n = Math.max(3, Math.round(long / (main ? 40 : 32)));
    // the road rises a little toward the middle of the main span
    const road = (t: number): number => (main ? g.road + 4 * 4 * t * (1 - t) : g.road - (i === 0 ? 1 - t : t) * Math.min(8, g.road * 0.14));
    for (let k = 0; k < n; k++) {
      const [u, v] = [lerp(p, q, k / n).setY(road(k / n)), lerp(p, q, (k + 1) / n).setY(road((k + 1) / n))];
      deck(b, u, v, g.wide, g.deep, g.colour);
      out.push(...slabs(u, v, g.wide, g.deep));
    }
    // cables: from the land to the top of a tower, and down and up again
    const height = (t: number): number => {
      if (main) return g.low + (g.high - g.low) * (2 * t - 1) ** 2;
      const u = i === 0 ? t : 1 - t;
      const foot = g.road - 6;
      return foot + (g.high - foot) * u - (g.high - foot) * 0.32 * u * (1 - u) * 2;
    };
    for (const s of [-1, 1]) {
      const at = (t: number, y: number): Vector3 => lerp(p, q, t).addScaledVector(side, s).setY(y);
      b.small(1, g.cable ?? g.colour);
      const m = main ? 36 : 12;
      for (let k = 0; k < m; k++) beam(b, at(k / m, height(k / m)), at((k + 1) / m, height((k + 1) / m)), 0.95);
      const h = Math.round(long / 15);
      for (let k = 1; k < h; k++) if (height(k / h) > road(k / h) + 2) {
        const v = at(k / h, 0);
        beam(b, v.clone().setY(road(k / h)), v.clone().setY(height(k / h)), 0.2);
      }
      // lamps along the road
      for (let k = 1; k < long / 46; k++) {
        const v = at((k * 46) / long, road((k * 46) / long));
        b.small(1, g.colour);
        beam(b, v, v.clone().add(new Vector3(0, 8, 0)), 0.25);
        b.small(3, [255, 214, 150], 128);
        beam(b, v.clone().add(new Vector3(0, 8, 0)), v.clone().add(new Vector3(0, 8.5, 0)), 0.9);
      }
    }
  }
  for (const t of g.towers) {
    const at = frame(t[0], 0, t[1], turn);
    g.tower(b, at);
    for (const s of [-1, 1]) {
      const c = at(0, 0, (s * g.wide) / 2);
      out.push(post(c.x, c.z, 4, g.high));
    }
  }
  // where it comes ashore: a block of concrete for the cables, and the road on posts until the land is as high as it is
  for (const [i, way_] of [[0, -1], [last, 1]] as const) {
    const at = frame(spots[i].x, 0, spots[i].z, turn);
    b.small(0, [168, 160, 146]);
    const shore = g.road - Math.min(8, g.road * 0.14);
    box(b, at, -12, 12, Math.min(-3, ends[i ? 1 : 0] - 4), shore - 1.1, -g.wide / 2 - 3, g.wide / 2 + 3);
    out.push({ ...slabs(at(-12, shore - 1.1, 0), at(12, shore - 1.1, 0), g.wide + 6, 1)[0], low: 0 });
    out.push(...ramp(b, at, way_, 0, shore, g.wide * 0.9, g.colour, ground, turn));
  }
  return out;
}
const post = (x: number, z: number, half: number, top: number, low = 0): Solid => ({ rings: [new Float32Array([x - half, z - half, x + half, z - half, x + half, z + half, x - half, z + half])], top, low, kind: 1, roof: 0, roofHeight: 0, wall: 0, cover: 0 });

/** Legs in steps that get slimmer, tied together by deep panels with upright grooves. */
const goldenTower: Hung['tower'] = (b, at) => {
  const colour: RGB = [176, 56, 38];
  const steps = [[-4, 67, 6.2, 4.3], [67, 104, 5.6, 3.9], [104, 141, 5, 3.5], [141, 178, 4.5, 3.1], [178, 213, 4, 2.8], [213, 227, 3.5, 2.5]] as const;
  for (const s of [-1, 1]) {
    b.small(1, colour);
    for (const [u0, u1, a, d] of steps) {
      box(b, at, -a, a, u0, u1, s * 13.7 - d, s * 13.7 + d);
      box(b, at, -a * 0.55, a * 0.55, u0, u1 - 2, s * 13.7 - d - 0.6, s * 13.7 + d + 0.6);
    }
    b.small(3, [255, 60, 40], 250);
    round(b, at(0, 227, s * 13.7).x, 227, at(0, 227, s * 13.7).z, [[0.7, 0], [0.9, 1], [0.1, 2]], 6);
  }
  b.small(1, colour);
  for (const [u0, u1] of [[94, 104], [132, 141], [169, 178], [203, 213], [60, 66]]) {
    box(b, at, -2.6, 2.6, u0, u1, -11, 11);
    for (let k = -4; k <= 4; k++) for (const a of [-1, 1]) box(b, at, a * 2.9 - 0.3, a * 2.9 + 0.3, u0 - 1.5, u1, k * 2.3 - 0.45, k * 2.3 + 0.45);
  }
  for (const a of [-4, 4]) for (const [u0, u1] of [[8, 34], [34, 60]]) {
    beam(b, at(a, u0, -10), at(a, u1, 10), 1.6);
    beam(b, at(a, u0, 10), at(a, u1, -10), 1.6);
  }
  b.small(0, [156, 150, 138]);
  round(b, at(0, 0, 0).x, 0, at(0, 0, 0).z, [[27, -6], [27, 5], [25, 6], [0.01, 6]], 20);
};
/** Two plain legs with crosses between them. */
const crossTower = (high: number, half: number, colour: RGB): Hung['tower'] => (b, at) => {
  b.small(1, colour);
  for (const s of [-1, 1]) box(b, at, -3.2, 3.2, -4, high, s * half - 2, s * half + 2);
  const n = Math.max(3, Math.round(high / (half * 2.1)));
  for (let i = 0; i < n; i++) {
    const [u0, u1] = [(i / n) * high + 2, ((i + 1) / n) * high - 1];
    for (const s of [-1, 1]) beam(b, at(0, u0, -s * (half - 1)), at(0, u1, s * (half - 1)), 1.3, 2);
    box(b, at, -1.6, 1.6, u1 - 1, u1 + 1.2, -half, half);
  }
  b.small(0, [160, 156, 148]);
  box(b, at, -9, 9, -5, 5, -half - 7, half + 7);
};
/** Granite, with two tall pointed gates for the road. */
const brooklynTower: Hung['tower'] = (b, at) => {
  const stone: RGB = [158, 138, 112];
  const wall = (k = 1): void => void ([b.kind, b.mat, b.colour] = [1, 0, stone.map((v) => v * k)]);
  wall(0.9);
  box(b, at, -9, 9, -5, 36, -21.5, 21.5);
  wall();
  for (const [d, w] of [[-17.4, 2.6], [0, 2.4], [17.4, 2.6]] as const) {
    box(b, at, -7, 7, 36, 74, d - w, d + w);
    box(b, at, -8.3, 8.3, 36, 70, d - w * 0.55, d + w * 0.55);
  }
  // the points of the gates
  for (const s of [-1, 1]) for (let i = 0; i < 12; i++) {
    const [d0, d1] = [2.4 + (i / 12) * 12.4, 2.4 + ((i + 1) / 12) * 12.4];
    const k = Math.abs((i + 0.5) / 6 - 1);
    const under = 58 + 13 * Math.sqrt(Math.max(0, 1 - k ** 1.6));
    box(b, at, -7, 7, under, 74.1, Math.min(s * d0, s * d1), Math.max(s * d0, s * d1));
  }
  wall(1.06);
  box(b, at, -7.8, 7.8, 74, 80, -20.5, 20.5);
  box(b, at, -8.8, 8.8, 80, 83, -21.5, 21.5);
  // fans of stays
  b.small(1, [150, 146, 138]);
  for (const s of [-1, 1]) for (const a of [-1, 1]) for (let i = 1; i < 9; i++) beam(b, at(0, 80, s * 13), at(a * i * 14, 41.5, s * 13), 0.18);
};

/** Sydney: one arch of steel, with the road hanging from it, between pairs of granite towers. */
function harbourBridge(b: Bricks, ground: Ground): Solid[] {
  const [x, z, turn] = [-402, -478, Math.atan2(-534, 268)];
  const at = frame(x, 0, z, turn);
  const steel: RGB = [104, 108, 110];
  const HALF = 251.5;
  const N = 28;
  const low = (t: number): number => 8 + 108 * (1 - t * t); // t -1..1
  const top = (t: number): number => low(t) + 18 + 39 * Math.abs(t) ** 2.2;
  b.small(1, steel);
  for (const d of [-15, 15]) {
    for (let i = 0; i < N; i++) {
      const [t0, t1] = [(i / N) * 2 - 1, ((i + 1) / N) * 2 - 1];
      const [a0, a1] = [t0 * HALF, t1 * HALF];
      beam(b, at(a0, low(t0), d), at(a1, low(t1), d), 2.2, 2.8);
      beam(b, at(a0, top(t0), d), at(a1, top(t1), d), 1.8, 2.2);
      beam(b, at(a0, low(t0), d), at(a0, top(t0), d), 1.1);
      if (t0 < 0) beam(b, at(a0, top(t0), d), at(a1, low(t1), d), 1.2);
      else beam(b, at(a0, low(t0), d), at(a1, top(t1), d), 1.2);
      if (low(t0) > 60) beam(b, at(a0, 58, d), at(a0, low(t0), d), 0.5);
      else if (low(t0) < 50) beam(b, at(a0, low(t0), d), at(a0, 53, d), 0.9);
      if (d < 0) {
        beam(b, at(a0, top(t0), -15), at(a1, top(t1), 15), 0.7);
        beam(b, at(a0, top(t0), 15), at(a1, top(t1), -15), 0.7);
        beam(b, at(a0, low(t0), -15), at(a0, low(t0), 15), 1);
      }
    }
    beam(b, at(HALF, low(1), d), at(HALF, top(1), d), 1.2);
  }
  const out: Solid[] = [];
  for (let i = 0; i < 16; i++) deck(b, at(-HALF - 180 + i * 54, 58.5, 0), at(-HALF - 180 + (i + 1) * 54, 58.5, 0), 44, 5, steel, i < 4 || i > 11);
  const r = [[-HALF - 180, -22], [HALF + 180, -22], [HALF + 180, 22], [-HALF - 180, 22]].flatMap(([a, d]) => { const v = at(a, 0, d); return [v.x, v.z]; });
  out.push({ rings: [new Float32Array(r)], low: 53, top: 59, kind: 1, roof: 0, roofHeight: 0, wall: 0, cover: 0 });
  for (const e of [-1, 1] as const) {
    out.push(...ramp(b, at, e, HALF + 180, 58.5, 30, steel, ground, turn));
    for (const d of [-26, 26]) {
      const p = at(e * (HALF + 14), 0, d);
      [b.kind, b.mat, b.colour] = [1, 0, [186, 172, 150]];
      const u = frame(p.x, 0, p.z, turn);
      const ring = (h: number, half: number): Vector3[] => [u(-half * 1.4, h, -half), u(half * 1.4, h, -half), u(half * 1.4, h, half), u(-half * 1.4, h, half)];
      loft(b, ring(-4, 7.6), ring(58, 6.8));
      loft(b, ring(58, 6.2), ring(84, 5.6));
      box(b, u, -8.8, 8.8, 84, 86, -6.4, 6.4);
      box(b, u, -7, 7, 86, 89, -5, 5);
      out.push(post(p.x, p.z, 7, 89));
    }
    [b.kind, b.mat, b.colour] = [1, 0, [176, 162, 140]];
    for (const k of [70, 124, 178]) box(b, at, e * (HALF + k) - 2, e * (HALF + k) + 2, -4, 53, -14, 14);
    box(b, at, e * (HALF + 14) - 12, e * (HALF + 14) + 12, -4, 53, -18, 18);
  }
  return out;
}

/** London: two Gothic towers, the walks high between them, and the road that opens. */
function towerBridge(b: Bricks): Solid[] {
  const [x, z, turn] = [3409, -534, (64 * Math.PI) / 180];
  const at = frame(x, 0, z, turn);
  const out: Solid[] = [];
  const stone: RGB = [190, 178, 152];
  const blue: RGB = [84, 142, 172];
  const spired = (a: number, d: number, half: number, foot: number, high: number, roof: number): void => {
    const u = frame(at(a, 0, d).x, 0, at(a, 0, d).z, turn);
    [b.kind, b.mat, b.colour] = [1, 1, stone];
    const r = (h: number, k: number, k2 = k): Vector3[] => [u(-k, h, -k2), u(k, h, -k2), u(k, h, k2), u(-k, h, k2)];
    loft(b, r(foot, half), r(high, half), (w, h) => [Math.max(1, Math.round(w / 4.6)) * 4.6, 0, Math.max(1, Math.round(h / 9)) * 9]);
    b.small(0, [206, 194, 168]);
    for (const h of [foot + (high - foot) * 0.36, foot + (high - foot) * 0.68, high]) box(b, u, -half - 0.5, half + 0.5, h - 0.5, h + 0.6, -half - 0.5, half + 0.5);
    b.small(0, [92, 100, 110]);
    loft(b, r(high + 0.6, half * 0.86), r(high + roof, 0.4, 1.6));
    for (const i of [-1, 1]) for (const j of [-1, 1]) {
      const c = u(i * half, 0, j * half);
      b.small(0, [200, 188, 160]);
      round(b, c.x, 0, c.z, [[half * 0.2, foot], [half * 0.2, high + 4]], 8);
      b.small(0, [92, 100, 110]);
      round(b, c.x, high + 4, c.z, [[half * 0.24, 0], [0.05, half * 0.95]], 8);
    }
    const c = u(0, 0, 0);
    b.small(1, [220, 184, 84]);
    round(b, c.x, high + roof, c.z, [[0.35, -0.5], [0.15, 4], [0.02, 5]], 5);
    out.push(post(c.x, c.z, half, high + roof * 0.5));
  };
  for (const e of [-1, 1]) {
    b.small(0, [150, 142, 126]);
    const c = at(e * 41, 0, 0);
    // the piers, pointed against the stream
    const ring = (h: number): Vector3[] => [[-10.5, -20], [0, -31], [10.5, -20], [10.5, 20], [0, 31], [-10.5, 20]].map(([a, d]) => at(e * 41 + a, h, d));
    loft(b, ring(-5), ring(8.5));
    b.fan([...ring(8.5)].reverse(), ring(8.5).map((p) => [p.x, p.z]));
    spired(e * 41, 0, 9.4, 8.5, 45, 15);
    spired(e * 133, 0, 6, 0, 20, 8);
    void c;
    // the road to the land, on chains
    b.small(1, blue);
    for (const d of [-8.6, 8.6]) {
      let was: Vector3 | null = null;
      for (let i = 0; i <= 12; i++) {
        const t = i / 12;
        const v = at(e * (50 + t * 78), 12 + 30 * (1 - t) ** 2.1 + 7 * t ** 3, d);
        if (was) {
          beam(b, was, v, 0.7, 1.3);
          beam(b, was.clone().setY(was.y - 2.2 - 2 * Math.sin(Math.PI * t)), v.clone().setY(v.y - 2.2 - 2 * Math.sin(Math.PI * Math.min(1, t + 0.08))), 0.5, 0.8);
          beam(b, v, v.clone().setY(9.4), 0.25);
        }
        was = v;
      }
    }
    for (const k of [0, 1, 2]) {
      const [p, q] = [at(e * (50 + k * 28), 9.3, 0), at(e * (50 + (k + 1) * 28), 9.3, 0)];
      if (e > 0) deck(b, p, q, 18, 2, blue, false);
      else deck(b, q, p, 18, 2, blue, false);
    }
  }
  // the two leaves that open, and the walks
  deck(b, at(-31, 9.3, 0), at(0, 10.2, 0), 15, 2.6, blue);
  deck(b, at(0, 10.2, 0), at(31, 9.3, 0), 15, 2.6, blue);
  for (const d of [-5.6, 5.6]) {
    b.small(1, [206, 222, 228]);
    for (const h of [41, 45.5]) box(b, at, -32, 32, h, h + 0.8, d - 1.8, d + 1.8);
    b.small(1, blue);
    for (let i = 0; i < 16; i++) for (const o of [-1.8, 1.8]) {
      const a = -32 + i * 4;
      beam(b, at(a, 41.8, d + o), at(a + 4, 45.5, d + o), 0.3);
      beam(b, at(a, 45.5, d + o), at(a + 4, 41.8, d + o), 0.3);
    }
  }
  const r = [[-145, -9], [145, -9], [145, 9], [-145, 9]].flatMap(([a, d]) => { const v = at(a, 0, d); return [v.x, v.z]; });
  out.push({ rings: [new Float32Array(r)], low: 6, top: 10, kind: 1, roof: 0, roofHeight: 0, wall: 0, cover: 0 });
  return out;
}

/** The London Eye: 120 m across, 32 glass cabins, held from one side only. */
function eye(b: Bricks, ground: Ground): Solid[] {
  const [x, z] = [346, -289];
  const turn = (-86 * Math.PI) / 180;
  const at = frame(x, 0, z, turn);
  const [R, H] = [60, 72];
  const on = (i: number, r: number, d: number): Vector3 => at(Math.cos((i / 64) * 6.28318) * r, H + Math.sin((i / 64) * 6.28318) * r, d);
  b.small(1, [226, 230, 234]);
  for (let i = 0; i < 64; i++) {
    for (const d of [-3, 3]) beam(b, on(i, R, d), on(i + 1, R, d), 0.6);
    beam(b, on(i, R - 5, 0), on(i + 1, R - 5, 0), 0.6);
    beam(b, on(i, R, -3), on(i, R, 3), 0.3);
    for (const d of [-3, 3]) beam(b, on(i, R, d), on(i + (i % 2 ? 1 : 0), R - 5, 0), 0.28);
    if (i % 2 === 0) beam(b, on(i, R - 5, 0), on(i, 2, i % 4 ? 5 : -5), 0.14);
  }
  const hub = at(0, H, 0);
  for (const s of [-1, 1]) beam(b, at(0, H, 0), at(0, H, s * 9), 3.4);
  // legs lean over from the land
  for (const a of [-22, 22]) beam(b, at(a, ground(at(a, 0, 40).x, at(a, 0, 40).z) - 2, 40), at(0, H, 9), 2.4);
  b.small(1, [190, 196, 200]);
  for (const a of [-8, 8]) beam(b, at(a, 0, 62), at(0, H, 9), 0.5);
  for (let i = 0; i < 32; i++) {
    const c = on(i * 2, R + 3.4, 0);
    b.small(2, [150, 180, 196]);
    b.skin(Array.from({ length: 9 }, (_, k) => {
      const a = (-k / 8) * Math.PI * 2;
      return [-4, -3.2, -1.4, 1.4, 3.2, 4].map((d, j) => {
        const r = [0.1, 1.3, 2, 2, 1.3, 0.1][j];
        const w = at(Math.cos(a) * r, Math.sin(a) * r, d);
        return new Vector3(c.x + w.x - x, c.y + w.y, c.z + w.z - z);
      });
    }), true);
    b.small(1, [236, 238, 240]);
    for (const d of [-1.9, 1.9]) beam(b, c.clone().add(at(0, -2.1, d)).sub(new Vector3(x, 0, z)), c.clone().add(at(0, 2.1, d)).sub(new Vector3(x, 0, z)), 0.35);
  }
  return [post(hub.x, hub.z, 4, H + R, H - R)];
}

/** Liberty on her star, 93 m to the tip of the flame. */
function liberty(b: Bricks, ground: Ground): Solid[] {
  const [x, z] = [-4959, 6590];
  const y = Math.max(1.5, ground(x, z));
  const at = frame(x, y, z, Math.PI * 0.72); // she looks to the south-east, toward ships coming in
  const copper: RGB = [118, 164, 144];
  const stone: RGB = [176, 166, 148];
  // the island: a sea wall, a walk round it, lawns and trees
  const isle = (r: number, h: number, a: number): Vector3 => at(Math.cos(a) * r * (1.12 + 0.05 * Math.sin(3 * a)), h, Math.sin(a) * r * (0.84 + 0.05 * Math.cos(2 * a)));
  const shore = (r: number, h: number): Vector3[] => Array.from({ length: 56 }, (_, i) => isle(r, h, (i / 56) * 2 * Math.PI));
  [b.kind, b.mat, b.colour] = [1, 0, [150, 142, 128]];
  loft(b, shore(171, -5 - y), shore(170, 0.9));
  const band = (r0: number, r1: number, h: number): void => {
    const [o, i] = [shore(r0, h), shore(r1, h)];
    o.forEach((p, k) => { const m = (k + 1) % o.length; b.fan([o[m], p, i[k], i[m]], [o[m], p, i[k], i[m]].map((v) => [v.x, v.z] as [number, number])); });
  };
  b.small(0, [156, 148, 136]);
  band(170, 158, 0.9);
  b.small(0, [92, 112, 58]);
  band(158, 60, 0.95);
  b.small(0, [150, 142, 130]);
  band(60, 1, 1);
  for (let i = 0; i < 90; i++) {
    const [u, v] = [(i * 0.7548) % 1, (i * 0.5698) % 1];
    const p = isle(74 + 76 * v, 1, u * 2 * Math.PI);
    if (Math.abs(Math.sin(u * 2 * Math.PI)) < 0.16) continue; // the way to the pier stays open
    const k = 3.4 + 2.2 * ((i * 0.27) % 1);
    b.small(7, [84, 66, 48]);
    round(b, p.x, p.y, p.z, [[0.3, -0.5], [0.22, k]], 5);
    b.small(6, [70 + 22 * v, 98 + 16 * u, 44]);
    round(b, p.x, p.y, p.z, [[0.3, k * 0.55], [k * 0.72, k * 0.95], [k * 0.8, k * 1.35], [k * 0.5, k * 1.8], [0.05, k * 2]], 8, undefined, 0.12);
  }
  [b.kind, b.mat, b.colour] = [1, 0, stone];
  const star = (r0: number, r1: number, u: number): Vector3[] => Array.from({ length: 22 }, (_, i) => at(Math.cos((i / 22) * 6.28318) * (i % 2 ? r1 : r0), u, Math.sin((i / 22) * 6.28318) * (i % 2 ? r1 : r0)));
  loft(b, star(46, 34, -3), star(45, 33, 9));
  b.fan(star(45, 33, 9).reverse(), star(45, 33, 9).map((p) => [p.x, p.z]));
  const sq = (h: number, k: number): Vector3[] => [at(-k, h, -k), at(k, h, -k), at(k, h, k), at(-k, h, k)];
  for (const [h0, h1, k0, k1] of [[9, 20, 14, 13], [20, 23, 14, 14], [23, 40, 10, 8.4], [40, 43, 9.6, 9.6], [43, 47, 8, 7.6]]) {
    loft(b, sq(h0, k0), sq(h1, k1));
    b.fan(sq(h1, k1).reverse(), sq(h1, k1).map((p) => [p.x, p.z]));
  }
  // robes in folds
  b.small(0, copper);
  const body = ([[47, 5.2, 0.1], [50, 5.3, 0.1], [56, 4.8, 0.09], [62, 4.5, 0.07], [67, 4.3, 0.06], [71, 4.4, 0.05], [75, 4.1, 0.04], [78, 3.1, 0.02], [79.5, 1.6, 0]] as const);
  b.skin(Array.from({ length: 41 }, (_, i) => {
    const a = (-i / 40) * Math.PI * 2;
    return body.map(([u, r, fold]) => at(Math.cos(a) * r * 0.82 * (1 + fold * Math.sin(a * 9 + u * 0.16)) + (u - 47) * 0.02, u, Math.sin(a) * r * (1 + fold * Math.cos(a * 11 + u * 0.1))));
  }), true);
  const ball = (a: number, u: number, d: number, r: number, tall: number): void => {
    const c = at(a, 0, d);
    round(b, c.x, y + u, c.z, [[0.05, -tall], [r * 0.75, -tall * 0.66], [r, 0], [r * 0.78, tall * 0.62], [0.05, tall]], 12);
  };
  b.small(0, copper.map((v) => v * 1.06));
  ball(0.5, 81.6, 0, 1.75, 2.6);
  ball(-0.4, 82.3, 0, 1.95, 2.2);
  // the crown with its seven rays
  for (let i = 0; i < 7; i++) {
    const q = ((i - 3) / 3) * 1.45;
    beam(b, at(0.3, 84, Math.sin(q) * 1.6).setY(y + 83.6 + Math.cos(q) * 0.9), at(0.1, 84, Math.sin(q) * 5).setY(y + 84.2 + Math.cos(q) * 4.4), 0.34);
  }
  // the raised arm, the torch, and the other arm with its tablet
  const arm = [at(0, 76.5, 2.6), at(0.2, 82, 4.6), at(0.3, 88.5, 4.9)];
  for (const [i, w] of [[0, 2.5], [1, 1.7]] as const) beam(b, arm[i], arm[i + 1], w);
  const t = at(0.3, 0, 4.9);
  round(b, t.x, y + 88, t.z, [[0.5, 0], [0.9, 1.4], [1.9, 1.7], [1.9, 2.5]], 10);
  b.small(3, [255, 196, 84], 250);
  round(b, t.x, y + 90.2, t.z, [[0.8, 0], [1.15, 1.1], [0.6, 2.3], [0.05, 3.4]], 8, undefined, 0.2);
  b.small(0, copper);
  beam(b, at(0, 76, -2.8), at(2.6, 69.5, -4), 2.1);
  box(b, frame(at(2.6, 0, -4).x, y, at(2.6, 0, -4).z, Math.PI * 0.72 + 0.35), -0.45, 0.45, 66.5, 73.6, -2, 2);
  return [post(x, z, 13, y + 47 - y, 0), post(x, z, 4, 84)];
}

/** One World Trade Center: eight tall triangles of glass between two squares. */
function oneWorld(b: Bricks, ground: Ground): Solid[] {
  const [x, z] = [-2336, 3970];
  const at = frame(x, ground(x, z), z, 0.5);
  const glass = (face: number): void => void ([b.kind, b.mat, b.colour, b.seed] = [6, face, [136, 162, 184], 71]);
  const sq = (h: number, k: number, turned: boolean): Vector3[] => [0, 1, 2, 3].map((i) => {
    const a = -Math.PI * 0.75 + (i * Math.PI) / 2 + (turned ? Math.PI / 4 : 0);
    return at(Math.cos(a) * k * Math.SQRT2, h, Math.sin(a) * k * Math.SQRT2);
  });
  glass(1);
  const [foot, lo, hi] = [sq(0, 30.5, false), sq(57, 30.5, false), sq(406, 21.6, true)];
  loft(b, foot, lo, () => [20, 0, 57]);
  glass(5);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    b.fan([lo[j], lo[i], hi[i]], [[30, 57], [0, 57], [15, 406]]);
    b.fan([hi[i], hi[j], lo[j]].reverse(), [[15, 57], [30, 406], [0, 406]]);
  }
  b.small(1, [196, 202, 206]);
  loft(b, hi, sq(417, 21.6, true));
  b.fan(sq(412, 21.5, true).reverse(), [[0, 0], [1, 0], [1, 1], [0, 1]]);
  const c = at(0, 0, 0);
  round(b, c.x, c.y, c.z, [[9, 413], [9, 419], [1.7, 421], [1.5, 470], [0.9, 500], [0.25, 541]], 9);
  return [post(x, z, 26, 417), post(x, z, 2, 541)];
}

/** The Shard: slanted sheets of glass that don't quite meet at the top. */
function shard(b: Bricks, ground: Ground): Solid[] {
  const [x, z] = [2640, -423];
  const at = frame(x, ground(x, z), z, 0.3);
  const ring = (h: number, k: number): Vector3[] => [[-1, -0.7], [-0.4, -1], [0.7, -1], [1, -0.2], [0.8, 0.9], [-0.3, 1], [-1, 0.6]].map(([a, d]) => at(a * k, h, d * k));
  const n = [6, 9, 7, 9, 9, 7, 11];
  for (const [u0, u1] of [[0, 90], [90, 180], [180, 245]]) {
    [b.kind, b.mat, b.colour, b.seed] = [6, 5, [164, 184, 196], 33];
    let k = 0;
    loft(b, ring(u0, 29 * (1 - u0 / 318)), ring(u1, 29 * (1 - u1 / 318)), () => [n[k++ % 7], u0, u1]);
  }
  b.small(2, [170, 190, 202]);
  const [lo, hi] = [ring(245, 29 * (1 - 245 / 318)), ring(309, 1.6)];
  for (let i = 0; i < 7; i++) {
    const j = (i + 1) % 7;
    const tip = lo[i].clone().lerp(lo[j], 0.5).lerp(hi[i], 0.86 + 0.14 * ((i * 0.37) % 1));
    b.sheet([lo[j], lo[i], tip.clone().lerp(lo[i], 0.12), tip.clone().lerp(lo[j], 0.12)], [[4, 0], [0, 0], [0, 60], [4, 60]]);
  }
  return [post(x, z, 24, 90), post(x, z, 15, 200), post(x, z, 6, 300)];
}

/** Burj Al Arab: a sail of white cloth between two steel masts, on an island of its own. */
function burjAlArab(b: Bricks): Solid[] {
  const [x, z] = [-8970, 6234];
  const at = frame(x, 0, z, Math.atan2(-0.55, -0.83));
  b.small(0, [206, 190, 160]);
  round(b, x, 0, z, [[86, -5], [84, 6], [0.01, 6.2]], 28);
  const H = 285;
  const half = (t: number): number => 34 * (1 - t ** 2.4) + 2;
  const N = 14;
  const nose = (t: number): number => 52 * (1 - t ** 2.2);
  for (let i = 0; i < N; i++) {
    const [t0, t1] = [i / N, (i + 1) / N];
    const [u0, u1] = [6 + H * t0, 6 + H * t1];
    for (const s of [-1, 1]) {
      // the two wings of rooms meet at the back mast
      [b.kind, b.mat, b.colour, b.seed] = [6, 2, [222, 226, 228], 40];
      const ps = [at(nose(t0), u0, s * half(t0)), at(-34, u0, s * 1.5), at(-34, u1, s * 1.5), at(nose(t1), u1, s * half(t1))];
      b.fan(s > 0 ? [...ps].reverse() : ps, (s > 0 ? [[12, u1], [0, u1], [0, u0], [12, u0]] : [[12, u0], [0, u0], [0, u1], [12, u1]]) as [number, number][]);
      // masts along the outer edges
      b.small(1, [236, 238, 240]);
      beam(b, at(nose(t0) + 3, u0, s * (half(t0) + 1)), at(nose(t1) + 3, u1, s * (half(t1) + 1)), 2.4);
    }
    // the cloth, bulging between them
    b.small(0, [238, 238, 234]);
    for (let k = 0; k < 8; k++) {
      const p = (t: number, u: number, j: number): Vector3 => {
        const q = (j / 8) * 2 - 1;
        return at(nose(t) + 11 * (1 - q * q) * (1 - t * 0.7), u, q * half(t));
      };
      b.sheet([p(t0, u0, k), p(t0, u0, k + 1), p(t1, u1, k + 1), p(t1, u1, k)], [[0, 0], [1, 0], [1, 1], [0, 1]]);
    }
  }
  // the seams of the cloth, one every other storey
  b.small(1, [176, 184, 190]);
  for (let u = 20; u < 6 + H * 0.93; u += 14.5) {
    const t = (u - 6) / H;
    const rib = (q: number): Vector3 => at(nose(t) + 11 * (1 - q * q) * (1 - t * 0.7) + 0.25, u, q * half(t));
    for (let j = 0; j < 8; j++) beam(b, rib(j / 4 - 1), rib((j + 1) / 4 - 1), 0.7);
  }
  b.small(1, [236, 238, 240]);
  beam(b, at(-36, 6, 0), at(-36, 300, 0), 3.4);
  beam(b, at(-36, 300, 0), at(-36, 327, 0), 1.4);
  for (let i = 0; i < 5; i++) for (const s of [-1, 1]) beam(b, at(-36, 20 + i * 52, 0), at(nose((i + 1) / 5.4) + 3, 6 + (H * (i + 1)) / 5.4, s * (half((i + 1) / 5.4) + 1.6)), 1.4);
  // the round platform for helicopters
  const c = at(18, 0, 0);
  b.small(0, [120, 150, 132]);
  round(b, c.x, 210, c.z + 30, [[0.5, -5], [12, -1], [12.5, 0], [0.01, 0.05]], 20);
  return [post(x, z, 30, 180), post(x, z, 16, 290)];
}

/** Tokyo Skytree: three legs below, a circle at the top, 634 m. */
function skytree(b: Bricks, ground: Ground): Solid[] {
  const [x, z] = [5900, -5730];
  const y = ground(x, z);
  const white: RGB = [206, 216, 224];
  const ring = (u: number, r: number, three: number): Vector3[] => Array.from({ length: 12 }, (_, i) => {
    const a = (i / 12) * 6.28318;
    return new Vector3(x + Math.cos(a) * r * (1 - three * 0.28 * (1 - Math.cos(a * 3))), y + u, z + Math.sin(a) * r * (1 - three * 0.28 * (1 - Math.cos(a * 3))));
  });
  const steps = [[0, 38, 1], [60, 31, 0.9], [130, 25, 0.7], [210, 20, 0.35], [300, 16.5, 0.05], [375, 15, 0], [495, 9, 0]] as [number, number, number][];
  for (let i = 0; i + 1 < steps.length; i++) {
    [b.kind, b.mat, b.colour] = [3, 0, white];
    loft(b, ring(...steps[i]), ring(...steps[i + 1]), (w) => [Math.max(1, Math.round(w / 6)) * 6, steps[i][0], steps[i + 1][0]], true);
  }
  b.small(1, [176, 190, 202]);
  round(b, x, y, z, [[5, 0], [5, 495]], 10);
  for (const [u, r] of [[340, 25], [440, 18]]) {
    b.small(1, white);
    round(b, x, y + u, z, [[r * 0.62, -8], [r * 0.9, 0]], 24);
    [b.kind, b.mat, b.colour] = [6, 5, [120, 150, 172]];
    round(b, x, y + u, z, [[r * 0.9, 0], [r, 15.6]], 24, 2);
    b.small(1, white);
    round(b, x, y + u, z, [[r, 15.6], [r * 0.96, 19], [r * 0.3, 20]], 24);
  }
  round(b, x, y, z, [[3.4, 495], [3, 540], [2, 542], [1.6, 600], [0.3, 634]], 8);
  b.small(3, [150, 200, 255], 128);
  round(b, x, y + 360, z, [[15.4, 0], [15.4, 1.5]], 16);
  return [post(x, z, 20, 130), post(x, z, 12, 495), post(x, z, 20, 360, 332)];
}

/** Everything of this kind around a place. `lone` starts a new piece of the drawing, so that what is out of view isn't drawn. */
export function landmarksAround(id: string, lone: () => Bricks, ground: Ground): Solid[] {
  const gold: RGB = [176, 56, 38];
  const grey: RGB = [146, 154, 160];
  switch (id) {
    case 'sanfrancisco':
      return [
        ...hung(lone(), { from: [-6560, -1761], towers: [[-6598, -2102], [-6738, -3360]], to: [-6776, -3701], road: 74, high: 227, low: 82, wide: 27.4, deep: 7.6, colour: gold, tower: goldenTower }, ground),
        ...hung(lone(), { from: [1420, 690], towers: [[1660, 405], [2110, -125], [2290, -337], [2740, -868]], to: [2980, -1151], road: 62, high: 158, low: 74, wide: 20, deep: 8, colour: grey, tower: crossTower(158, 10, grey) }, ground),
      ];
    case 'newyork':
      return [
        ...hung(lone(), { from: [-1297, 4358], towers: [[-1122, 4542], [-784, 4898]], to: [-610, 5082], road: 41, high: 82, low: 46, wide: 26, deep: 4.6, colour: [134, 124, 108], cable: [150, 146, 138], tower: brooklynTower }, ground),
        ...liberty(lone(), ground), ...oneWorld(lone(), ground),
      ];
    case 'sydney': return harbourBridge(lone(), ground);
    case 'london': return [...towerBridge(lone()), ...eye(lone(), ground), ...shard(lone(), ground)];
    case 'dubai': return burjAlArab(lone());
    case 'tokyo': {
      const white: RGB = [222, 226, 228];
      return [...skytree(lone(), ground), ...hung(lone(), { from: [1276, 2233], towers: [[1374, 2291], [1866, 2580]], to: [1964, 2637], road: 52, high: 126, low: 60, wide: 27, deep: 8, colour: white, tower: crossTower(126, 13.5, white) }, ground)];
    }
    default: return [];
  }
}

/** How rivers go on beyond the mapped middle of a city: x, z and width, m. */
export const RIVERS: Partial<Record<string, readonly (readonly [number, number, number])[]>> = {
  london: [
    [-9520, 3140, 150], [-8689, 2750, 150], [-8342, 1525, 160], [-7372, 1413, 170], [-7026, 2750, 170], [-6194, 3750, 180], [-5570, 3918, 180], [-4531, 3974, 190], [-3838, 3028, 200], [-3284, 2250, 200], [-2314, 2100, 200],
    [2200, -890, 240], [2557, -801, 240], [3409, -534, 250], [4200, -311, 260], [5170, -534, 280], [6000, -980, 300], [6555, -812, 310], [6730, -89, 320], [6555, 690, 330], [7110, 1468, 350], [8080, 1746, 370], [8634, 1190, 380], [8842, 22, 400],
    [8772, -645, 410], [9327, -478, 430], [9881, 300, 450], [11060, 634, 500],
  ],
};

/** Bridges of the map that are drawn here instead. */
export const ownBridge = (id: string, x: number, z: number): boolean => (id === 'sanfrancisco' && x > 1250 && Math.abs((x - 2200) * 1841 + (z + 230) * 1560) / 2413 < 90) || id === 'sydney' && Math.abs((x + 402) * 534 + (z + 478) * 268) / 597.5 < 60 && Math.hypot(x + 402, z + 478) < 520;
