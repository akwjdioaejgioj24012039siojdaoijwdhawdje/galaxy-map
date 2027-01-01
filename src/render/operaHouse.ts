import { Vector3 } from 'three';
import type { Solid } from '../data/places';
import { type Bricks, middle } from './cityMesh';
import { beam, box, four, frame } from './monuments';

/** The Sydney Opera House: the roofs of two halls and a restaurant on a podium with a great flight of steps. The podium's outline is the map's,
 *  the rest is after plans and photographs, simplified. Metres; x east, z south. */

type RGB = readonly number[];
type At = ReturnType<typeof frame>;
const HIGH = 9; // the podium over the broadwalk
const TILE: RGB = [196, 193, 185];
const MATT: RGB = [160, 150, 130];
const CONCRETE: RGB = [158, 148, 134];
const GRANITE: RGB = [160, 138, 122];
const GLASS: RGB = [66, 50, 36];
const BRONZE: RGB = [92, 72, 52];

/** The podium, clockwise from the west seen on a map, without the part that is steps. */
const PODIUM: readonly (readonly [number, number])[] = [[-56.3, 3], [-73, 72.5], [21.2, 95], [38.3, 23.3], [47.8, 10], [54.5, -18.8], [51.3, -22.5], [43.5, -27.3], [38.8, -29.8], [33.8, -31.5], [27.5, -33], [19.8, -33.5],
  [4.8, -14], [0.3, -15.3], [-1.8, -29.3], [1.8, -29.8], [1, -38.3], [-0.8, -48.8], [-9, -51.8], [-19, -54], [-25.5, -54.8], [-32.3, -55], [-38.8, -54.5], [-51.3, -52.3], [-55.3, -50.8], [-59.8, -32.3], [-54.5, -31], [-59.3, -12.8]];
/** The steps: from their west end at the top, along them and down them. */
const STEPS = { x: -73, z: 72.5, e: [0.973, 0.232], s: [-0.232, 0.973], from: 5, to: 92, deep: 33, n: 30 } as const;

/** One roof, in its hall's frame: where its two feet stand, its ridge from the low end to the tip, how far apart the feet are (half). */
interface Shell { foot: number; back: number; tip: number; low: number; high: number; wide: number; south?: boolean }
const HALL: readonly Shell[] = [
  { foot: 34, back: 22, tip: 57, low: 15, high: 30, wide: 13 },
  { foot: 13, back: -2, tip: 39, low: 23, high: 42, wide: 17.5 },
  { foot: -10, back: -27, tip: 17, low: 31, high: 54, wide: 21 },
  { foot: 31, back: 17, tip: 47, low: 20, high: 33, wide: 16, south: true },
];
const DINING: readonly Shell[] = [{ foot: 8, back: -8, tip: 34, low: 24, high: 40, wide: 19 }, { foot: 12, back: 0, tip: 32, low: 19, high: 32, wide: 17, south: true }];
const HALLS = [{ x: -39, z: 10, turn: 0.15, k: 1 }, { x: 13, z: 18, turn: 0.27, k: 0.84 }] as const;
const RESTAURANT = { x: -60.5, z: 61, turn: 0.23, k: 0.34 } as const;

