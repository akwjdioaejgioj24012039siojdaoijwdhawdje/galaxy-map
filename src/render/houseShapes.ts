import { BufferAttribute, BufferGeometry, Sphere } from 'three';
import type { CityStyle } from './cityStyle';

/** The shapes of made-up town houses. A corner is a place in the unit house (x and z -0.5..0.5, y 0 the ground, 1 the top of the walls, 2 the
 *  ridge) plus some metres, so that a balcony stays a balcony however wide the house is. TOWN_GLSL puts them together. Small parts carry a number
 *  and a share: only that share of the houses has them. */

/** place in the unit house, then metres. y from 10 on: that many floors up, less ten. */
type Corner = readonly [number, number, number, number?, number?, number?];
/** What small parts are made of: kind 5 in cityShaders.ts with its stuff, and which colour. */
const [PLAIN, METAL, GLASS, RAIL, SHEET] = [5, 21, 37, 69, 117];
const [TRIM, ROOF, BRICK, GREY, WHITE, DARK, WOOD] = [0, 1, 2, 3, 4, 5, 6];
/** a house to work out which way slopes face, m */
const USUAL = [11, 9, 11] as const;
const TALL = 2.6;
const ALWAYS = 255;

class Kit {
  private readonly pos: number[] = [];
  private readonly wall: number[] = [];
  private readonly face: number[] = [];
  private readonly paint: number[] = [];
  private readonly idx: number[] = [];
  /** who has the next parts */
  who = ALWAYS;

  /** Corners run against the clock, seen from outside. */
  fan(ps: readonly Corner[], uv: readonly (readonly [number, number])[], kind: number): void {
    const at = ps.map(([x, y, z, a = 0, b = 0, c = 0]) => [x * USUAL[0] + a, (y > 9 ? (y - 10) * 3.2 : Math.min(y, 1) * USUAL[1] + Math.max(y - 1, 0) * TALL) + b, z * USUAL[2] + c]);
    const [p, q, r] = [at[0], at[1], at[at.length - 1]];
    const [u, v] = [q.map((k, i) => k - p[i]), r.map((k, i) => k - p[i])];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const slope = Math.abs(n[1]) > 0.01 * Math.hypot(...n) && Math.hypot(n[0], n[2]) > 0.01 * Math.hypot(...n);
    const m = [n[0] * USUAL[0], n[1] * (slope ? TALL : 1), n[2] * USUAL[2]];
    const long = Math.hypot(...m);
    const first = this.pos.length / 3;
    ps.forEach(([x, y, z, a = 0, b = 0, c = 0], i) => {
      this.pos.push(x, y, z);
      this.wall.push(...uv[i]);
      this.face.push((m[0] / long) * 127, (m[1] / long) * 127, (m[2] / long) * 127, kind);
      this.paint.push(...[a, b, c].map((k) => Math.round(Math.min(127, Math.max(-128, k * 20)) + 128)), this.who);
      if (i > 1) this.idx.push(first, first + i - 1, first + i);
    });
  }
  /** A wall with windows from corner to corner, seen from outside from left to right. `lift`: metres it stands above its top. */
  front(x0: number, z0: number, x1: number, z1: number, y0 = 0, y1 = 1, lift = 0): void {
    const part = Math.max(Math.abs(x1 - x0), Math.abs(z1 - z0));
    this.fan([[x0, y0, z0], [x1, y0, z1], [x1, y1, z1], [x0, y1, z0]], [[0, part], [1, part], [1, part], [0, part]], 0);
    if (lift) this.fan([[x0, y1, z0], [x1, y1, z1], [x1, y1, z1, 0, lift], [x0, y1, z0, 0, lift]], [[7, 0], [7, 0], [7, 0], [7, 0]], PLAIN);
  }
  /** A block of half sizes w, h, d (m) around a corner. `sides`: +x -x +z -z top bottom. */
  box(c: Corner, w: number, h: number, d: number, kind: number, colour: number, sides = 'xXzZt', long = 0): void {
    const [x, y, z, a = 0, b = 0, e = 0] = c;
    // `long` stretches it along x with the house
    const k = (i: number, j: number, l: number): Corner => [x + i * long, y, z, a + i * w, b + j * h, e + l * d];
    const uv: [number, number][] = [[colour, 0], [colour, 0], [colour, 0], [colour, 0]];
    const sheets: Record<string, Corner[]> = {
      x: [k(1, -1, 1), k(1, -1, -1), k(1, 1, -1), k(1, 1, 1)],
      X: [k(-1, -1, -1), k(-1, -1, 1), k(-1, 1, 1), k(-1, 1, -1)],
      z: [k(-1, -1, 1), k(1, -1, 1), k(1, 1, 1), k(-1, 1, 1)],
      Z: [k(1, -1, -1), k(-1, -1, -1), k(-1, 1, -1), k(1, 1, -1)],
      t: [k(-1, 1, 1), k(1, 1, 1), k(1, 1, -1), k(-1, 1, -1)],
      b: [k(-1, -1, -1), k(1, -1, -1), k(1, -1, 1), k(-1, -1, 1)],
    };
    for (const s of sides) this.fan(sheets[s], uv, kind);
  }
  /** A drum with a cone on it. */
  tank(c: Corner, r: number, h: number, colour: number, kind = PLAIN): void {
    const [x, y, z, a = 0, b = 0, e = 0] = c;
    const n = 7;
    const rim = (i: number, up: number, k = 1): Corner => [x, y, z, a + Math.cos((i / n) * 6.2832) * r * k, b + up, e - Math.sin((i / n) * 6.2832) * r * k];
    const uv: [number, number][] = [[colour, 0], [colour, 0], [colour, 0], [colour, 0]];
    for (let i = 0; i < n; i++) {
      this.fan([rim(i, 0), rim(i + 1, 0), rim(i + 1, h), rim(i, h)], uv, kind);
      this.fan([rim(i, h), rim(i + 1, h), rim(0, h * 1.25, 0)], uv.slice(1), kind);
    }
  }
  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('aWall', new BufferAttribute(new Float32Array(this.wall), 2));
    g.setAttribute('aFace', new BufferAttribute(new Int8Array(this.face), 4));
    g.setAttribute('aPaint', new BufferAttribute(new Uint8Array(this.paint), 4, true));
    g.setIndex(this.idx);
    g.boundingSphere = new Sphere();
    return g;
  }
}

