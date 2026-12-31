import { ShapeUtils, Vector2, Vector3 } from 'three';
import type { Solid } from '../data/places';
import type { Bricks } from './cityMesh';

/** Famous shapes that an outline and a height can't give. Sizes are the real ones, simplified. */

/** Four legs that lean together, then one shaft: [height, half width outside, width of a leg]. */
type Profile = readonly (readonly [number, number, number])[];
const EIFFEL: Profile = [[0, 62.4, 25], [15, 54.5, 22.5], [30, 47.6, 20], [57.6, 35.3, 16], [80, 28, 13], [115.7, 19, 10], [140, 14.4, 9.4], [170, 11, 11], [220, 7.4, 7.4], [276, 5, 5], [300, 2.4, 2.4], [330, 0.4, 0.4]];
const TOKYO: Profile = [[0, 44, 12], [18, 35, 9.5], [40, 27, 8], [70, 19.5, 7], [100, 14.5, 6.5], [125, 11.5, 11.5], [180, 7.6, 7.6], [223, 5, 5], [250, 3, 3], [290, 1.4, 1.4], [333, 0.4, 0.4]];

function tower(b: Bricks, profile: Profile, x: number, y: number, z: number, turn: number, colour: (h: number) => readonly number[]): void {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const at = (a: number, h: number, d: number): Vector3 => new Vector3(x + a * c - d * s, y + h, z + a * s + d * c);
  b.kind = 3;
  for (let i = 0; i + 1 < profile.length; i++) {
    const [[h0, o0, l0], [h1, o1, l1]] = [profile[i], profile[i + 1]];
    b.colour = colour(h0);
    const joined = l0 >= o0;
    // one leg: a square between outside and inside, narrower higher up
    const legs = joined ? [[0, 0]] : [[1, 1], [1, -1], [-1, 1], [-1, -1]];
    for (const [sx, sz] of legs) {
      const square = (h: number, o: number, l: number): Vector3[] => {
        const [m, r] = joined ? [0, o] : [o - l / 2, l / 2];
        return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]) => at(sx * m + p * r, h, sz * m + q * r));
      };
      const [lo, hi] = [square(h0, o0, l0), square(h1, o1, l1)];
      const w = joined ? 2 * o0 : l0;
      for (let k = 0; k < 4; k++) {
        const n = (k + 1) % 4;
        b.fan([lo[n], lo[k], hi[k], hi[n]], [[w, h0], [0, h0], [0, h1], [w, h1]]);
      }
    }
  }
}

function slab(b: Bricks, x: number, z: number, turn: number, half: number, y0: number, y1: number, colour: readonly number[]): void {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const at = (a: number, d: number, y: number): Vector3 => new Vector3(x + a * c - d * s, y, z + a * s + d * c);
  const ring = (y: number): Vector3[] => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]) => at(p * half, q * half, y));
  const [lo, hi] = [ring(y0), ring(y1)];
  b.colour = colour;
  b.kind = 1;
  for (let k = 0; k < 4; k++) {
    const n = (k + 1) % 4;
    b.fan([lo[n], lo[k], hi[k], hi[n]], [[2 * half, 0], [0, 0], [0, y1 - y0], [2 * half, y1 - y0]]);
  }
  b.kind = 9;
  b.fan([hi[3], hi[2], hi[1], hi[0]], hi.map((p) => [p.x, p.z]));
  b.fan(lo, lo.map((p) => [p.x, p.z]));
}

/** The arch between two legs, under the first floor. */
function arch(b: Bricks, x: number, y: number, z: number, turn: number, out: number, colour: readonly number[]): void {
  b.kind = 3;
  b.colour = colour;
  for (let k = 0; k < 4; k++) {
    const a = turn + (k * Math.PI) / 2;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const N = 12;
    const p = (t: number, r: number, d: number): Vector3 => {
      const an = Math.PI * t;
      const [px, h] = [-Math.cos(an) * r, 14 + Math.sin(an) * (r - 3)];
      const dist = out - h * 0.42 + d;
      return new Vector3(x + px * c - dist * s, y + h, z + px * s + dist * c);
    };
    for (let i = 0; i < N; i++) {
      const [t0, t1] = [i / N, (i + 1) / N];
      const q = [p(t0, 37, 0), p(t0, 41, 0), p(t1, 41, 0), p(t1, 37, 0)];
      b.fan(q, [[i * 6, 0], [i * 6, 4], [i * 6 + 6, 4], [i * 6 + 6, 0]]);
      b.fan([...q].reverse(), [[0, 0], [6, 0], [6, 4], [0, 4]]);
    }
  }
}