const N = 16;
/** Half of a roof in its hall's frame (along, up, sideways): a piece of a ball 75 m in radius, as all of them are. Rows go from the back edge to the mouth, points from the foot to the ridge. */
function half(q: Shell, hand: 1 | -1): { at: (i: number, j: number, out?: number) => Vector3 } {
  const R = 75;
  const [F, A, T] = [new Vector3(q.foot, 0, q.wide), new Vector3(q.back, q.low, 0), new Vector3(q.tip, q.high, 0)];
  const [e, g] = [A.clone().sub(F), T.clone().sub(F)];
  const n = e.clone().cross(g);
  const c = n.clone().cross(e).multiplyScalar(g.lengthSq()).add(g.clone().cross(n).multiplyScalar(e.lengthSq())).multiplyScalar(1 / (2 * n.lengthSq())).add(F);
  const up = n.normalize();
  if (up.z > 0) up.negate();
  const mid = c.addScaledVector(up, Math.sqrt(Math.max(0, R * R - c.distanceToSquared(F))));
  const r0 = Math.sqrt(R * R - mid.z * mid.z);
  const [a0, a1] = [A, T].map((p) => Math.atan2(p.y - mid.y, p.x - mid.x));
  const way = q.south ? -1 : 1;
  return { at: (i, j, out = 0) => {
    const a = a0 + ((a1 - a0) * i) / N;
    const top = new Vector3(mid.x + Math.cos(a) * r0, mid.y + Math.sin(a) * r0, 0);
    const [u, v] = [F.clone().sub(mid), top.sub(mid)];
    const w = Math.acos(Math.min(1, u.dot(v) / (u.length() * v.length())));
    const t = 0.012 + (0.988 * j) / N;
    const p = u.multiplyScalar(Math.sin((1 - t) * w) / Math.sin(w)).addScaledVector(v, Math.sin(t * w) / Math.sin(w));
    p.multiplyScalar(1 + out / R).add(mid);
    return new Vector3(p.x * way, p.y, p.z * hand);
  } };
}

/** Draws a skin so that it is seen from `side`'s side: the rows may run either way. */
function facing(b: Bricks, rows: Vector3[][], out: Vector3): void {
  const [i, j] = [rows.length >> 1, rows[0].length >> 1];
  const face = rows[i][j].clone().sub(rows[i - 1][j]).cross(rows[i][j].clone().sub(rows[i][j - 1]));
  b.skin(face.dot(out) > 0 ? rows : [...rows].reverse());
}
const range = (n: number): number[] => Array.from({ length: n + 1 }, (_, i) => i);

function roof(b: Bricks, at: At, q: Shell): void {
  const put = (p: Vector3): Vector3 => at(p.x, p.y, p.z);
  const turned = (p: Vector3, r: Vector3): Vector3 => put(p).sub(put(r));
  for (const hand of [1, -1] as const) {
    const h = half(q, hand);
    const out = turned(h.at(8, 8, 1), h.at(8, 8));
    const grid = (d: number): Vector3[][] => range(N).map((i) => range(N).map((j) => put(h.at(i, j, d))));
    b.small(5, TILE);
    facing(b, grid(0), out);
    b.small(0, CONCRETE);
    facing(b, grid(-1.1), out.clone().negate());
    // its thickness at the mouth and at the back
    for (const i of [0, N]) {
      b.small(0, i ? MATT : CONCRETE);
      for (let j = 0; j < N; j++) b.sheet([h.at(i, j), h.at(i, j + 1), h.at(i, j + 1, -1.1), h.at(i, j, -1.1)].map(put), [[0, 0], [1, 0], [1, 1], [0, 1]]);
    }
    // matt tiles run along the ribs, which fan out from the foot
    b.small(0, MATT);
    for (let r = 1; r < 10; r++) {
      const i = (r / 10) * N;
      const w = 0.09;
      facing(b, [i - w, i + w].map((k) => range(N).map((j) => put(h.at(k, j, 0.07)))), out);
    }
    // the foot stands on a block of concrete
    const foot = h.at(N / 2, 0);
    const [lo, hi] = [put(foot).setY(at(0, -0.3, 0).y), put(h.at(N / 2, 1, -0.5))];
    beam(b, lo, hi, 2.4, 2);
  }
  glass(b, at, q);
}