/** Part number `id` (1..13), which `share` of the houses has. */
const some = (id: number, share: number): number => id * 16 + Math.round(Math.min(1, Math.max(0, share)) * 15);
/** LOW: on the lower part of a tower that steps back */
const [LOW, NOT_GLASS, ONLY_GLASS] = [13 * 16 + 15, 14 * 16 + 15, 15 * 16 + 14];

/** Balconies above each other on one side: a floor of concrete and a railing round it. */
function balconies(k: Kit, x: number, half: number, out: 1 | -1, floors: readonly number[], deep = 1.1): void {
  const z = 0.5 * out;
  for (const f of floors) {
    const y = 10 + f;
    k.box([x, y, z, 0, -0.02, (out * deep) / 2], 0, 0.09, deep / 2, PLAIN, TRIM, out > 0 ? 'xXztb' : 'xXZtb', half);
    const rail = (a: Corner, b: Corner, long: number): void => {
      const up = (c: Corner): Corner => [c[0], c[1], c[2], c[3], (c[4] ?? 0) + 1.05, c[5]];
      k.fan([a, b, up(b), up(a)], [[0, 0], [long, 0], [long, 1.05], [0, 1.05]], RAIL);
    };
    const [l, r] = out > 0 ? [-half, half] : [half, -half];
    const e = out * deep;
    rail([x + l, y, z, 0, 0.07, e], [x + r, y, z, 0, 0.07, e], half * 22);
    rail([x + l, y, z, 0, 0.07, 0], [x + l, y, z, 0, 0.07, e], deep);
    rail([x + r, y, z, 0, 0.07, e], [x + r, y, z, 0, 0.07, 0], deep);
  }
}
/** Coolers under windows. */
function coolers(k: Kit, style: CityStyle): void {
  for (const [i, [x, f, out]] of ([[-0.36, 1, 1], [0.2, 2, 1], [0.36, 1, -1], [-0.2, 2, -1]] as const).entries()) {
    k.who = some(5 + (i & 1), style.coolers * 0.8);
    k.box([x, 10 + f, 0.5 * out, 0, 0.35, 0.2 * out], 0.42, 0.28, 0.2, PLAIN, WHITE, out > 0 ? 'xXzt' : 'xXZt');
  }
}
function porch(k: Kit, style: CityStyle): void {
  k.who = some(7, 0.45 + 0.4 * style.awnings);
  for (const out of [1, -1] as const) k.box([0.22 * out, 10, 0.5 * out, 0, 2.62, 0.55 * out], 1.1, 0.07, 0.55, PLAIN, out > 0 ? WOOD : TRIM, out > 0 ? 'xXztb' : 'xXZtb');
}
function chimney(k: Kit, share: number, x: number, z: number): void {
  k.who = some(1, share);
  k.box([x, 2, z, 0, 0.1], 0.5, 1.1, 0.34, PLAIN, BRICK);
  k.box([x, 2, z, 0, 1.24], 0.58, 0.07, 0.42, PLAIN, GREY, 'xXzZt');
  for (const a of [-0.24, 0.24]) k.box([x, 2, z, a, 1.5], 0.12, 0.2, 0.12, PLAIN, BRICK, 'xXzZt');
}