/** One shell of the Opera House: a ridge that leans forward over the hall, with a side falling to a foot on either hand. */
function shell(b: Bricks, at: (along: number, y: number, side: number) => Vector3, foot: number, long: number, high: number, wide: number, base: number): void {
  const N = 9;
  for (const hand of [-1, 1]) {
    const grid: Vector3[][] = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      // along the ridge: up from the back, over, and out to the tip
      const ridge: [number, number] = [foot - long * 0.62 + long * 1.25 * t, base + high * Math.sin((0.06 + 0.56 * t) * Math.PI) * (0.55 + 0.45 * t)];
      grid.push(Array.from({ length: N + 1 }, (_, j) => {
        const v = j / N;
        const bulge = Math.sin(Math.PI * v);
        return at(ridge[0] * (1 - v) + foot * v + bulge * long * 0.03, ridge[1] * (1 - v) + base * v + bulge * high * 0.2, hand * wide * (v + bulge * 0.16));
      }));
    }
    for (let i = 0; i < N; i++)
      for (let j = 0; j < N; j++) {
        const q = [grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]];
        if (hand < 0) q.reverse();
        for (const f of [q, [...q].reverse()]) {
          if (f[0].distanceToSquared(f[1]) < 1e-6) f.push(f.shift()!);
          b.fan(j === N - 1 ? f.filter((p, k) => f.findIndex((o) => o.distanceToSquared(p) < 1e-6) === k) : f, f.map((p) => [p.x, p.z]));
        }
      }
  }
}

/** Half the width of a pointed arch that starts to close at `spring` and ends at `top`, seen from the front: its outline from the right foot over the tip. */
function pointed(half: number, spring: number, top: number, n = 7): Vector2[] {
  const side = Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    return new Vector2(half * Math.sqrt(1 - t ** 1.7) * (1 - 0.06 * Math.sin(Math.PI * t)), spring + (top - spring) * t);
  });
  return [new Vector2(half, 0), ...side, ...side.slice(0, n).reverse().map((p) => new Vector2(-p.x, p.y)), new Vector2(-half, 0)];
}

/** A tall frame that stands out from a wall, with a deep pointed niche in it. (x, z): middle of its foot on the wall; `a`: which way it looks. */
function niche(b: Bricks, x: number, y: number, z: number, a: number, wide: number, high: number, half: number, foot: number, top: number, deep: number, colour: readonly number[], door = true): void {
  const [c, s] = [Math.cos(a), Math.sin(a)]; // out of the wall
  const at = (u: number, v: number, out: number): Vector3 => new Vector3(x + c * out + s * u, y + v, z + s * out - c * u);
  const w = wide / 2;
  b.small(0, colour);
  const flat = (ps: Vector2[], out: number): void => b.fan(ps.map((p) => at(p.x, p.y, out)), ps.map((p) => [p.x, p.y]));
  const hole = pointed(half, foot + (top - foot) * 0.55, top).map((p) => (p.y ? p : p.setY(foot)));
  const outer = [new Vector2(-w, 0), new Vector2(w, 0), new Vector2(w, high), new Vector2(-w, high)];
  const all = [...outer, ...hole];
  for (const t of ShapeUtils.triangulateShape(outer, [hole])) {
    const [p, q, r] = t.map((i) => all[i]);
    flat((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x) > 0 ? [p, q, r] : [p, r, q], deep);
  }
  // sides and top of the frame, and the inside of the niche
  for (const [p, q] of [[outer[1], outer[2]], [outer[2], outer[3]], [outer[3], outer[0]]]) b.fan([at(p.x, p.y, deep), at(p.x, p.y, 0), at(q.x, q.y, 0), at(q.x, q.y, deep)], [[0, 0], [deep, 0], [deep, 9], [0, 9]]);
  const shade = colour.map((v) => v * 0.8);
  b.colour = shade;
  hole.forEach((p, i) => {
    const q = hole[(i + 1) % hole.length];
    b.fan([at(q.x, q.y, deep), at(q.x, q.y, 0.02), at(p.x, p.y, 0.02), at(p.x, p.y, deep)], [[0, 0], [deep, 0], [deep, 1], [0, 1]]);
  });
  b.colour = colour.map((v) => v * 0.62);
  flat(hole, 0.03);
  // a dark line of inlaid stone around it
  b.colour = [92, 84, 78];
  for (const [u0, u1, v0, v1] of [[-w + 0.5, -w + 0.7, foot + 0.4, high - 0.5], [w - 0.7, w - 0.5, foot + 0.4, high - 0.5], [-w + 0.5, w - 0.5, high - 0.7, high - 0.5]]) flat([new Vector2(u0, v0), new Vector2(u1, v0), new Vector2(u1, v1), new Vector2(u0, v1)], deep + 0.02);
  if (!door) return;
  const inner = pointed(half * 0.42, foot + (top - foot) * 0.3, foot + (top - foot) * 0.52).map((p) => (p.y ? p : p.setY(foot)));
  b.colour = [38, 36, 40];
  flat(inner, 0.06);
  b.colour = colour;
  const upper = pointed(half * 0.42, foot + (top - foot) * 0.72, foot + (top - foot) * 0.86).map((p) => (p.y ? p : p.setY(foot + (top - foot) * 0.58)));
  b.colour = [60, 58, 62];
  flat(upper, 0.06);
}