/** The glass wall in the mouth: from the shells' edges down and, near the ground, out over the foyer. */
function glass(b: Bricks, at: At, q: Shell): void {
  const [l, r] = [half(q, -1), half(q, 1)];
  const way = q.south ? -1 : 1;
  const M = 12;
  const point = (x: number, j: number, d = 0): Vector3 => {
    const s = j / N;
    const [p, o] = [l.at(N * 0.86, j, -0.7), r.at(N * 0.86, j, -0.7)];
    const t = (x + 1) / 2;
    const flare = q.wide * 0.62 * Math.max(0, 1 - s / 0.5) ** 1.15 * (1 - Math.abs(x) ** 2.6);
    return at(p.x + way * (flare + d), j ? p.y : -0.1, p.z + (o.z - p.z) * t);
  };
  const xs = range(M).map((i) => (2 * i) / M - 1);
  const rows = (d: number): Vector3[][] => xs.map((x) => range(N).map((j) => point(x, j, d)));
  const out = at(way, 0, 0).sub(at(0, 0, 0));
  b.small(2, GLASS);
  facing(b, rows(0), out);
  facing(b, rows(-0.15), out.clone().negate());
  b.small(1, BRONZE);
  for (let i = 1; i < M; i++) for (let j = 0; j < N - 2; j++) beam(b, point(xs[i], j, 0.12), point(xs[i], j + 1, 0.12), 0.17);
  for (const j of [2, 4, 8]) for (let i = 0; i < M; i++) beam(b, point(xs[i], j, 0.12), point(xs[i + 1], j, 0.12), 0.17);
}

/** Where a rising line is `h` high. */
function level(c: readonly Vector3[], h: number): Vector3 {
  let i = 1;
  while (i < c.length - 1 && c[i].y < h) i++;
  return c[i - 1].clone().lerp(c[i], Math.min(1, Math.max(0, (h - c[i - 1].y) / (c[i].y - c[i - 1].y))));
}

/** What closes the side between two roofs: white shells with glass under them. `p` and `q`: their edges that face each other, from the foot up. */
function between(b: Bricks, at: At, p: readonly Vector3[], q: readonly Vector3[], hand: 1 | -1): number {
  // up to where the edges cross
  const sign = Math.sign(p[0].x - q[0].x);
  const end = Math.min(p[p.length - 1].y, q[q.length - 1].y);
  let top = 0.5;
  while (top < end && (level(p, top).x - level(q, top).x) * sign > 0.1) top += 0.25;
  const [M, H] = [10, 10];
  const spot = (i: number, h: number): Vector3 => {
    const t = i / M;
    const v = level(p, h).lerp(level(q, h), t);
    v.z += hand * (Math.sin(Math.PI * t) * 1.4 * (1 - h / top) - 0.35);
    return at(v.x, h, v.z);
  };
  const out = at(0, 0, hand).sub(at(0, 0, 0));
  const split = Math.min(top * 0.34, 4.6);
  const part = (h0: number, h1: number): Vector3[][] => range(M).map((i) => range(H).map((j) => spot(i, h0 + ((h1 - h0) * j) / H)));
  b.small(2, GLASS);
  facing(b, part(-0.1, split), out);
  b.small(5, TILE);
  facing(b, part(split, top), out);
  b.small(1, BRONZE);
  const proud = out.clone().multiplyScalar(0.1);
  for (let i = 0; i <= M; i++) beam(b, spot(i, 0).add(proud), spot(i, split).add(proud), 0.15);
  b.small(0, MATT);
  for (let i = 0; i < M; i++) beam(b, spot(i, split).add(proud), spot(i + 1, split).add(proud), 0.4, 0.5);
  return top;
}