const ROUND = [[-0.5, 0.5], [0.5, 0.5], [0.5, -0.5], [-0.5, -0.5]] as const;
function walls(k: Kit, plan: readonly (readonly [number, number])[] = ROUND, y0 = 0, y1 = 1, lift = 0): void {
  plan.forEach(([x, z], i) => k.front(x, z, ...plan[(i + 1) % plan.length], y0, y1, lift));
}
const uv4: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]];

/** A gabled house, its ridge along x. `cross`: with a wing to the front that has a gable of its own. */
function gabled(style: CityStyle, rich: boolean, cross: boolean): BufferGeometry {
  const k = new Kit();
  walls(k);
  for (const s of [1, -1]) k.fan([[0.5 * s, 1, 0.5 * s], [0.5 * s, 1, -0.5 * s], [0.5 * s, 2, 0]], [[0, 1], [1, 1], [0.5, 1]], 0);
  // the roof hangs over the walls
  const eave = [0.45, -0.32, 0.5];
  for (const s of [1, -1]) {
    const [a, b] = [[-0.5 * s, 1, 0.5 * s, -eave[0] * s, eave[1], eave[2] * s], [0.5 * s, 1, 0.5 * s, eave[0] * s, eave[1], eave[2] * s]] as Corner[];
    const [c, d] = [[0.5 * s, 2, 0, eave[0] * s, 0.12], [-0.5 * s, 2, 0, -eave[0] * s, 0.12]] as Corner[];
    k.fan([a, b, c, d], uv4, 8);
    if (!rich) continue;
    const under = (p: Corner): Corner => [p[0], p[1], p[2], p[3], (p[4] ?? 0) - 0.2, p[5]];
    const edge: [number, number][] = [[TRIM, 0], [TRIM, 0], [TRIM, 0], [TRIM, 0]];
    k.fan([under(a), under(b), b, a], edge, PLAIN);
    k.fan([under(b), under(c), c, b], edge, PLAIN);
    k.fan([under(d), under(a), a, d], edge, PLAIN);
    k.fan([under(d), under(c), under(b), under(a)], edge, PLAIN);
  }
  if (cross) {
    // the wing sticks out a little and its ridge meets the roof behind
    const [l, r, out] = [-0.46, -0.04, 0.9];
    k.fan([[l, 0, 0.5, 0, 0, out], [r, 0, 0.5, 0, 0, out], [r, 1, 0.5, 0, 0, out], [l, 1, 0.5, 0, 0, out]], [[0, 0.42], [1, 0.42], [1, 0.42], [0, 0.42]], 0);
    k.fan([[l, 1, 0.5, 0, 0, out], [r, 1, 0.5, 0, 0, out], [(l + r) / 2, 1.8, 0.5, 0, 0, out]], [[0, 0.42], [1, 0.42], [0.5, 0.42]], 0);
    for (const [x, e] of [[l, 0], [r, out]]) k.fan([[x, 0, 0.5, 0, 0, e], [x, 0, 0.5, 0, 0, out - e], [x, 1, 0.5, 0, 0, out - e], [x, 1, 0.5, 0, 0, e]], [[TRIM + 7, 0], [7, 0], [7, 0], [7, 0]], PLAIN);
    const m = (l + r) / 2;
    k.fan([[r, 1, 0.5, 0.3, -0.2, out + 0.4], [r, 1, 0.5, 0.3, -0.2, -0.3], [m, 1.8, 0.1], [m, 1.8, 0.5, 0, 0.1, out + 0.4]], uv4, 8);
    k.fan([[l, 1, 0.5, -0.3, -0.2, -0.3], [l, 1, 0.5, -0.3, -0.2, out + 0.4], [m, 1.8, 0.5, 0, 0.1, out + 0.4], [m, 1.8, 0.1]], uv4, 8);
  }
  if (!rich) {
    k.who = some(1, style.chimneys);
    k.box([0.3, 2, 0, 0, 0.3], 0.5, 0.9, 0.36, PLAIN, BRICK);
    return k.geometry();
  }
  chimney(k, style.chimneys, 0.3, 0);
  // dormers: a small window of its own in the slope
  k.who = some(2, 0.45);
  for (const [x, s] of cross ? [[0.25, 1], [0.2, -1], [-0.2, -1]] : [[0.24, 1], [-0.24, 1], [0.2, -1], [-0.2, -1]]) {
    const at = (a: number, b: number, c: number): Corner => [x, 1.42, 0.29 * s, a, b, c * s];
    k.box(at(0, 0.45, 0.1), 0.72, 0.62, 0.75, PLAIN, 7, 'xX' + (s > 0 ? 'z' : 'Z'));
    k.box(at(0, 0.5, 0.86), 0.48, 0.42, 0.02, GLASS, DARK, s > 0 ? 'z' : 'Z');
    k.box(at(0, 1.13, 0.1), 0.9, 0.07, 0.95, PLAIN, ROOF, 'xXt' + (s > 0 ? 'z' : 'Z'));
  }
  // panels for the sun
  k.who = some(3, 0.3);
  k.fan([[-0.1, 1.3, 0.35, 0, 0.16], [0.14, 1.3, 0.35, 0, 0.16], [0.14, 1.72, 0.14, 0, 0.16], [-0.1, 1.72, 0.14, 0, 0.16]], [[DARK, 0], [DARK, 0], [DARK, 0], [DARK, 0]], GLASS);
  porch(k, style);
  k.who = some(4, style.balconies * 0.7);
  balconies(k, 0.24, 0.17, 1, [1, 2, 3]);
  coolers(k, style);
  return k.geometry();
}