/** A clock: `a` says which way it looks. */
function clock(b: Bricks, x: number, y: number, z: number, a: number, r: number): void {
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const at = (u: number, v: number, out: number): Vector3 => new Vector3(x + c * out + s * u, y + v, z + s * out - c * u);
  const disc = (rad: number, out: number): void => {
    const ps = Array.from({ length: 36 }, (_, i) => [Math.cos((i / 36) * 6.2832) * rad, Math.sin((i / 36) * 6.2832) * rad] as [number, number]);
    b.fan(ps.map(([u, v]) => at(u, v, out)), ps);
  };
  const hand = (turn: number, from: number, to: number, wide: number, out: number): void => {
    const [n, m] = [Math.sin(turn), Math.cos(turn)];
    const p = (d: number, k: number): [number, number] => [n * d + m * k, m * d - n * k];
    const ps = [p(from, -wide), p(to, -wide * 0.6), p(to, wide * 0.6), p(from, wide)].reverse();
    b.fan(ps.map(([u, v]) => at(u, v, out)), ps);
  };
  b.small(1, [176, 140, 60]);
  disc(r * 1.1, 0.02);
  b.small(0, [30, 40, 66]);
  disc(r * 1.04, 0.05);
  b.small(3, [236, 230, 208], 128);
  disc(r * 0.98, 0.08);
  b.small(0, [30, 36, 52]);
  for (let i = 0; i < 60; i++) hand((i / 60) * 6.2832, r * (i % 5 ? 0.9 : 0.7), r * 0.95, i % 5 ? 0.03 : 0.13, 0.11);
  disc(r * 0.09, 0.17);
  hand(5.3, -r * 0.15, r * 0.55, 0.2, 0.14);
  hand(1.05, -r * 0.2, r * 0.88, 0.13, 0.16);
}

