import { Vector2, Vector3 } from 'three';
import type { Solid } from '../data/places';
import { mulberry32 } from '../gen/rng';
import { type Bricks, inset, middle } from './cityMesh';
import { gateway, palaceParts, palaceRoof } from './mumbai';

/** Famous buildings in their real shapes and sizes, made from a few rules each: outlines and heights from the map where it knows them, the rest from
 *  drawings and photographs, simplified. Metres; x east, z south. */

type RGB = readonly number[];
type At = (along: number, up: number, side: number) => Vector3;
const shade = (c: RGB, k: number): RGB => c.map((v) => Math.min(255, v * k));

/** A frame of its own for a part: `turn` is the way its `along` points, from east toward south. */
export function frame(x: number, y: number, z: number, turn: number): At {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  return (a, u, d) => new Vector3(x + a * c - d * s, y + u, z + a * s + d * c);
}

/** A wall skin between two outlines of as many corners, one above the other (both the way `raise` has them). `uv` gives the wall's own measure. */
export function loft(b: Bricks, lo: readonly Vector3[], hi: readonly Vector3[], uv: (wide: number, high: number) => readonly [number, number, number] = (w, h) => [w, 0, h], sheet = false): void {
  const n = lo.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const w = Math.max(lo[i].distanceTo(lo[j]), hi[i].distanceTo(hi[j]));
    if (w < 0.02) continue;
    const [u, v0, v1] = uv(w, hi[i].y - lo[i].y);
    const ps = [lo[j], lo[i], hi[i], hi[j]];
    const at: [number, number][] = [[u, v0], [0, v0], [0, v1], [u, v1]];
    if (hi[i].distanceToSquared(hi[j]) < 1e-4) [ps.length, at.length] = [3, 3];
    if (sheet) b.sheet(ps, at);
    else b.fan(ps, at);
  }
}
const lid = (b: Bricks, ring: readonly Vector3[]): void => b.fan([...ring].reverse(), [...ring].reverse().map((p) => [p.x, p.z]));

/** The corners of a box lying in a frame, seen from above in the order `loft` wants. */
const four = (at: At, a0: number, a1: number, d0: number, d1: number, u: number): Vector3[] => [at(a0, u, d0), at(a1, u, d0), at(a1, u, d1), at(a0, u, d1)];

export function box(b: Bricks, at: At, a0: number, a1: number, u0: number, u1: number, d0: number, d1: number): void {
  const [lo, hi] = [four(at, a0, a1, d0, d1, u0), four(at, a0, a1, d0, d1, u1)];
  loft(b, lo, hi);
  lid(b, hi);
}

/** A beam from one point to another, `w` wide and `h` high. */
export function beam(b: Bricks, p: Vector3, q: Vector3, w: number, h = w): void {
  const way = q.clone().sub(p);
  const long = way.length();
  way.divideScalar(long);
  const side = Math.abs(way.y) > 0.98 ? new Vector3(1, 0, 0) : new Vector3(way.z, 0, -way.x).normalize();
  const up = side.clone().cross(way).normalize();
  if (up.y < 0) up.negate();
  const c = ([[1, 1], [1, -1], [-1, -1], [-1, 1]] as const).map(([i, j]) => side.clone().multiplyScalar((i * w) / 2).addScaledVector(up, (j * h) / 2));
  const out = side.clone().cross(up).dot(way) > 0;
  for (let i = 0; i < 4; i++) {
    const [s, t] = out ? [c[i], c[(i + 1) % 4]] : [c[(i + 1) % 4], c[i]];
    b.fan([p.clone().add(s), p.clone().add(t), q.clone().add(t), q.clone().add(s)], [[0, 0], [w, 0], [w, long], [0, long]]);
  }
}

/** Something turned about an upright axis: [radius, height] from the bottom up. `uv`: windows or stones in it instead of a smooth skin. */
export function round(b: Bricks, x: number, y: number, z: number, profile: readonly (readonly [number, number])[], sides: number, around?: number, wave = 0): void {
  const rows = Array.from({ length: sides + 1 }, (_, i) => {
    const a = (-i / sides) * Math.PI * 2;
    return profile.map(([r, h]) => new Vector3(x + Math.cos(a) * r * (1 + wave * (i % 2)), y + h, z + Math.sin(a) * r * (1 + wave * (i % 2))));
  });
  if (around === undefined) return b.skin(rows, true);
  for (let i = 0; i < sides; i++)
    for (let j = 0; j + 1 < profile.length; j++) {
      const ps = [rows[i][j], rows[i + 1][j], rows[i + 1][j + 1], rows[i][j + 1]];
      const at: [number, number][] = [[i * around, profile[j][1]], [(i + 1) * around, profile[j][1]], [(i + 1) * around, profile[j + 1][1]], [i * around, profile[j + 1][1]]];
      if (profile[j + 1][0] < 0.01) [ps.length, at.length] = [3, 3];
      b.fan(ps, at);
    }
}

const corners = (s: Solid): Vector2[] => {
  const r = s.rings[0];
  const p = Array.from({ length: r.length / 2 }, (_, i) => new Vector2(r[2 * i], r[2 * i + 1]));
  let a = 0;
  p.forEach((q, i) => (a += q.cross(p[(i + 1) % p.length])));
  return a > 0 ? p : p.reverse();
};
const near = (s: Solid, x: number, z: number): number => {
  const [a, b] = middle(s.rings[0]);
  return Math.hypot(a - x, b - z);
};
const lifted = (ps: readonly Vector2[], y: number): Vector3[] => ps.map((p) => new Vector3(p.x, y, p.y));

// --- Rome ------------------------------------------------------------------------------------------

const TRAVERTINE: RGB = [172, 154, 126];
const OVAL = { x: 10, z: -1.2, turn: (20 * Math.PI) / 180, a: 94, b: 78 };

/** The Colosseum as it stands: the outer wall with its four storeys only on the north side, the lower ring behind it all the way round, the broken
 *  banks of seats, and the cells under the lost floor. */