/** A roof that slopes to all four sides. */
function hipped(style: CityStyle, rich: boolean): BufferGeometry {
  const k = new Kit();
  walls(k);
  const e = 0.5;
  for (const s of [1, -1]) {
    k.fan([[-0.5 * s, 1, 0.5 * s, -e * s, -0.1, e * s], [0.5 * s, 1, 0.5 * s, e * s, -0.1, e * s], [0.2 * s, 2, 0], [-0.2 * s, 2, 0]], uv4, 8);
    k.fan([[0.5 * s, 1, 0.5 * s, e * s, -0.1, e * s], [0.5 * s, 1, -0.5 * s, e * s, -0.1, -e * s], [0.2 * s, 2, 0]], uv4.slice(1), 8);
  }
  if (!rich) return k.geometry();
  const edge: [number, number][] = [[WHITE, 0], [WHITE, 0], [WHITE, 0], [WHITE, 0]];
  ROUND.forEach(([x, z], i) => {
    const [u, w] = ROUND[(i + 1) % 4];
    const c = (a: number, b: number, y: number): Corner => [a, 1, b, 2 * a * e, y, 2 * b * e];
    k.fan([c(x, z, -0.3), c(u, w, -0.3), c(u, w, -0.1), c(x, z, -0.1)], edge, PLAIN);
  });
  k.fan(ROUND.map(([x, z]): Corner => [x, 1, z, 2 * x * e, -0.3, 2 * z * e]).reverse(), edge, PLAIN);
  chimney(k, style.chimneys, 0.12, 0);
  porch(k, style);
  k.who = some(4, style.balconies);
  balconies(k, -0.2, 0.2, 1, [1, 2, 3]);
  coolers(k, style);
  return k.geometry();
}