const block = (x: number, z: number, half: number, low: number, top: number, turn: number): Solid => {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const rings = [new Float32Array([[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([p, q]) => [x + (p * c - q * s) * half, z + (p * s + q * c) * half]))];
  return { rings, top, low, kind: 3, roof: 0, roofHeight: 0, wall: 0, cover: 0 };
};

/** What the map gets wrong or leaves out about the famous buildings themselves. */
export function touchUp(id: string, solids: Solid[], look: readonly [number, number]): Solid[] {
  const from = (s: Solid, x: number, z: number): number => Math.hypot(s.rings[0][0] - x, s.rings[0][1] - z);
  // three spires of the Taj Mahal are drawn over one of its minarets
  if (id === 'agra') return solids.filter((s) => !(s.low === 0 && s.top === 68 && from(s, -48, 47) < 12));
  // the Gateway stands open: piers, turrets and what they carry
  if (id === 'mumbai') {
    const turn = -0.684;
    const [c, n] = [Math.cos(turn), Math.sin(turn)];
    const gate = solids.filter((s) => from(s, look[0], look[1]) < 45);
    const part = (along: number, over: number, half: number, low: number, top: number, more: Partial<Solid> = {}): Solid => ({ ...block(-14 + along * c - over * n, 4 + along * n + over * c, half, low, top, turn), kind: 1, wall: gate[0]?.wall ?? 0, ...more });
    const signs = [-1, 1];
    return [
      ...solids.filter((s) => !gate.includes(s)),
      part(0, 0, 8.6, 17, 24.5),
      ...signs.flatMap((a) => [part(a * 14.2, 0, 5.9, 13, 21), ...signs.flatMap((d) => [part(a * 6.4, d * 6.4, 2.2, 0, 26), part(a * 7.4, d * 7.4, 1.5, 26, 30, { roof: 2, roofHeight: 2 }), part(a * 18.4, d * 4.4, 1.6, 0, 13)])]),
    ];
  }
  // ruins and arches beside the Colosseum, not houses
  if (id === 'rome') return solids.map((s) => (!s.kind && from(s, 0, 0) < 330 && s.rings[0][0] < 60 && s.rings[0][1] > -170 ? { ...s, kind: 1 } : s));
  return solids;
}

/** Adds the famous shapes of a place. Gives what you can bump into or land on, as plain blocks. */
export function landmarks(id: string, b: Bricks, ground: (x: number, z: number) => number): Solid[] {
  b.seed = 0;
  if (id === 'paris' || id === 'tokyo') {
    const eiffel = id === 'paris';
    const [x, z] = eiffel ? [0, 15] : [3, 3];
    const turn = eiffel ? 0.772 : 0.7;
    const y = ground(x, z);
    const iron = [104, 90, 72];
    const profile = eiffel ? EIFFEL : TOKYO;
    tower(b, profile, x, y, z, turn, (h) => (eiffel ? iron : (Math.floor(h / 42) % 2 && h > 60) ? [232, 228, 222] : [205, 62, 30]));
    const legs = profile[0];
    const m = legs[1] - legs[2] / 2;
    const feet = [0, 1, 2, 3].map((k) => {
      const a = turn + Math.PI / 4 + (k * Math.PI) / 2;
      return block(x + Math.cos(a) * m * Math.SQRT2, z + Math.sin(a) * m * Math.SQRT2, legs[2] / 2, 0, eiffel ? 30 : 20, turn);
    });
    if (!eiffel) {
      slab(b, x, z, turn, 15, y + 118, y + 132, [226, 224, 220]);
      slab(b, x, z, turn, 6.5, y + 222, y + 232, [226, 224, 220]);
      return [...feet, block(x, z, 14.5, 119, 132, turn), block(x, z, 5, 132, 333, turn)];
    }
    slab(b, x, z, turn, 36.5, y + 57, y + 63, iron);
    slab(b, x, z, turn, 21, y + 115, y + 120, iron);
    slab(b, x, z, turn, 7.5, y + 275, y + 281, iron);
    arch(b, x, y, z, turn, 60, iron);
    return [...feet, block(x, z, 36, 57, 63, turn), block(x, z, 20, 63, 120, turn), block(x, z, 6, 120, 330, turn)];
  }
  if (id === 'agra') {
    const y = ground(-1.1, -2.5);
    const marble = [208, 205, 198];
    // the tomb: a great niche on each side between two pairs of smaller ones, and two more on every corner
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const on = (out: number, along: number): [number, number] => [-1.2 + c * out + s * along, -2.4 + s * out - c * along];
      const [x, z] = on(27.6, 0);
      niche(b, x, y, z, a, 21, 33.5, 7.2, 5.6, 25.5, 2.6, marble);
      for (const side of [-1, 1]) for (const [low, tall] of [[5.6, 12], [18.4, 11]]) {
        const [p, q] = on(27.8, side * 15.6);
        niche(b, p, y + low, q, a, 7.6, tall, 2.5, 0.8, tall - 1.6, 1, marble);
      }
      const d = a + Math.PI / 4;
      for (const [low, tall] of [[5.6, 12], [18.4, 11]]) niche(b, -1.2 + Math.cos(d) * 34, y + low, -2.4 + Math.sin(d) * 34, d, 7.4, tall, 2.4, 0.8, tall - 1.6, 1, marble);
    }
    return [];
  }
  if (id === 'london') {
    const y = ground(1.9, -0.1);
    for (let k = 0; k < 4; k++) {
      const a = 0.112 + (k * Math.PI) / 2;
      clock(b, 1.9 + Math.cos(a) * 7.1, y + 56, -0.1 + Math.sin(a) * 7.1, a, 3.45);
    }
    return [];
  }
  if (id === 'sydney') {
    b.kind = 9;
    b.colour = [240, 237, 226];
    const y = ground(0, 20) + 9;
    const solids: Solid[] = [];
    // two halls side by side, pointing north to the harbour, and the small restaurant behind them
    for (const [hx, hz, turn, k, shells] of [
      [-26, 12, 0.2, 1, [[34, 34, 44, 25], [6, 32, 58, 27], [-26, 26, 40, 22]]],
      [23, 8, 0.3, 0.86, [[34, 34, 44, 24], [6, 32, 56, 25], [-26, 26, 38, 20]]],
      [-48, 72, 0.5, 0.4, [[10, 32, 40, 24]]],
    ] as [number, number, number, number, [number, number, number, number][]][]) {
      const [c, s] = [Math.cos(turn), Math.sin(turn)];
      const at = (along: number, up: number, side: number): Vector3 => new Vector3(hx + (side * c + along * s) * k, y + up * k, hz + (side * s - along * c) * k);
      for (const [foot, long, high, wide] of shells) shell(b, at, foot, long, high, wide, 0);
      // the one that looks back to the city
      if (k > 0.5) shell(b, (a, u, v) => at(-a, u, v), 42, 24, 34, 20, 0);
      solids.push(block(hx, hz, 20 * k, 0, 9 + 34 * k, turn));
    }
    return solids;
  }
  return [];
}