function colosseum(b: Bricks, y: number): void {
  const at = frame(OVAL.x, y, OVAL.z, OVAL.turn);
  const r = mulberry32(80);
  const N = 80; // arches all round
  const step = (Math.PI * 2) / N;
  const p = (i: number, inward: number, up: number): Vector3 => at(Math.cos(i * step) * (OVAL.a - inward), up, Math.sin(i * step) * (OVAL.b - inward));
  const face = (i: number, j: number, d: number, u0: number, u1: number, uv: [number, number][], out = true): void => {
    const ps = [p(j, d, u0), p(i, d, u0), p(i, d, u1), p(j, d, u1)];
    if (out) b.fan(ps, uv);
    else b.fan([ps[1], ps[0], ps[3], ps[2]], uv);
  };
  const plain: [number, number][] = [[6.9, 0], [0, 0], [0, 6], [6.9, 6]];
  const stone = (k = 1): void => void ([b.kind, b.mat, b.colour] = [1, 0, shade(TRAVERTINE, k)]);
  const band = (i: number, d: number, u: number, high: number, out: number): void => {
    b.small(0, shade(TRAVERTINE, 1.08));
    face(i, i + 1, d - out, u, u + high, plain);
    b.fan([p(i, d - out, u + high), p(i, d + 0.4, u + high), p(i + 1, d + 0.4, u + high), p(i + 1, d - out, u + high)].reverse(), plain);
    const under = [p(i, d - out, u), p(i, d + 0.4, u), p(i + 1, d + 0.4, u), p(i + 1, d - out, u)];
    b.fan(under, plain);
    b.fan(under.reverse(), plain);
  };
  /** one bay of a storey: an arch with a half column beside it */
  const arch = (i: number, d: number, u0: number, u1: number, storey: number, back: boolean): void => {
    [b.kind, b.mat, b.colour] = [4, 0, shade(TRAVERTINE, 0.94 + 0.1 * r())];
    const [v0, v1] = [storey * 11.8, storey * 11.8 + 11.79];
    const uv: [number, number][] = [[(i + 1) * 6.9, v0], [i * 6.9, v0], [i * 6.9, v1], [(i + 1) * 6.9, v1]];
    face(i, i + 1, d, u0, u1, uv);
    if (back) face(i, i + 1, d + 2.6, u0, u1, uv, false);
    b.small(0, shade(TRAVERTINE, 1.04));
    for (const [s, t, e] of [[-0.085, -0.045, 0.35], [-0.045, 0.045, 0.62], [0.045, 0.085, 0.35]]) b.fan([p(i + t, d - e, u0), p(i + s, d - (s < -0.05 ? 0 : 0.62), u0), p(i + s, d - (s < -0.05 ? 0 : 0.62), u1 - 0.9), p(i + t, d - (t > 0.05 ? 0 : 0.62), u1 - 0.9)], plain);
  };
  const [from, to] = [42, 79]; // where the outer wall still stands
  const heights = [0, 10.8, 22.6, 34.2, 48.5];
  for (let i = from; i < to; i++) {
    for (let k = 0; k < 3; k++) {
      arch(i, 0, heights[k] + 0.9, heights[k + 1], k, true);
      band(i, 0, heights[k + 1], 0.95, 0.9);
    }
    // the closed storey on top: flat columns, and a small window in every other bay
    stone();
    face(i, i + 1, 0, heights[3] + 0.9, 47, plain.map(([u, v]) => [u, v * 2]));
    face(i, i + 1, 2.6, heights[3] + 0.9, 48.5, plain, false);
    b.small(0, shade(TRAVERTINE, 1.05));
    b.fan([p(i + 0.07, -0.4, 35), p(i - 0.07, -0.4, 35), p(i - 0.07, -0.4, 46.6), p(i + 0.07, -0.4, 46.6)], plain);
    b.small(0, [44, 40, 36]);
    if (i % 2) b.fan([p(i + 0.62, -0.05, 38.5), p(i + 0.38, -0.05, 38.5), p(i + 0.38, -0.05, 41), p(i + 0.62, -0.05, 41)], plain);
    band(i, 0, 47, 1.5, 1.1);
    stone(1.05);
    b.fan([p(i, 0, 48.5), p(i, 2.6, 48.5), p(i + 1, 2.6, 48.5), p(i + 1, 0, 48.5)].reverse(), plain);
  }
  // brick slopes hold up both broken ends
  for (const [i, way] of [[from, -1], [to, 1]] as const) {
    b.kind = 0;
    b.mat = 1;
    b.colour = [150, 98, 72];
    for (let k = 0; k < 3; k++) {
      const [j0, j1] = [i + way * k * 0.8, i + way * (k + 1) * 0.8];
      const [h0, h1] = [47 - k * 15.4, 47 - (k + 1) * 15.4];
      for (const [d, out] of [[0, way > 0], [2.6, way < 0]] as const) {
        const ps = [p(j1, d, 0), p(j0, d, 0), p(j0, d, h0), p(j1, d, Math.max(0.5, h1))];
        b.fan(out ? ps : [...ps].reverse(), ps.map((q) => [q.x + q.z, q.y]));
      }
      const top = [p(j0, 0, h0), p(j0, 2.6, h0), p(j1, 2.6, Math.max(0.5, h1)), p(j1, 0, Math.max(0.5, h1))];
      b.fan(way > 0 ? [...top].reverse() : top, top.map((q) => [q.x, q.z]));
    }
  }
  // the ring behind: two storeys, three behind the outer wall
  const D = 12.6;
  for (let i = 0; i < N; i++) {
    const sheltered = i >= from && i < to;
    const high = sheltered ? 3 : 2;
    for (let k = 0; k < high; k++) {
      arch(i, D, heights[k] + 0.9, heights[k + 1] - (k === 2 ? 2 : 0), k, false);
      if (!sheltered || k === 2) band(i, D, heights[k + 1] - (k === 2 ? 2 : 0), 0.9, 0.6);
    }
  }
  // the banks of seats, worn down to the vaults that carried them
  const bank = [[D, 33], [20, 25], [27, 20.5], [33, 14.5], [40, 10], [45.5, 5]] as const;
  for (let i = 0; i < N; i++) {
    const sheltered = i >= from && i < to;
    let was = (sheltered ? 32.5 : 23.2) + 0.4 * r();
    for (let k = 0; k < bank.length; k++) {
      const [d, full] = bank[k];
      const in_ = bank[k + 1]?.[0] ?? 51;
      // whole pieces are gone
      const h = Math.min(was, Math.max(2.5, full - (sheltered || k > 2 ? 0 : 5) - (r() < 0.28 ? 3 + 5 * r() : r() * 0.9)));
      b.kind = 1;
      b.mat = 0;
      b.colour = shade([158, 134, 106], 0.85 + 0.25 * r());
      const ps = [p(i, d, h), p(i, in_, h - 1.6), p(i + 1, in_, h - 1.6), p(i + 1, d, h)].reverse();
      b.fan(ps, ps.map((q) => [q.x, q.z]));
      const next = Math.max(2.3, h - 1.6);
      const low = k + 1 < bank.length ? 1.5 : 0;
      // dark vaults under the edge
      if (k === 1 || k === 3) [b.kind, b.mat] = [4, 0];
      face(i, i + 1, in_, low, next, k === 1 || k === 3 ? [[(i + 1) * 6.9, 0], [i * 6.9, 0], [i * 6.9, 11.79], [(i + 1) * 6.9, 11.79]] : plain, false);
      // the sides that show where a neighbour is lower
      [b.kind, b.mat] = [1, 0];
      b.sheet([p(i, d, 1), p(i, in_, 1), p(i, in_, next), p(i, d, h)], plain);
      was = h;
    }
  }
  // the arena: cells in long rows, and a piece of the new floor at one end
  const [A, B] = [43, 27];
  const edge = Array.from({ length: 48 }, (_, i) => at(Math.cos((i / 48) * 6.2832) * A, 0.3, Math.sin((i / 48) * 6.2832) * B));
  b.small(0, [104, 88, 68]);
  lid(b, edge);
  for (const d of [-20, -15.5, -11, -7, -2.6, 2.6, 7, 11, 15.5, 20]) {
    const half = A * Math.sqrt(1 - (Math.abs(d) / B) ** 2) - 2;
    for (let a = -half; a < half - 3; a += 7.5) {
      [b.kind, b.mat, b.colour] = [0, 1, shade([150, 112, 84], 0.8 + 0.3 * r())];
      const bend = (q: number): number => d + Math.sign(d) * 2.2 * (1 - (q / A) ** 2);
      const end = Math.min(half, a + 6.2);
      const h = 2.2 + 1.3 * r();
      const ring = (u: number): Vector3[] => [at(a, u, bend(a) - 0.5), at(end, u, bend(end) - 0.5), at(end, u, bend(end) + 0.5), at(a, u, bend(a) + 0.5)];
      loft(b, ring(0.2), ring(h));
      lid(b, ring(h));
    }
  }
  b.small(0, [150, 124, 92]);
  const wood = Array.from({ length: 13 }, (_, i) => at(Math.cos(-0.95 + (i / 12) * 1.9) * A, 3.8, Math.sin(-0.95 + (i / 12) * 1.9) * B));
  lid(b, wood);
}