/** What stands on a flat roof. */
function rooftop(k: Kit, style: CityStyle, rich: boolean): void {
  k.who = ALWAYS;
  k.box([0.14, 1, -0.12, 0, 1.2], 1.6, 1.2, 2, PLAIN, 7);
  if (!rich) return;
  k.box([0.14, 1, -0.12, 0, 2.46], 1.8, 0.08, 2.2, PLAIN, GREY, 'xXzZt');
  k.box([0.14, 1, -0.12, -0.4, 1, 2.02], 0.45, 1, 0.02, METAL, WOOD, 'z');
  k.who = some(1, style.tanks);
  k.box([-0.26, 1, 0.24, 0, 0.5], 0.9, 0.5, 0.9, PLAIN, GREY, 'xXzZ');
  k.tank([-0.26, 1, 0.24, 0, 1], 0.85, 1.5, style.tall > 0.7 ? WOOD : DARK);
  k.who = some(2, 0.3 + 0.6 * style.coolers);
  for (const [x, z] of [[-0.3, -0.24], [-0.14, -0.24]]) {
    k.box([x, 1, z, 0, 0.5], 0.55, 0.45, 0.4, METAL, WHITE);
    k.box([x, 1, z, 0, 0.97], 0.3, 0.02, 0.3, PLAIN, DARK, 't');
  }
  // washing lines, aerials, a glass roof over the stairs
  k.who = some(3, 0.4);
  k.box([0.34, 1, 0.3, 0, 1.6], 0.035, 1.6, 0.035, METAL, GREY, 'xXzZ');
  k.box([0.34, 1, 0.3, 0, 2.9], 0.75, 0.025, 0.025, METAL, GREY, 'zZt');
  k.box([0.34, 1, 0.3, 0, 2.5], 0.5, 0.025, 0.025, METAL, GREY, 'zZt');
}
/** A low wall round a flat roof: its walls already stand `lift` above it. */
function parapet(k: Kit, plan: readonly (readonly [number, number])[], lift: number, rich: boolean, y = 1, colour = TRIM): void {
  const thick = 0.28;
  const n = plan.length;
  // which way is in: towards the next corners
  const inner = plan.map(([x, z], i): [number, number] => {
    const [[a, b], [c, d]] = [plan[(i + n - 1) % n], plan[(i + 1) % n]];
    const sx = Math.abs(a - x) > Math.abs(c - x) ? a - x : c - x;
    const sz = Math.abs(b - z) > Math.abs(d - z) ? b - z : d - z;
    return [Math.sign(sx) * thick, Math.sign(sz) * thick];
  });
  const edge: [number, number][] = [[colour, 0], [colour, 0], [colour, 0], [colour, 0]];
  plan.forEach(([x, z], i) => {
    const j = (i + 1) % n;
    const [u, w] = plan[j];
    const [p, q] = [inner[i], inner[j]];
    k.fan([[x, y, z, 0, lift], [u, y, w, 0, lift], [u, y, w, q[0], lift, q[1]], [x, y, z, p[0], lift, p[1]]], edge, PLAIN);
    k.fan([[x, y, z, p[0], lift, p[1]], [u, y, w, q[0], lift, q[1]], [u, y, w, q[0], 0, q[1]], [x, y, z, p[0], 0, p[1]]], edge, PLAIN);
    if (!rich) return;
    // a ledge outside, for the shade under it
    const o = ([a, b]: [number, number], up: number, k_ = 0.9): [number, number, number] => [-a * k_, lift - up, -b * k_];
    k.fan([[x, y, z, ...o(p, 0.34)], [u, y, w, ...o(q, 0.34)], [u, y, w, ...o(q, 0)], [x, y, z, ...o(p, 0)]], edge, PLAIN);
    k.fan([[x, y, z, ...o(p, 0)], [u, y, w, ...o(q, 0)], [u, y, w, ...o(q, 0, 0)], [x, y, z, ...o(p, 0, 0)]], edge, PLAIN);
    k.fan([[x, y, z, ...o(p, 0.34, 0)], [u, y, w, ...o(q, 0.34, 0)], [u, y, w, ...o(q, 0.34)], [x, y, z, ...o(p, 0.34)]], edge, PLAIN);
  });
}
const lid = (k: Kit, plan: readonly (readonly [number, number])[], y = 1): void => k.fan(plan.map(([x, z]): Corner => [x, y, z]), plan.map(([x, z]) => [x, z] as const), 8);