function hall(b: Bricks, at: At, shells: readonly Shell[]): void {
  shells.forEach((q) => roof(b, at, q));
  for (const hand of [1, -1] as const) for (let i = 0; i + 1 < shells.length; i++) {
    const [front, next] = [half(shells[i], hand), half(shells[i + 1], hand)];
    // the last one looks the other way: there two backs meet
    const edge = (h: typeof front, k: number): Vector3[] => range(N).map((j) => h.at(k, j));
    const south = shells[i + 1].south;
    const [p, q] = [edge(front, 0), edge(next, south ? 0 : N)];
    const top = between(b, at, p, q, hand);
    if (!south) continue;
    // over that, from the back of the high roof down to the ridge of the one that looks the other way
    const upper = [level(p, top - 0.3), ...p.filter((v) => v.y > top)];
    const ridge = [level(q, top - 0.3), ...q.filter((v) => v.y > top), ...range(N).slice(1).map((k) => next.at(k, N)).filter((v) => v.x > p[N].x - 2)];
    const along = (c: readonly Vector3[], t: number): Vector3 => {
      const k = Math.min(c.length - 2, Math.floor(t * (c.length - 1)));
      return c[k].clone().lerp(c[k + 1], t * (c.length - 1) - k);
    };
    b.small(5, TILE);
    facing(b, range(8).map((k) => range(5).map((j) => {
      const v = along(upper, k / 8).lerp(along(ridge, k / 8), 1 - j / 5);
      return at(v.x, v.y - 0.3, v.z);
    })), at(0, 0.5, hand).sub(at(0, 0, 0)));
  }
}

/** What you bump into: the roof cut into slices, each a pile of blocks that get narrower. */
function bulk(at: At, q: Shell, k: number): Solid[] {
  const h = half(q, 1);
  const points = range(N).flatMap((i) => range(N).map((j) => h.at(i, j)));
  const xs = points.map((p) => p.x);
  const [from, to] = [Math.min(...xs), Math.max(...xs)];
  const n = Math.ceil((to - from) / 4);
  const wide = (to - from) / n;
  const solids: Solid[] = [];
  for (let i = 0; i < n; i++) {
    const a = from + i * wide;
    const here = points.filter((p) => p.x >= a - 1.5 && p.x <= a + wide + 1.5);
    const [lo, hi] = [Math.min(...here.map((p) => p.y)), Math.max(...here.map((p) => p.y))];
    for (let u = lo < 7 ? 0 : lo; u < hi - 0.5; u += 6) {
      const top = Math.min(hi, u + 6);
      const w = Math.max(0, ...here.filter((p) => p.y >= u - 1 && p.y <= top + 1).map((p) => p.z));
      if (w < 0.5) continue;
      const ring = ([[a, -w], [a + wide, -w], [a + wide, w], [a, w]] as const).flatMap(([p, d]) => {
        const v = at(p, 0, d);
        return [v.x, v.z];
      });
      solids.push(block(ring, HIGH + top * k, HIGH + u * k));
    }
  }
  return solids;
}

const block = (ring: readonly number[], top: number, low = 0): Solid => ({ rings: [new Float32Array(ring)], top, low, kind: 1, roof: 0, roofHeight: 0, wall: 0, cover: 0 });
const onSteps = (a: number, d: number): [number, number] => [STEPS.x + STEPS.e[0] * a + STEPS.s[0] * d, STEPS.z + STEPS.e[1] * a + STEPS.s[1] * d];
const flight = (d0: number, d1: number, top: number): Solid => block([[0, d0], [96.8, d0], [96.8, d1], [0, d1]].flatMap(([a, d]) => onSteps(a, d)), top);

/** The map has the steps as part of the podium, as high as the rest of it. */
export function podium(solids: Solid[]): void {
  for (let i = solids.length - 1; i >= 0; i--) {
    const s = solids[i];
    const [x, z] = middle(s.rings[0]);
    // smaller things the map puts on it or beside it
    if (s.rings[0].length < 40 && x > -82 && x < 56 && z > -60 && z < 108) solids.splice(i, 1);
    if (s.top !== HIGH || Math.hypot(x, z - 10) > 50 || s.rings[0].length < 40) continue;
    s.rings = [new Float32Array(PODIUM.flat())];
    s.ink = GRANITE;
    s.kin = 0.4;
  }
}