// --- Giza ------------------------------------------------------------------------------------------

/** Course on course of stone. Khafre's has kept its smooth skin at the top; the biggest has lost its tip. */
function pyramid(b: Bricks, s: Solid, ground: number): void {
  const ps = corners(s);
  const [cx, cz] = middle(s.rings[0]);
  // four corners, however many the map has
  const box_ = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => ps.reduce((a, p) => ((p.x - a.x) * i + (p.y - a.y) * j > 0 ? p : a)));
  const mid = new Vector2((box_[0].x + box_[2].x) / 2 || cx, (box_[0].y + box_[2].y) / 2 || cz);
  const r = mulberry32(Math.round(s.top * 7));
  const wide = box_[0].distanceTo(box_[1]);
  const [khufu, khafre] = [wide > 215, wide > 180 && wide < 215];
  const n = Math.max(10, Math.min(96, Math.round(s.top / 1.45)));
  const peak = khufu ? 0.945 : 1;
  const H = s.top;
  const ring = (t: number, out: number, y: number): Vector3[] => box_.map((c) => {
    const v = c.clone().sub(mid).multiplyScalar(Math.max(0.0001, 1 - t));
    return new Vector3(mid.x + v.x * (1 + out / Math.max(4, v.length())), y, mid.y + v.y * (1 + out / Math.max(4, v.length())));
  });
  const colour: RGB = [176, 146, 104];
  let lo = ring(0, 0, ground - 3);
  for (let i = 0; i < n; i++) {
    const [t0, t1] = [(i / n) * peak, ((i + 1) / n) * peak];
    const cased = khafre && t0 > 0.77;
    if (cased) {
      // the old casing, pale and nearly smooth
      const skin = ring(t0, 1.3, ground + H * t0);
      [b.kind, b.mat, b.colour] = [1, 0, [196, 180, 150]];
      b.fan([...lo], lo.map((p) => [p.x, p.z]));
      loft(b, skin, ring(1, 0, ground + H + 1));
      b.small(0, [150, 126, 92]);
      const under = ring(t0, 0, ground + H * t0);
      for (let k = 0; k < 4; k++) b.fan([under[k], under[(k + 1) % 4], skin[(k + 1) % 4], skin[k]], [[0, 0], [1, 0], [1, 1], [0, 1]]);
      return;
    }
    const rough = (): number => (r() - 0.5) * 0.55 - (r() < 0.06 ? 0.8 : 0);
    const foot = ring(t0, rough(), ground + H * t0);
    const head = foot.map((p) => p.clone().setY(ground + H * t1));
    [b.kind, b.mat, b.colour] = [1, 0, shade(colour, 0.86 + 0.24 * r())];
    if (i) for (let k = 0; k < 4; k++) b.fan([lo[(k + 1) % 4], lo[k], foot[k], foot[(k + 1) % 4]], [[wide, 0], [0, 0], [0, 1.2], [wide, 1.2]]);
    else foot.forEach((p) => (p.y = ground - 3));
    loft(b, foot, head);
    lo = head;
  }
  b.colour = colour;
  lid(b, lo);
}

/** The Great Sphinx, looking east, in the pit it was cut from. 73 m long, 20 m high. */
/** Closes the open end of a body with a blunt point: triangles from its rim to `tip`, seen from either side. */
function cap(b: Bricks, rim: readonly Vector3[], tip: Vector3): void {
  for (let i = 0; i < rim.length; i++) {
    const [p, q] = [rim[i], rim[(i + 1) % rim.length]];
    b.fan([p, q, tip], [[0, 0], [1, 0], [0.5, 1]]);
    b.fan([q, p, tip], [[0, 0], [1, 0], [0.5, 1]]);
  }
}