/** A house with a flat roof; `step`: its top floor is smaller and leaves a terrace. */
function flat(style: CityStyle, rich: boolean, step: boolean): BufferGeometry {
  const k = new Kit();
  walls(k, ROUND, 0, 1, 0.9);
  lid(k, ROUND);
  parapet(k, ROUND, 0.9, rich);
  if (step) {
    // one floor more on part of the roof
    const [x0, x1, z0, z1] = [-0.5, 0.18, 0.36, -0.5];
    const plan = [[x0 + 0.04, z0], [x1, z0], [x1, z1 + 0.04], [x0 + 0.04, z1 + 0.04]] as const;
    plan.forEach(([x, z], i) => {
      const [u, w] = plan[(i + 1) % 4];
      const part = Math.max(Math.abs(u - x), Math.abs(w - z));
      k.fan([[x, 1, z], [u, 1, w], [u, 1, w, 0, 3.1], [x, 1, z, 0, 3.1]], [[0, part], [1, part], [1, part], [0, part]], 0);
    });
    k.box([-0.14, 1, -0.05, 0, 3.15], 0.45, 0.1, 5.1, PLAIN, GREY, 'xXzZt', 0.33);
  }
  if (!step) rooftop(k, style, rich);
  if (!rich) return k.geometry();
  porch(k, style);
  k.who = some(4, 0.25 + 0.75 * style.balconies);
  balconies(k, 0.2, style.long ? 0.28 : 0.2, 1, [1, 2, 3, 4, 5]);
  k.who = some(8, 0.15 + 0.6 * style.balconies);
  balconies(k, -0.2, 0.18, -1, [1, 2, 3, 4, 5]);
  coolers(k, style);
  return k.geometry();
}

/** Blocks of flats and offices: notched corners, a lower part that sticks out, things on the roof; `split`: the upper part steps back. */
function high(style: CityStyle, rich: boolean, split: boolean): BufferGeometry {
  const k = new Kit();
  const notched = (h: number, c: number): [number, number][] => [[-h + c, h], [h - c, h], [h - c, h - c], [h, h - c], [h, -h + c], [h - c, -h + c], [h - c, -h], [-h + c, -h], [-h + c, -h + c], [-h, -h + c], [-h, h - c], [-h + c, h - c]];
  const low = notched(0.5, split ? 0.07 : 0.12);
  const cut = split ? 0.62 : 1;
  walls(k, low, 0, cut, 1.1);
  const roof = (plan: [number, number][], y: number, h: number, c: number): void => {
    // two strips cover a notched plan
    k.fan([[-h + c, y, h], [h - c, y, h], [h - c, y, -h], [-h + c, y, -h]], uv4, 8);
    for (const s of [1, -1]) k.fan([[(h - c) * s, y, (h - c) * s], [h * s, y, (h - c) * s], [h * s, y, (-h + c) * s], [(h - c) * s, y, (-h + c) * s]], uv4, 8);
    parapet(k, plan, 1.1, false, y, TRIM);
  };
  roof(low, cut, 0.5, split ? 0.07 : 0.12);
  if (split) {
    const up = notched(0.38, 0.09);
    walls(k, up, cut, 1, 1.1);
    roof(up, 1, 0.38, 0.09);
  }
  // machines, and the head of the lifts
  k.box([0.02, 1, 0.02, 0, 2.1], 2, 2.1, 3.2, PLAIN, GREY, 'xXzZt', 0.1);
  if (!rich) return k.geometry();
  k.box([0.02, 1, 0.02, 1, 4.9], 1.6, 0.7, 1.6, PLAIN, WHITE);
  for (const x of [-0.25, -0.17]) {
    k.box([x, 1, -0.14, 0, 1], 1.1, 1, 1.5, METAL, WHITE);
    k.box([x, 1, -0.14, 0, 2.02], 0.75, 0.02, 0.75, PLAIN, DARK, 't');
  }
  k.box([-0.22, 1, 0.16, 0, 0.35], 2.4, 0.35, 0.3, METAL, GREY);
  k.who = some(3, 0.4);
  k.box([0.02, 1, 0.02, 1, 10], 0.12, 5, 0.12, METAL, GREY, 'xXzZ');
  // the ground floor sticks out
  k.who = some(1, 0.75);
  for (const s of [1, -1]) {
    k.box([0, 10, 0.5 * s, 0, 4.1, 0.9 * s], 0.6, 0.28, 0.95, PLAIN, TRIM, s > 0 ? 'xXztb' : 'xXZtb', 0.4);
    for (const x of [-0.36, -0.12, 0.12, 0.36]) k.box([x, 10, 0.5 * s, 0, 1.9, 1.5 * s], 0.2, 1.95, 0.2, PLAIN, TRIM, 'xXzZ');
  }
  // flats have balconies, offices have fins
  k.who = split ? LOW : NOT_GLASS;
  const floors = Array.from({ length: 24 }, (_, i) => i + 2);
  for (const s of [1, -1] as const) balconies(k, 0.2 * s, 0.13, s, split ? floors.slice(0, 12) : floors, 1.3);
  k.who = ONLY_GLASS;
  const c = split ? 0.07 : 0.12;
  for (const s of [1, -1]) for (let i = 0; i < 6; i++) {
    const x = (i / 5 - 0.5) * 2 * (0.5 - c);
    const fin = (a: Corner, b: Corner, top: readonly [Corner, Corner]): void => k.fan([a, b, top[1], top[0]], [[GREY, 0], [GREY, 0], [GREY, 0], [GREY, 0]], METAL);
    const [w, d] = [0.09, 0.42];
    const at = (dx: number, dz: number, y: number): Corner => [x, y, 0.5 * s, dx, y ? 1.1 : 0, dz * s];
    fin(at(-w * s, d, 0), at(w * s, d, 0), [at(-w * s, d, cut), at(w * s, d, cut)]);
    fin(at(w * s, d, 0), at(w * s, 0, 0), [at(w * s, d, cut), at(w * s, 0, cut)]);
    fin(at(-w * s, 0, 0), at(-w * s, d, 0), [at(-w * s, 0, cut), at(-w * s, d, cut)]);
  }
  return k.geometry();
}