/** The ground round it, which the map has no areas for. */
export const QUAY: readonly (readonly [readonly number[], string])[] = [
  [[-66, -62, -30, -66, 4, -60, 9, -42, 24, -43, 50, -34, 64, -20, 56, 14, 46, 28, 32, 112, 8, 150, -60, 142, -94, 122, -82, 72, -66, 4], '#7f8489'],
];

export function opera(b: Bricks, ground: number): Solid[] {
  b.seed = 0;
  const y = ground + HIGH;
  const solids: Solid[] = [];
  const hallAt = (o: { x: number; z: number; turn: number; k: number }): At => {
    const [c, s] = [Math.cos(o.turn), Math.sin(o.turn)];
    // along: toward the harbour
    return (a, u, d) => new Vector3(o.x + (d * c + a * s) * o.k, y + u * o.k, o.z + (d * s - a * c) * o.k);
  };
  for (const o of HALLS) {
    const at = hallAt(o);
    hall(b, at, HALL);
    for (const q of HALL) solids.push(...bulk(at, q, o.k));
  }
  hall(b, hallAt(RESTAURANT), DINING);
  for (const q of DINING) solids.push(...bulk(hallAt(RESTAURANT), q, RESTAURANT.k));
  // --- the steps, and the walls that hold them ---
  const { deep, n, from, to } = STEPS;
  const at: At = (a, u, d) => {
    const [x, z] = onSteps(a, d);
    return new Vector3(x, ground + u, z);
  };
  const rise = HIGH / n;
  const run = deep / n;
  for (let i = 0; i < n; i++) {
    const top = HIGH - i * rise;
    b.small(0, GRANITE.map((v) => v * 1.1));
    b.fan(four(at, from, to, i * run, (i + 1) * run, top).reverse(), [[0, 0], [87, 0], [87, run], [0, run]]);
    b.small(0, GRANITE.map((v) => v * 0.8));
    const d = (i + 1) * run;
    b.fan([at(from, top - rise, d), at(to, top - rise, d), at(to, top, d), at(from, top, d)], [[0, 0], [87, 0], [87, rise], [0, rise]]);
    if (i % 2) solids.push(flight((i - 1) * run, (i + 1) * run, top));
  }
  b.small(0, GRANITE);
  for (const [a0, a1] of [[0, from], [to, 96.8]]) {
    box(b, at, a0, a1, -2, HIGH + 1, 0, 5);
    for (let i = 0; i < n; i++) box(b, at, a0, a1, -2, HIGH - i * rise + 0.35, i * run, (i + 1) * run);
  }
  // --- long dark windows in the podium, and its parapet ---
  PODIUM.forEach(([x0, z0], i) => {
    const [x1, z1] = PODIUM[(i + 1) % PODIUM.length];
    if (i === 1) return; // the steps
    const long = Math.hypot(x1 - x0, z1 - z0);
    const [ex, ez] = [(x1 - x0) / long, (z1 - z0) / long];
    const wall: At = (a, u, d) => new Vector3(x0 + ex * a - ez * d, ground + u, z0 + ez * a + ex * d);
    b.small(0, GRANITE.map((v) => v * 1.08));
    box(b, wall, 0, long, HIGH - 0.2, HIGH + 0.9, -0.5, 0.1);
    if (long < 9) return;
    for (const [lo, hi] of [[1.2, 3.6], [5, 7.4]]) {
      b.small(2, [34, 32, 32]);
      box(b, wall, 1.5, long - 1.5, lo, hi, -0.1, 0.12);
      b.small(0, GRANITE.map((v) => v * 0.9));
      for (let a = 1.5; a < long - 1; a += 2.6) box(b, wall, a - 0.14, a + 0.14, lo, hi, -0.1, 0.4);
      box(b, wall, 1, long - 1, hi, hi + 0.25, -0.1, 0.7);
    }
  });
  return solids;
}