function sphinx(b: Bricks, x: number, y: number, z: number): void {
  const at = frame(x, y, z, 0);
  const rock: RGB = [184, 154, 112];
  const worn = (k: number): RGB => shade(rock, k);
  // body: cross sections from the rump to the chest, each from one side over the back to the other
  const body = ([[-37, 4, 8], [-35.5, 7.4, 10.5], [-32, 9, 11.8], [-26, 9.2, 12], [-18, 7.6, 11.4], [-10, 7, 11.2], [-2, 7.2, 11.8], [4, 7.6, 12.8], [8.5, 7.2, 12.6], [11, 5.6, 9.5]] as const).map(([a, half, top]) =>
    Array.from({ length: 13 }, (_, i) => {
      const t = (i / 12) * Math.PI;
      // soft layers were eaten deeper by the wind than hard ones
      const up = Math.sin(t) ** 0.62 * top;
      const layer = 1 + 0.05 * Math.sin(up * 2.6 + a * 0.12);
      return at(a, up, -Math.cos(t) * half * layer * (0.8 + 0.2 * Math.sin(t)));
    }));
  b.small(0, worn(0.95));
  b.skin([...body].reverse());
  cap(b, body[0], at(-39.5, 4, 0));
  cap(b, [...body[body.length - 1]].reverse(), at(13.2, 4.5, 0));
  // haunches and forelegs with their paws
  for (const s of [-1, 1]) {
    const leg = (a0: number, a1: number, d: number, half: number, h0: number, h1: number, tip: number): void => {
      const rows = Array.from({ length: 9 }, (_, i) => {
        const t = i / 8;
        const a = a0 + (a1 - a0) * t;
        const h = (h0 + (h1 - h0) * t) * (i === 8 ? 0.4 : 1) * (1 + (t > 0.72 ? 0.18 : 0));
        const w = half * (i === 8 ? 0.7 : 1) * (1 + (t > 0.72 ? tip : 0));
        return Array.from({ length: 9 }, (_, k) => {
          const q = (k / 8) * Math.PI;
          return at(a, Math.sin(q) ** 0.45 * h, s * d - Math.cos(q) * w);
        });
      });
      b.skin([...rows].reverse());
      cap(b, [...rows[8]].reverse(), at(a1 + 0.5, h1 * 0.2, s * d));
      cap(b, rows[0], at(a0 - 1.6, h0 * 0.4, s * d));
    };
    b.small(0, worn(1.06));
    leg(6, 35.5, 5.3, 2.1, 4.6, 3.1, 0.22);
    b.small(0, worn(0.9));
    leg(-30, -17, 9.4, 2.5, 7.6, 3.2, 0.1);
  }
  // neck, and the cloth over the head: wide at the sides, falling to the shoulders
  const head = ([[10.2, 2.2, 5.2, 4.9], [11.6, 2.5, 5.3, 4.8], [13.2, 2.8, 5.1, 4.5], [15, 3, 4.7, 4.3], [16.8, 3.1, 4.2, 4.1], [18.3, 2.9, 3.5, 3.8], [19.4, 2, 2.4, 2.9], [20, 0.2, 0.2, 0.5]] as const);
  b.small(0, worn(1.0));
  const cloth = head.map(([u, front, side, back]) => Array.from({ length: 21 }, (_, i) => {
    const a = (-i / 20) * Math.PI * 2;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    return at(8.4 + c * (c > 0 ? front : back) * (1 - 0.1 * s * s), u, s * side);
  }));
  b.skin(Array.from({ length: 21 }, (_, i) => cloth.map((row) => row[i])), true);
  // stripes of the cloth
  b.small(0, worn(0.84));
  for (let i = 0; i < 9; i++) {
    const u = 10.9 + i * 0.85;
    const k = head.findIndex((h) => h[0] > u);
    const [lo, hi] = [head[k - 1], head[k]];
    const mix = (q: 1 | 2 | 3): number => lo[q] + ((hi[q] - lo[q]) * (u - lo[0])) / (hi[0] - lo[0]);
    const rim = (a: number): Vector3 => at(8.4 + Math.cos(a) * mix(Math.cos(a) > 0 ? 1 : 3) * (1 - 0.1 * Math.sin(a) ** 2), u, Math.sin(a) * mix(2));
    for (let m = 0; m < 14; m++) beam(b, rim(1.05 + (m / 14) * 4.18), rim(1.05 + ((m + 1) / 14) * 4.18), 0.3);
  }
  // the face: longer than wide, its nose gone
  b.small(0, worn(1.12));
  const face = ([[12.2, 1.1, 1.2], [12.8, 1.75, 1.9], [14, 2.1, 2.35], [15.2, 2.15, 2.5], [16.4, 2.1, 2.55], [17.6, 2, 2.4], [18.3, 1.4, 2]] as const).map(([u, out, half]) => Array.from({ length: 13 }, (_, i) => {
    const a = Math.PI / 2 - (i / 12) * Math.PI;
    return at(10.1 + Math.cos(a) * out, u, Math.sin(a) * half);
  }));
  b.skin(Array.from({ length: 13 }, (_, i) => face.map((row) => row[i])));
  b.small(0, [96, 76, 54]);
  for (const s of [-1, 1]) {
    box(b, at, 11.9, 12.12, 15.9, 16.35, s * 1.05 - 0.55, s * 1.05 + 0.55);
    b.small(0, worn(1.02));
    box(b, at, 11.9, 12.3, 16.5, 16.75, s * 1.05 - 0.7, s * 1.05 + 0.7);
    box(b, at, 9.2, 10.4, 14.6, 16.4, s * 2.5 - 0.25, s * 2.5 + 0.55);
    b.small(0, [96, 76, 54]);
  }
  box(b, at, 11.9, 12.2, 13.75, 13.95, -0.95, 0.95);
  b.small(0, worn(0.98));
  box(b, at, 11.9, 12.3, 14.5, 15.3, -0.4, 0.4);
  // the slab between its paws, and the walls of the pit
  b.small(0, [150, 120, 96]);
  box(b, at, 14, 14.7, 0, 3.6, -1.1, 1.1);
}