/** The houses, by number: gabled, gabled with a wing, hipped, flat, flat with a terrace, high, high and stepped. */
export const HOUSE_KINDS = 7;
export function houseShapes(style: CityStyle, rich: boolean): BufferGeometry[] {
  return [gabled(style, rich, false), gabled(style, rich, true), hipped(style, rich), flat(style, rich, false), flat(style, rich, true), high(style, rich, false), high(style, rich, true)];
}

/** Puts a corner where it belongs; needs the corner, aFace, aPaint, iPlace, iSize and iWall. `town_` gives metres from the middle of the foot, turned. */
export const TOWN_GLSL = /* glsl */ `
vec3 town_(vec3 corner, vec4 face, vec4 more, float grown) {
  bool leaves = face.w > 80.0 && face.w < 110.0 || face.w > 117.5;
  vec3 p = vec3(corner.x * iSize.x, (min(corner.y, 1.0) * iSize.y + max(corner.y - 1.0, 0.0) * iSize.w), corner.z * iSize.z);
  if (!leaves) {
    float who = floor(more.a * 255.0 + 0.5), id = floor(who / 16.0), share = who - 16.0 * id;
    // 2: glass; 6: a front of its own, of which 1 has fins, and 3 and 6 have balconies
    float walls_ = floor(iRoof.a * 255.0 + 0.5);
    float glass = walls_ == 22.0 ? 1.0 : walls_ == 54.0 || walls_ == 102.0 ? 0.0 : mod(walls_, 16.0) < 5.5 ? step(1.5, walls_) * step(walls_, 2.5) : -1.0;
    bool there = who > 254.5 || (id > 14.5 ? glass > 0.5 : id > 12.5 ? abs(glass) < 0.5 : fract(iWall.a * (11.7 + 3.1 * id) + id * 0.618) * 15.0 < share);
    if (corner.y > 9.5) {
      p.y = (corner.y - 10.0) * 3.2;
      there = there && (corner.y < 10.5 || p.y + 2.6 < iSize.y * (id > 12.5 && id < 13.5 ? 0.62 : 1.0));
    }
    if (!there) return vec3(0.0, -6.0, 0.0);
    p += (floor(more.rgb * 255.0 + 0.5) - 128.0) / 20.0;
    if (corner.y < 0.001 && mod(face.w, 16.0) < 0.5) p.y -= 2.5; // walls go on into the slope
  }
  p.y = p.y * grown - 6.0 * (1.0 - step(0.001, grown));
  p.xz = mat2(cos(iPlace.w), -sin(iPlace.w), sin(iPlace.w), cos(iPlace.w)) * p.xz;
  return p;
}
`;