// --- Sydney ----------------------------------------------------------------------------------------

/** One roof of the Opera House. All of them are pieces of one ball 75 m in radius: two such pieces lean together along a ridge. */
function sail(b: Bricks, at: At, foot: number, back: number, tip: number, low: number, high: number, wide: number, glass = true): void {
  const R = 75;
  const halves = [-1, 1].map((hand) => {
    const [F, A, T] = [new Vector3(foot, 0, wide), new Vector3(back, low, 0), new Vector3(tip, high, 0)];
    // the ball through these three points, its middle on the far side of the ridge
    const [e, g] = [A.clone().sub(F), T.clone().sub(F)];
    const n = e.clone().cross(g);
    const c = n.clone().cross(e).multiplyScalar(g.lengthSq()).add(g.clone().cross(n).multiplyScalar(e.lengthSq())).multiplyScalar(1 / (2 * n.lengthSq())).add(F);
    const up = n.clone().normalize();
    if (up.z > 0) up.negate();
    const mid = c.addScaledVector(up, Math.sqrt(Math.max(0, R * R - c.distanceToSquared(F))));
    const arc = (p: Vector3, q: Vector3, t: number): Vector3 => {
      const [u, v] = [p.clone().sub(mid), q.clone().sub(mid)];
      const w = Math.acos(Math.min(1, u.dot(v) / (u.length() * v.length())));
      return u.multiplyScalar(Math.sin((1 - t) * w) / Math.sin(w)).addScaledVector(v, Math.sin(t * w) / Math.sin(w)).add(mid);
    };
    // along the ridge, in its own upright plane
    const r0 = Math.sqrt(R * R - mid.z * mid.z);
    const [a0, a1] = [A, T].map((p) => Math.atan2(p.y - mid.y, p.x - mid.x));
    const N = 12;
    const rows = Array.from({ length: N + 1 }, (_, i) => {
      const a = a0 + ((a1 - a0) * i) / N;
      const top = new Vector3(mid.x + Math.cos(a) * r0, mid.y + Math.sin(a) * r0, 0);
      return Array.from({ length: N + 1 }, (_, j) => arc(F, top, 0.03 + (0.97 * j) / N));
    });
    return rows.map((row) => row.map((p) => at(p.x, p.y, p.z * hand)));
  });
  halves.forEach((rows, k) => {
    // tiles outside, bare concrete inside
    b.small(0, [236, 231, 216]);
    b.skin(k ? [...rows].reverse() : rows);
    b.small(0, [150, 142, 130]);
    const sunk = rows.map((row) => row.map((p) => p.clone().setY(p.y - 0.5)));
    b.skin(k ? sunk : [...sunk].reverse());
    // the ribs show as fine lines where the tiles meet, and as a thick edge at the mouth
    b.small(0, [206, 196, 176]);
    for (const i of [2, 4, 6, 8, 10]) for (let j = 0; j < 12; j += 2) beam(b, rows[i][j], rows[i][Math.min(12, j + 2)], 0.22, 0.16);
    for (let j = 0; j < 12; j++) beam(b, rows[12][j], rows[12][j + 1], 0.9, 0.9);
  });
  if (!glass) return;
  // bronze glass hangs a little way inside the mouth
  const [l, r] = halves.map((rows) => rows[9]);
  b.small(2, [88, 62, 40]);
  for (let j = 0; j < 12; j++) b.sheet([l[j], r[j], r[j + 1], l[j + 1]], [[0, j], [4, j], [4, j + 1], [0, j + 1]]);
  b.small(1, [96, 74, 52]);
  for (const t of [0.2, 0.4, 0.6, 0.8]) beam(b, l[0].clone().lerp(r[0], t), l[12].clone().lerp(r[12], t).lerp(l[8].clone().lerp(r[8], t), 0.2), 0.25);
}

function opera(b: Bricks, y: number): Solid[] {
  const solids: Solid[] = [];
  for (const [hx, hz, turn, k] of [[-27, 10, 0.2, 1], [24, 6, 0.3, 0.84]] as const) {
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    // along: toward the harbour
    const at: At = (a, u, d) => new Vector3(hx + (d * c + a * s) * k, y + u * k, hz + (d * s - a * c) * k);
    sail(b, at, 41, 30, 60, 17, 33, 15);
    sail(b, at, 16, -2, 38, 30, 54, 21);
    sail(b, at, -12, -28, 9, 20, 40, 18);
    sail(b, (a, u, d) => at(-a, u, -d), 32, 16, 50, 18, 31, 15);
    for (const [a, h, half] of [[41, 26, 10], [14, 44, 13], [-12, 30, 12], [-34, 22, 10]]) solids.push(plain(hx + a * s * k, hz - a * c * k, half * k, 9, 9 + h * k * 0.8, turn));
  }
  const [c, s] = [Math.cos(0.5), Math.sin(0.5)];
  const at: At = (a, u, d) => new Vector3(-48 + (d * c + a * s) * 0.34, y + u * 0.34, 72 + (d * s - a * c) * 0.34);
  sail(b, at, 12, -6, 34, 22, 44, 20);
  sail(b, (a, u, d) => at(-a, u, -d), 12, -2, 30, 20, 34, 18);
  return solids;
}
const plain = (x: number, z: number, half: number, low: number, top: number, turn: number): Solid => {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  return { rings: [new Float32Array([[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([p, q]) => [x + (p * c - q * s) * half, z + (p * s + q * c) * half]))], top, low, kind: 1, roof: 0, roofHeight: 0, wall: 0, cover: 0 };
};

// --- towers ----------------------------------------------------------------------------------------

/** The Transamerica Pyramid: quartz, 260 m, with its two wings and the legs it stands on. */
function transamerica(b: Bricks, y: number): void {
  const turn = Math.atan2(7.3, -45.4) + Math.PI; // as its outline lies
  const at = frame(1.3, y, 3.8, turn);
  const half = (u: number): number => 23.6 * (1 - u / 262);
  const quartz: RGB = [206, 202, 192];
  const ring = (u: number): Vector3[] => four(at, -half(u), half(u), -half(u), half(u), u);
  for (const [u0, u1] of [[9, 60], [60, 110], [110, 160], [160, 197]]) {
    [b.kind, b.mat, b.colour] = [6, 3, quartz];
    // as many windows as fit halfway up
    const n = Math.max(3, Math.round((half(u0) + half(u1)) / 3.4));
    loft(b, ring(u0), ring(u1), () => [n, u0, u1]);
  }
  // the tip: bare metal with slats, and a lamp
  b.small(7, [188, 190, 190]);
  loft(b, ring(197), ring(252), (w) => [w, 197, 252]);
  b.small(3, [255, 246, 226], 250);
  loft(b, ring(252), ring(260));
  // wings for the lifts and the smoke stairs
  for (const d of [-1, 1]) {
    [b.kind, b.mat, b.colour] = [6, 7, shade(quartz, 0.97)];
    const lo = four(at, -5.2, 5.2, d > 0 ? half(110) - 1 : -half(110) - 1.5, d > 0 ? half(110) + 1.5 : -half(110) + 1, 104);
    const hi = four(at, -4.6, 4.6, d > 0 ? half(196) - 2 : -half(110) - 1.5, d > 0 ? half(110) + 1.5 : -half(196) + 2, 196);
    loft(b, lo, hi, (w) => [Math.max(1, Math.round(w / 3)), 104, 196]);
    lid(b, hi);
  }
  // legs: a row of pointed trestles on every side
  b.small(0, shade(quartz, 0.94));
  for (let k = 0; k < 4; k++) {
    const side = (a: number, u: number, out: number): Vector3 => (k % 2 ? at(out * (k > 1 ? 1 : -1), u, a) : at(a, u, out * (k > 1 ? 1 : -1)));
    for (let i = 0; i < 5; i++) {
      const a = -19 + i * 9.5;
      for (const s of [-1, 1]) beam(b, side(a, -1, 25.3), side(a + s * 4.5, 9.6, 23), 1.5);
    }
  }
  b.small(2, [40, 50, 58]);
  loft(b, four(at, -18, 18, -18, 18, 0), four(at, -18, 18, -18, 18, 9.2));
}

/** Bank of China, Hong Kong: four three-sided shafts that end one after another under slanted roofs, with white bracing. */
function bankOfChina(b: Bricks, solids: readonly Solid[], y: number): void {
  const mid = new Vector2(316.2, 645.8);
  for (const s of solids) {
    const ps = corners(s);
    const i = ps.reduce((a, p, k) => (p.distanceTo(mid) < ps[a].distanceTo(mid) ? k : a), 0);
    const [m, p, q] = [ps[i], ps[(i + 1) % 3], ps[(i + 2) % 3]];
    const edge = s.top - s.roofHeight;
    const lo = lifted([m, p, q], y);
    const hi = [new Vector3(m.x, y + s.top, m.y), new Vector3(p.x, y + edge, p.y), new Vector3(q.x, y + edge, q.y)];
    for (let k = 0; k < 3; k++) {
      const j = (k + 1) % 3;
      const n = Math.round(lo[k].distanceTo(lo[j]) / 1.6);
      [b.kind, b.mat, b.colour] = [6, 5, [92, 122, 148]];
      b.fan([lo[j], lo[k], hi[k], hi[j]], [[n, 0], [0, 0], [0, hi[k].y - y], [n, hi[j].y - y]]);
    }
    b.small(2, [96, 126, 150]);
    b.fan([hi[2], hi[1], hi[0]], [[0, 0], [9, 0], [4, 9]]);
    // the frame
    b.small(1, [222, 226, 228]);
    for (const [k, h] of [[1, edge], [2, edge]] as const) beam(b, lo[k], lo[k].clone().setY(y + h), 1.5);
    beam(b, hi[1], hi[2], 1.4);
    beam(b, hi[0], hi[1], 1.2);
    beam(b, hi[0], hi[2], 1.2);
    for (let u = 0; u + 50 <= edge + 2; u += 52) {
      const [a0, a1, b0, b1] = [lo[1].clone().setY(y + u), lo[1].clone().setY(y + u + 52), lo[2].clone().setY(y + u), lo[2].clone().setY(y + u + 52)];
      const out = new Vector3((p.x + q.x) / 2 - m.x, 0, (p.y + q.y) / 2 - m.y).normalize().multiplyScalar(0.3);
      for (const v of [a0, a1, b0, b1]) {
        v.add(out);
        v.y = Math.min(v.y, y + edge);
      }
      beam(b, a0, b1, 1.1);
      beam(b, b0, a1, 1.1);
    }
  }
  b.small(1, [226, 228, 230]);
  for (const [x, z] of [[308.5, 658.5], [319, 661.2]]) round(b, x, y + 280, z, [[0.9, 0], [0.7, 50], [0.35, 70], [0.05, 87.6]], 7);
}

/** Two IFC: it draws in toward the top, and ends in a ring of claws. */
function ifc(b: Bricks, s: Solid, y: number): void {
  const out = corners(s);
  const silver: RGB = [170, 182, 190];
  const mid = new Vector2(...middle(s.rings[0]));
  const ring = (k: number, u: number): Vector3[] => lifted(out.map((p) => p.clone().sub(mid).multiplyScalar(k).add(mid)), y + u);
  for (const [k, u0, u1] of [[1, 0, 236], [0.965, 236, 318], [0.92, 318, 366], [0.86, 366, 394]] as const) {
    [b.kind, b.mat, b.colour] = [6, 1, silver];
    loft(b, ring(k, u0), ring(k, u1), (w) => [Math.max(1, Math.round(w / 1.5)), u0, u1]);
    b.small(0, [150, 154, 156]);
    lid(b, ring(k, u1));
  }
  b.small(1, [214, 220, 224]);
  out.forEach((p, i) => {
    const q = out[(i + 1) % out.length];
    const n = Math.max(1, Math.round(p.distanceTo(q) / 3.2));
    for (let j = 0; j < n; j++) {
      const c = p.clone().lerp(q, (j + 0.5) / n).sub(mid);
      const o = (k: number, u: number): Vector3 => new Vector3(mid.x + c.x * k, y + u, mid.y + c.y * k);
      const pts = [o(0.865, 372), o(0.87, 394), o(0.83, 405), o(0.74, 415.8)];
      for (let m = 0; m < 3; m++) beam(b, pts[m], pts[m + 1], 0.8, 1.6);
    }
  });
}

/** Marina Bay Sands: each hotel tower is two slabs that lean together, and a deck like a ship lies over all three. */
function marinaBay(b: Bricks, towers: readonly Solid[], deck: Solid, y: number): void {
  for (const s of towers) {
    const ps = corners(s);
    // the long side that runs the way of the deck, at the bay
    const sides = ps.map((p, i) => [p, ps[(i + 1) % ps.length]] as const).filter(([p, q]) => p.distanceTo(q) > 40);
    const along = sides.reduce((a, c) => (Math.abs(c[1].y - c[0].y) > Math.abs(a[1].y - a[0].y) ? c : a));
    const way = along[1].clone().sub(along[0]).normalize();
    const [cx, cz] = middle(s.rings[0]);
    const at = frame(cx, y, cz, Math.atan2(way.y, way.x));
    const half = 29;
    const bay = Math.sign(way.x * 0 + (at(0, 0, 1).x - cx) * -1 + (at(0, 0, 1).z - cz) * -0.3) || 1; // the side that looks west over the water
    const N = 9;
    for (const [slab, foot, top, thick] of [[0, 15, 6.5, 11], [1, -22, -5.5, 11]] as const) {
      const d = (t: number): number => (foot + (top - foot) * (1 - (1 - t) ** 2.1)) * bay;
      for (let i = 0; i < N; i++) {
        const [t0, t1] = [i / N, (i + 1) / N];
        const ring = (t: number): Vector3[] => four(at, -half, half, d(t) - thick / 2, d(t) + thick / 2, 193 * t);
        const [lo, hi] = [ring(t0), ring(t1)];
        for (let k = 0; k < 4; k++) {
          const j = (k + 1) % 4;
          const broad = k % 2 === 0;
          // glass to the bay, planted balconies to the sea
          [b.kind, b.mat, b.colour] = broad ? (slab === 0 ? [6, 1, [176, 190, 196]] : [6, 6, [206, 206, 200]]) : [6, 7, [214, 212, 206]];
          const n = broad ? 20 : 3;
          b.fan([lo[j], lo[k], hi[k], hi[j]], [[n, 193 * t0], [0, 193 * t0], [0, 193 * t1], [n, 193 * t1]]);
        }
        if (i === N - 1) lid(b, hi);
      }
    }
    // the hall between them
    b.small(2, [90, 108, 112]);
    loft(b, four(at, -half + 1, half - 1, -18, 12, 0), four(at, -half + 1, half - 1, -6, 6, 100));
  }
  const out = corners(deck);
  const rail = out;
  const keel = inset(out, 9) ?? out.map((p) => p.clone());
  const hull = inset(out, 2.5) ?? keel;
  b.small(0, [226, 224, 216]);
  loft(b, lifted(keel, y + 193), lifted(hull, y + 197.5));
  loft(b, lifted(hull, y + 197.5), lifted(rail, y + 202.5));
  loft(b, lifted(rail, y + 202.5), lifted(rail, y + 203.6));
  b.fan(lifted(keel, y + 193), keel.map((p) => [p.x, p.y]));
}

/** Towers of the Sagrada Família: steep honeycombs of stone with a bright finial. */
function spire(b: Bricks, s: Solid, y: number, tall: boolean): void {
  const r = Math.hypot(...[0, 1].map((k) => s.rings[0][k] - middle(s.rings[0])[k]));
  const [x, z] = middle(s.rings[0]);
  const H = s.top - 9;
  const from = s.low;
  const n = 12;
  const profile = Array.from({ length: 9 }, (_, i): [number, number] => {
    const t = i / 8;
    return [Math.max(0.55, r * (1 - 0.9 * t ** 2.6)), from + (H - from) * t];
  });
  [b.kind, b.mat, b.colour] = [1, 1, tall ? [188, 174, 148] : [170, 152, 124]];
  round(b, x, y, z, profile, n, 2.3);
  // ribs between the openings
  b.small(0, tall ? [200, 188, 162] : [182, 164, 136]);
  for (let i = 0; i < n; i += 2) {
    const a = (-i / n) * Math.PI * 2;
    for (let j = 0; j < 8; j += 2) beam(b, new Vector3(x + Math.cos(a) * profile[j][0], y + profile[j][1], z + Math.sin(a) * profile[j][0]), new Vector3(x + Math.cos(a) * profile[j + 2][0], y + profile[j + 2][1], z + Math.sin(a) * profile[j + 2][0]), 0.5);
  }
  // the finial in broken tiles
  b.small(1, [206, 64, 40]);
  round(b, x, y + H, z, [[0.6, -0.5], [1.5, 1.2], [0.9, 2.6]], 8, undefined, 0.15);
  b.small(1, [228, 184, 62]);
  round(b, x, y + H, z, [[0.9, 2.6], [1.9, 4.4], [1.5, 6], [0.3, 7.2]], 8, undefined, 0.2);
  b.small(0, [238, 234, 222]);
  for (let i = 0; i < 6; i++) round(b, x + Math.cos(i * 1.047) * 1.7, y + H + 4.6, z + Math.sin(i * 1.047) * 1.7, [[0.05, -0.4], [0.42, 0], [0.05, 0.4]], 5);
}

/** The mast of the Empire State Building, and the wings at its foot. */
function mast(b: Bricks, x: number, y: number, z: number, turn: number): void {
  const at = frame(x, y, z, turn);
  b.small(7, [172, 176, 180]);
  box(b, at, -8, 8, 320, 330, -8, 8);
  b.small(1, [176, 180, 184]);
  for (const a of [1, -1]) for (const d of [1, -1]) {
    // eagles' wings: thin sheets that step up to the mast
    for (const [o, h] of [[7.4, 340], [6.4, 352], [5.4, 364]]) box(b, at, a * o - 0.5, a * o + 0.5, 328, h, d * o - 0.5, d * o + 0.5);
  }
  [b.kind, b.mat, b.colour] = [6, 5, [150, 158, 166]];
  round(b, x, y, z, [[5.2, 330], [5.2, 366], [4.6, 367]], 16, 1);
  b.small(1, [184, 188, 192]);
  round(b, x, y, z, [[5.9, 366], [6, 369], [5.2, 373], [3.6, 378], [1.6, 381], [1.5, 384]], 20);
  b.small(1, [150, 154, 160]);
  round(b, x, y, z, [[1.5, 381], [1.3, 402], [0.9, 404], [0.8, 424], [0.35, 425], [0.25, 443.2]], 8);
  for (const u of [388, 394, 408, 414, 420]) round(b, x, y + u, z, [[1, 0], [1.7, 0.2], [1.7, 0.8], [1, 1]], 8);
  b.small(3, [255, 60, 40], 250);
  round(b, x, y + 443, z, [[0.3, 0], [0.5, 0.4], [0.05, 0.9]], 6);
}

/** Under the deck of the harbour bridge (see bridges.ts). */
const onBridge = (x: number, z: number): boolean => Math.abs((x + 402) * 534 + (z + 478) * 268) / 597.5 < 42 && Math.hypot(x + 402, z + 478) < 470;

/** What the map knows of these buildings, told apart by where they stand: some get a front of their own, others make room for a better shape. */
export function dressUp(id: string, solids: Solid[]): void {
  const give = (s: Solid, more: Partial<Solid>): void => void Object.assign(s, more);
  if (id === 'newyork') {
    for (const s of solids) {
      if (near(s, 2, -2) < 12) give(s, s.roof ? { ghost: true } : { face: 0, bay: 2.9, ink: [188, 178, 156], kin: 0.31 });
      // the Chrysler Building: pale brick below, and the sunburst of steel on top
      if (near(s, 876, -356) < 46 && !(s.roof === 0 && s.top < 91 && s.top > 88)) give(s, s.roof ? { gloss: 1, ink: [74, 78, 84], kin: 0.5 } : s.low ? { ghost: s.top < 190, gloss: 1, ink: [70, 74, 80], kin: 0.5 } : { face: 0, bay: 2.6, ink: [186, 184, 178], kin: 0.5 });
    }
  } else if (id === 'dubai') {
    for (const s of solids) if (near(s, -24, 0) < 70 && s.top >= 70) give(s, s.top > 700 ? { gloss: 1, ink: [186, 196, 204], kin: 0.2 } : { face: 1, bay: 1.4, ink: [158, 174, 188], kin: 0.2 });
    for (const s of solids) if (s.top === 248 && near(s, 920, -245) < 30) s.top = 42; // the mall, not a tower
  } else if (id === 'rome') {
    // what is left of the Forum: brick, and lower than houses
    for (const s of solids) if (s.kind === 1 && near(s, 0, 0) < 420 && !s.roof) give(s, { ink: [[158, 120, 92], [170, 138, 108], [184, 164, 134]][Math.round(near(s, 0, 0)) % 3], top: s.low || s.top < 5 ? s.top : Math.min(s.top, 5 + (s.top % 1) * 4) });
    for (const s of solids) if (s.kind === 4 && near(s, OVAL.x, OVAL.z) < 70) s.ghost = true;
  } else if (id === 'london') {
    for (const s of solids) if (near(s, 350, -290) < 26) s.ghost = true; // the wheel: see bridges.ts
  } else if (id === 'mumbai') {
    for (const s of solids) if (near(s, -14, 4) < 30) s.ghost = true;
    solids.push(...palaceParts(solids));
  } else if (id === 'giza') {
    for (const s of solids) if (s.kind === 1 && s.roof === 1 && s.top > 17 || (s.kind === 0 && s.roof === 1 && s.top > 29)) give(s, { ghost: true, kind: 1 });
    for (const s of solids) {
      if (near(s, 504, 135) < 60) s.ghost = true;
      else if (s.kind === 1) s.ink = [186, 158, 116];
    }
  } else if (id === 'sanfrancisco') {
    for (const s of solids) if (near(s, 1, 4) < 32 && s.top >= 30) s.ghost = true;
  } else if (id === 'sydney') {
    // nothing stands up through the road of the bridge
    for (const s of solids) if (onBridge(...middle(s.rings[0]))) s.top = Math.min(s.top, 44);
  } else if (id === 'hongkong') {
    for (const s of solids) if ((near(s, 316, 646) < 30 && s.top > 100) || (s.top > 415 && near(s, 80, -22) < 20)) s.ghost = true;
  } else if (id === 'singapore') {
    for (const s of solids) if (near(s, 80, -30) < 150 && ((s.top === 193 && s.kind === 2) || (s.low === 193 && s.top === 207))) s.ghost = true;
  } else if (id === 'barcelona') {
    for (const s of solids) if (isSpire(s)) s.ghost = true;
    else if (s.kind === 1 && near(s, 0, 0) < 70) s.ink = [184, 168, 140];
  }
}
const isSpire = (s: Solid): boolean => s.kind === 1 && s.roof === 1 && s.roofHeight >= 60 && near(s, 0, 0) < 70;

/** Draws them. Gives what you can bump into where the map has nothing. */
export function monuments(id: string, b: Bricks, solids: readonly Solid[], ground: (x: number, z: number) => number): Solid[] {
  const gone = solids.filter((s) => s.ghost);
  if (id === 'newyork') mast(b, 2.3, ground(2, -2), -2.2, 0.506);
  else if (id === 'rome') colosseum(b, ground(0, 0) - 0.3);
  else if (id === 'giza') {
    for (const s of gone) if (s.roof === 1) pyramid(b, s, ground(...middle(s.rings[0])));
    sphinx(b, 488, ground(488, 134) - 0.5, 134);
  } else if (id === 'mumbai') {
    palaceRoof(b, ground(-161, -8));
    gateway(b, Math.max(2, ground(-14, 4)));
  } else if (id === 'sydney') return opera(b, ground(0, 20) + 9);
  else if (id === 'sanfrancisco') transamerica(b, ground(1, 4));
  else if (id === 'hongkong') {
    bankOfChina(b, gone.filter((s) => s.rings[0].length === 6), ground(316, 646));
    for (const s of gone) if (s.top > 415) ifc(b, s, ground(80, -22));
  } else if (id === 'singapore') {
    const deck = gone.find((s) => s.low === 193);
    if (deck) marinaBay(b, gone.filter((s) => s !== deck), deck, ground(78, 0));
  } else if (id === 'barcelona') for (const s of gone) spire(b, s, ground(0, 0), s.top > 120);
  return [];
}
