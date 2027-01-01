import { ShapeUtils, Vector2, Vector3 } from 'three';
import type { PlaceData, Solid } from '../data/places';
import { type Bricks, middle } from './cityMesh';
import { beam, box, four, frame, loft, round } from './monuments';

/** The Taj Mahal with its garden: the tomb on its terrace, four minarets, the mosque and its twin, the gate. After the plans of Koch and the outlines
 *  in the map, simplified. Metres; the garden lies to the south (+z). */

type RGB = readonly number[];
type At = ReturnType<typeof frame>;
const TOMB = { x: -1.3, z: -3.6 };
const GATE = { x: 9, z: 367.5 };
const MARBLE: RGB = [178, 174, 166];
const SAND: RGB = [150, 84, 62];
const INLAY: RGB = [78, 70, 66];
const tone = (c: RGB, k: number): RGB => c.map((v) => Math.min(255, v * k));

/** The outline of a pointed arch, from the right foot over the tip to the left one. */
function pointed(half: number, foot: number, top: number, n = 8): Vector2[] {
  const spring = foot + (top - foot) * 0.52;
  const side = Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    return new Vector2(half * Math.sqrt(1 - t ** 1.75) * (1 - 0.05 * Math.sin(Math.PI * t)), spring + (top - spring) * t);
  });
  return [new Vector2(half, foot), ...side, ...side.slice(0, n).reverse().map((p) => new Vector2(-p.x, p.y)), new Vector2(-half, foot)];
}

interface Look { wall: RGB; line: RGB; deep: RGB }
const WHITE: Look = { wall: MARBLE, line: INLAY, deep: [52, 48, 50] };
const RED: Look = { wall: SAND, line: [214, 206, 194], deep: [44, 30, 26] };

/** A wall panel `wide` by `high` (from `base` up) that stands out from the wall by `out`, with a vaulted niche `deep` m into it. `at`: along, up, out of the wall. */
function iwan(b: Bricks, at: At, base: number, wide: number, high: number, half: number, top: number, out: number, deep: number, look: Look, rooms: 0 | 1 | 2): void {
  const w = wide / 2;
  const flat = (ps: readonly Vector2[], d: number): void => b.fan(ps.map((p) => at(p.x, p.y, d)), ps.map((p) => [p.x, p.y]));
  const rect = (u0: number, u1: number, v0: number, v1: number, d: number): void => flat([new Vector2(u0, v0), new Vector2(u1, v0), new Vector2(u1, v1), new Vector2(u0, v1)], d);
  const hole = pointed(half, base, top);
  const outer = [new Vector2(-w, base), new Vector2(w, base), new Vector2(w, base + high), new Vector2(-w, base + high)];
  // the outline goes round the niche, so that the panel stays in one piece also where the niche starts at its foot
  const ps = [outer[3], outer[0], hole[hole.length - 1], ...[...hole].reverse().slice(1, -1), hole[0], outer[1], outer[2]];
  b.small(0, look.wall);
  for (const t of ShapeUtils.triangulateShape(ps, [])) {
    const [p, q, r] = t.map((i) => ps[i]);
    flat((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x) > 0 ? [p, q, r] : [p, r, q], out);
  }
  if (out > 0) for (const [p, q] of [[outer[1], outer[2]], [outer[2], outer[3]], [outer[3], outer[0]]]) b.fan([at(p.x, p.y, out), at(p.x, p.y, -0.1), at(q.x, q.y, -0.1), at(q.x, q.y, out)], [[0, 0], [out, 0], [out, 9], [0, 9]]);
  // the vault narrows toward the back wall, as a half dome does
  const back = (p: Vector2): Vector2 => new Vector2(p.x * 0.72, base + (p.y - base) * 0.86);
  b.colour = tone(look.wall, 0.86);
  for (let i = 0; i + 1 < hole.length; i++) {
    const [p, q] = [hole[i], hole[i + 1]];
    const [s, t] = [back(p), back(q)];
    b.fan([at(q.x, q.y, out), at(t.x, t.y, out - deep), at(s.x, s.y, out - deep), at(p.x, p.y, out)], [[0, 0], [deep, 0], [deep, 1], [0, 1]]);
  }
  b.colour = tone(look.wall, 0.74);
  flat(hole.map(back), out - deep);
  const floor = rooms > 1 ? [[0.02, 0.44], [0.54, 0.84]] : rooms ? [[0.02, 0.58]] : [];
  const tall = (top - base) * 0.86;
  for (const [lo, hi] of floor) {
    const [f, g] = [base + tall * lo, base + tall * hi];
    const d = out - deep;
    b.small(0, tone(look.wall, 0.95));
    flat(pointed(half * 0.42, f, g + tall * 0.03), d + 0.04);
    b.colour = look.deep;
    flat(pointed(half * 0.3, f, g), d + 0.08);
    if (rooms < 2) continue;
    // a stone lattice in the opening, and a ledge over the door
    b.colour = tone(look.wall, 0.66);
    for (let i = -2; i <= 2; i++) rect(i * half * 0.1 - 0.07, i * half * 0.1 + 0.07, f, g - (Math.abs(i) + 1) * (g - f) * 0.09, d + 0.1);
    for (let v = f + 1.1; v < g - (g - f) * 0.3; v += 1.1) rect(-half * 0.28, half * 0.28, v - 0.06, v + 0.06, d + 0.1);
  }
  if (rooms > 1) {
    b.small(0, tone(look.wall, 0.9));
    box(b, at, -half * 0.7, half * 0.7, base + tall * 0.475, base + tall * 0.5, out - deep, out - deep + 0.5);
  }
  // inlaid lines: round the panel (on the great ones the Quran runs in that band), along the arch, and vines in the corners over it
  b.small(0, look.line);
  const k = Math.min(1, wide / 16);
  const lines = wide > 12 ? [0.5, 1.9] : [0.5];
  const e = out + 0.03;
  for (const i of lines) {
    const t = 0.16 * k + 0.05;
    rect(-w + i * k, -w + i * k + t, base, base + high - i * k, e);
    rect(w - i * k - t, w - i * k, base, base + high - i * k, e);
    rect(-w + i * k, w - i * k, base + high - i * k - t, base + high - i * k, e);
  }
  if (wide > 12) {
    b.colour = tone(look.line, 1.25);
    for (const s of [-1, 1]) for (let v = base + 0.6; v < base + high - 2.4; v += 1.15) rect(s * (w - 1.2) - 0.24, s * (w - 1.2) + 0.24, v, v + 0.72, e);
    for (let u = -w + 2.2; u < w - 2.2; u += 1.15) rect(u, u + 0.72, base + high - 1.45, base + high - 0.97, e);
  }
  b.colour = tone(look.line, 1.1);
  const wider = pointed(half * 1.07, base, top + half * 0.07);
  for (let i = 1; i + 2 < hole.length; i++) {
    const [p, q] = [wider[i], wider[i + 1]];
    const n = new Vector2(p.x, p.y - base).normalize().multiplyScalar(0.14 * k + 0.05);
    flat([p, p.clone().add(n), q.clone().add(n), q], e);
  }
  for (const s of [-1, 1]) {
    const [u, v] = [s * half * 0.78, top - half * 0.06];
    for (const [du, dv, r] of [[0, 0, 0.17], [0.16, -0.24, 0.1], [-0.3, 0.1, 0.1], [0.12, 0.16, 0.07]]) {
      const [cu, cv, cr] = [u + s * du * half, v + dv * half, r * half];
      flat(Array.from({ length: 8 }, (_, i) => new Vector2(cu + Math.cos((i / 8) * 6.2832) * cr, cv + Math.sin((i / 8) * 6.2832) * cr)), e);
    }
  }
}

/** A flat wall, left open where something with a niche stands before it. Openings: [from, to] along and up. */
function wall(b: Bricks, at: At, u0: number, u1: number, v0: number, v1: number, open: readonly (readonly [number, number, number, number])[]): void {
  const cuts = (lo: number, hi: number, more: number[]): number[] => [...new Set([lo, ...more.filter((c) => c > lo && c < hi), hi])].sort((p, q) => p - q);
  const [us, vs] = [cuts(u0, u1, open.flatMap((o) => [o[0], o[1]])), cuts(v0, v1, open.flatMap((o) => [o[2], o[3]]))];
  for (let i = 0; i + 1 < us.length; i++) for (let j = 0; j + 1 < vs.length; j++) {
    const [u, v] = [(us[i] + us[i + 1]) / 2, (vs[j] + vs[j + 1]) / 2];
    if (open.some((o) => u > o[0] && u < o[1] && v > o[2] && v < o[3])) continue;
    const ps: [number, number][] = [[us[i], vs[j]], [us[i + 1], vs[j]], [us[i + 1], vs[j + 1]], [us[i], vs[j + 1]]];
    b.fan(ps.map(([p, q]) => at(p, q, 0)), ps);
  }
}
/** What a niche panel leaves open behind it. */
const behind = (u: number, wide: number, v: number, high: number): [number, number, number, number] => [u - wide / 2 + 0.05, u + wide / 2 - 0.05, v - 0.01, v + high - 0.05];

/** A dome that swells a little over its drum, with a lotus and a finial. `r`: of the drum; from the foot of the drum to the tip. */
function onion(b: Bricks, p: Vector3, r: number, drum: number, high: number, colour: RGB, sides: number): void {
  b.small(0, colour);
  const q = (k: number, t: number): [number, number] => [r * k, drum + high * t];
  round(b, p.x, p.y, p.z, [[r * 0.98, 0], [r * 0.98, drum * 0.92], [r * 1.04, drum * 0.94], [r * 1.04, drum], q(1, 0.01), q(1.07, 0.1), q(1.11, 0.2), q(1.1, 0.31), q(1.03, 0.43), q(0.9, 0.55), q(0.72, 0.67), q(0.51, 0.78), q(0.3, 0.87), q(0.14, 0.94), q(0.07, 0.97)], sides);
  b.colour = tone(colour, 0.9);
  round(b, p.x, p.y, p.z, [q(0.24, 0.895), q(0.3, 0.92), q(0.16, 0.95), q(0.09, 1)], Math.min(sides, 16));
  b.small(1, [176, 138, 62]);
  round(b, p.x, p.y, p.z, [q(0.05, 0.99), q(0.03, 1.04), q(0.08, 1.07), q(0.03, 1.1), q(0.055, 1.14), q(0.02, 1.17), q(0.01, 1.3)], 8);
}

/** A pavilion of eight columns under a dome, `r` to the columns. */
function pavilion(b: Bricks, p: Vector3, r: number, high: number, colour: RGB, dome = colour): void {
  b.small(0, colour);
  round(b, p.x, p.y, p.z, [[r * 1.18, -0.4], [r * 1.18, 0.3], [0.02, 0.32]], 8);
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) / 8) * 2 * Math.PI;
    round(b, p.x + Math.cos(a) * r, p.y + 0.3, p.z + Math.sin(a) * r, [[r * 0.13, 0], [r * 0.09, 0.4], [r * 0.09, high * 0.8], [r * 0.2, high]], 6);
  }
  round(b, p.x, p.y + high, p.z, [[r * 0.85, 0], [r * 1.12, 0.2], [r * 1.5, 0.1], [r * 1.52, 0.25], [r * 1.05, 0.9]], 16);
  onion(b, new Vector3(p.x, p.y + high + 0.6, p.z), r * 0.98, r * 0.35, r * 1.55, dome, 20);
}

/** A square with its corners cut off: eight points the way `loft` wants them. */
const chamfered = (at: At, h: number, c: number, u: number): Vector3[] => ([[-h + c, -h], [h - c, -h], [h, -h + c], [h, h - c], [h - c, h], [-h + c, h], [-h, h - c], [-h, -h + c]] as const).map(([a, d]) => at(a, u, d));

function tomb(b: Bricks, y: number): void {
  const at = frame(TOMB.x, y, TOMB.z, 0);
  const side = (k: number): At => {
    const a = (k * Math.PI) / 4;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    return (u, v, out) => at(c * out + s * u, v, s * out - c * u);
  };
  const shell = (at0: At, d: number): At => (u, v, out) => at0(u, v, d + out);
  // --- the marble terrace, with blind arches all along it ---
  const H = 47.6;
  b.small(0, MARBLE);
  loft(b, four(at, -H, H, -H, H, -2), four(at, -H, H, -H, H, 5.4));
  b.small(0, tone(MARBLE, 0.93));
  b.fan(four(at, -H, H, -H, H, 5.4).reverse(), [[0, 0], [H, 0], [H, H], [0, H]]);
  for (let k = 0; k < 8; k += 2) {
    const s = shell(side(k), H);
    b.small(0, MARBLE);
    box(b, s, -H, H, 4.9, 5.9, -0.25, 0.25);
    for (let u = -H + 3.2; u <= H - 3.1; u += 4.15) iwan(b, (a, v, o) => s(a + u, v, o), 0, 3.9, 4.8, 1.25, 3.9, 0.3, 0.26, WHITE, 0);
  }
  // dark stars of stone in the paving
  b.small(0, tone(SAND, 1.1));
  for (let i = -5; i <= 5; i++) for (let j = -5; j <= 5; j++) if (Math.max(Math.abs(i), Math.abs(j)) > 3) {
    const [a, d] = [i * 8.4, j * 8.4];
    b.fan([at(a - 1.5, 5.43, d), at(a, 5.43, d + 1.5), at(a + 1.5, 5.43, d), at(a, 5.43, d - 1.5)], [[0, 0], [2, 0], [2, 2], [0, 2]]);
  }
  // --- the tomb: a great niche on each side, two rows of small ones beside it and on the cut corners ---
  const [h, cut] = [28.4, 8.4];
  b.small(0, MARBLE);
  loft(b, chamfered(at, h + 0.5, cut, 5.4), chamfered(at, h + 0.5, cut, 6.5));
  loft(b, chamfered(at, h + 0.5, cut, 6.5), chamfered(at, h - 0.1, cut, 6.62));
  loft(b, chamfered(at, h - 0.1, cut, 26.5), chamfered(at, h + 0.45, cut, 26.62));
  b.fan(chamfered(at, h + 0.05, cut, 27.3), chamfered(at, h, cut, 0).map((p) => [p.x, p.z]));
  loft(b, chamfered(at, h + 0.45, cut, 26.6), chamfered(at, h + 0.45, cut, 27.1));
  loft(b, chamfered(at, h + 0.15, cut, 27.1), chamfered(at, h + 0.15, cut, 28.3));
  b.small(0, tone(MARBLE, 0.95));
  b.fan(chamfered(at, h + 0.1, cut, 27.5).reverse(), chamfered(at, h, cut, 0).map((p) => [p.x, p.z]));
  b.small(0, INLAY);
  const ring = (d: number, v0: number, v1: number): void => loft(b, chamfered(at, h + d, cut, v0), chamfered(at, h + d, cut, v1));
  ring(0.2, 27.55, 27.7);
  const corner = (h - cut / 2) * Math.SQRT2;
  for (let k = 0; k < 8; k++) {
    if (k % 2) {
      const s = shell(side(k), corner);
      b.small(0, MARBLE);
      const w = cut / Math.SQRT2;
      wall(b, s, -w, w, 6.6, 26.6, [behind(0, 9.6, 6.7, 10), behind(0, 9.6, 16.8, 9.7)]);
      for (const [v, t] of [[6.7, 10], [16.8, 9.7]]) iwan(b, s, v, 9.6, t, 3.1, v + t - 1.9, 0.12, 2.1, WHITE, 1);
      continue;
    }
    const s = shell(side(k), h);
    b.small(0, MARBLE);
    wall(b, s, cut - h, h - cut, 6.6, 26.6, [behind(0, 20.4, 5.4, 27.4), ...[-15.1, 15.1].flatMap((u) => [behind(u, 9, 6.7, 10), behind(u, 9, 16.8, 9.7)])]);
    iwan(b, s, 5.4, 20.4, 27.4, 7.1, 27.4, 1.5, 5.6, WHITE, 2);
    for (const e of [-1, 1]) for (const [v, t] of [[6.7, 10], [16.8, 9.7]]) iwan(b, (u, w, o) => s(u + e * 15.1, w, o), v, 9, t, 3, v + t - 1.9, 0.12, 2.1, WHITE, 1);
    // the back of the front that rises over the roof, and the row of little leaves on it
    b.small(0, MARBLE);
    box(b, s, -10.2, 10.2, 27.6, 32.8, -2.2, 0.2);
    for (let u = -9.6; u <= 9.7; u += 1.2) box(b, s, u - 0.4, u + 0.4, 32.8, 33.5, 1.0, 1.4);
    // thin towers at its edges and at the corners of the tomb
    for (const [u, d, top] of [[-10.5, 1.2, 35.4], [10.5, 1.2, 35.4], [-h + cut, 0.1, 30.4], [h - cut, 0.1, 30.4]]) {
      const p = s(u, 0, d);
      b.small(0, tone(MARBLE, 0.97));
      round(b, p.x, y, p.z, [[0.62, 5.4], [0.5, 6.4], [0.5, top - 1.4], [0.8, top - 1], [0.45, top - 0.6], [0.66, top + 0.2], [0.3, top + 0.9], [0.06, top + 1.9]], 8);
      b.small(0, tone(INLAY, 1.3));
      for (let v = 8; v < top - 2; v += 1.5) round(b, p.x, y + v, p.z, [[0.53, 0], [0.53, 0.16]], 8);
    }
  }
  // --- the great dome on its drum, and four pavilions round it ---
  const mid = at(0, 27.4, 0);
  onion(b, mid, 13.1, 11.6, 24.2, tone(MARBLE, 1.02), 56);
  b.small(0, INLAY);
  for (const [v, w] of [[9.4, 0.22], [10.5, 0.22], [1.6, 0.16]]) round(b, mid.x, mid.y + v, mid.z, [[12.87, 0], [12.87, w]], 56);
  b.small(0, tone(INLAY, 1.35));
  for (let i = 0; i < 56; i++) {
    const a = (i / 56) * Math.PI * 2;
    const p = new Vector3(mid.x + Math.cos(a) * 12.86, mid.y + 9.72, mid.z + Math.sin(a) * 12.86);
    beam(b, p, p.clone().setY(p.y + 0.66), 0.5, 0.08);
  }
  for (const a of [-1, 1]) for (const d of [-1, 1]) pavilion(b, at(a * 17, 28.1, d * 17), 3.7, 5.4, MARBLE);
}

/** Two flights of steps up the south wall of the terrace, which meet in the middle. */
const STAIRS = { z: TOMB.z + 47.9, deep: 3, run: 0.42, n: 18, rise: 5.4 / 18, mid: 2.5 };
function stairs(b: Bricks, y: number): Solid[] {
  const at = frame(TOMB.x, y, STAIRS.z, 0);
  const solids: Solid[] = [];
  const { deep, run, n, rise, mid } = STAIRS;
  b.small(0, tone(MARBLE, 0.95));
  box(b, at, -mid, mid, 0, 5.4, 0, deep);
  solids.push(plain(TOMB.x, STAIRS.z + deep / 2, mid, deep / 2, 5.4));
  for (const s of [-1, 1]) for (let i = 0; i < n - 1; i++) {
    const [a, top] = [mid + i * run, 5.4 - (i + 1) * rise];
    box(b, at, Math.min(s * a, s * (a + run)), Math.max(s * a, s * (a + run)), 0, top, 0, deep);
    solids.push(plain(TOMB.x + s * (a + run / 2), STAIRS.z + deep / 2, run / 2, deep / 2, top));
  }
  return solids;
}

function minaret(b: Bricks, x: number, y: number, z: number): void {
  const r = (v: number): number => 3 - ((v - 5) / 32) * 0.95;
  b.small(0, MARBLE);
  round(b, x, y, z, [[4, 0], [4, 5.6], [3.5, 5.9], [3.5, 6.6], [r(6.6), 6.8], [r(37), 37]], 24);
  // rings of dark stone, between white blocks
  b.small(0, tone(INLAY, 1.9));
  for (let v = 8; v < 36; v += 2.2) round(b, x, y + v, z, [[r(v) + 0.03, 0], [r(v) + 0.03, 0.07]], 24);
  for (const v of [14.5, 25, 36.4]) {
    b.small(0, MARBLE);
    round(b, x, y + v, z, [[r(v), -1.5], [r(v) + 0.5, -0.9], [r(v) + 0.9, -0.3], [r(v) + 1.5, 0], [r(v) + 1.5, 1.05], [r(v) + 1.35, 1.05], [r(v) + 1.35, 0.1], [r(v) - 0.1, 0.1]], 24);
  }
  pavilion(b, new Vector3(x, y + 36.8, z), 1.95, 4.1, MARBLE);
}

/** The mosque to the west, and the guest house to the east that only balances it. `way`: toward the tomb. */
function mosque(b: Bricks, x: number, y: number, z: number, way: 1 | -1): void {
  const at: At = (u, v, out) => new Vector3(x + way * out, y + v, z - way * u);
  const [half, deep] = [28, 11];
  b.small(0, SAND);
  box(b, at, -half - 1, half + 1, -3, 1.1, -deep - 1, deep + 1);
  for (const [u0, u1, d0, d1] of [[-half, half, -deep, -deep + 2], [-half, -half + 1, -deep, deep - 0.02], [half - 1, half, -deep, deep - 0.02]]) box(b, at, u0, u1, 1.1, 15.6, d0, d1);
  b.sheet(four(at, -half, half, -deep, deep, 15.58), [[0, 0], [56, 0], [56, 22], [0, 22]]);
  wall(b, (u, v, out) => at(u, v, deep + out), -half, half, 1.1, 15.6, [behind(0, 17, 1.1, 19), ...[-17.8, 17.8].map((u) => behind(u, 15.4, 1.1, 14))]);
  b.small(0, tone(RED.line, 0.9));
  box(b, at, -half - 0.3, half + 0.3, 15.1, 15.5, -deep - 0.3, deep + 0.3);
  const front: At = (u, v, out) => at(u, v, deep + out);
  iwan(b, front, 1.1, 17, 19, 5.8, 16.4, 0.9, 6.5, RED, 2);
  b.small(0, SAND);
  box(b, at, -8.5, 8.5, 16.6, 20.1, deep - 2.4, deep + 0.1);
  for (const s of [-1, 1]) iwan(b, (u, v, o) => front(u + s * 17.8, v, o), 1.1, 15.4, 14, 3.6, 11.6, 0.15, 4, RED, 1);
  const back: At = (u, v, out) => at(-u, v, -deep - out);
  for (const u of [-18, 0, 18]) iwan(b, (a, v, o) => back(a + u, v, o), 1.1, 15, 14, 3.6, 11, 0.6, 0.52, RED, 1);
  for (const [u, r, d] of [[-17.5, 5.6, 2.6], [0, 6.9, 3.4], [17.5, 5.6, 2.6]]) onion(b, at(u, 15.6, -1), r, d, r * 1.65, tone(MARBLE, 0.98), 30);
  for (const u of [-half, half]) for (const d of [-deep, deep]) {
    const p = at(u, 0, d);
    b.small(0, SAND);
    round(b, p.x, y, p.z, [[1.7, 0], [1.5, 1.5], [1.5, 17]], 8);
    pavilion(b, new Vector3(p.x, y + 17.2, p.z), 1.35, 2.6, SAND, MARBLE);
  }
}

/** The towers at the corners of the red terrace. */
function corner(b: Bricks, x: number, y: number, z: number): void {
  b.small(0, SAND);
  round(b, x, y, z, [[7.9, -4], [7.6, 1], [7.4, 1.2], [7.4, 12.6], [8.6, 12.9], [8.6, 13.2], [7.2, 13.4], [0.1, 13.5]], 8);
  for (let k = 0; k < 8; k++) {
    const a = ((k + 0.5) / 8) * Math.PI * 2;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const out = 7.4 * Math.cos(Math.PI / 8);
    for (const [v, t] of [[1.3, 5.4], [7, 5.2]]) iwan(b, (u, h, o) => new Vector3(x + c * (out + o) + s * u, y + h, z + s * (out + o) - c * u), v, 4.8, t, 1.5, v + t - 1, 0.45, 0.38, RED, 1);
  }
  pavilion(b, new Vector3(x, y + 13.5, z), 4.1, 5, SAND, MARBLE);
}

/** The great gate, where the garden first comes into view. */
function gate(b: Bricks, y: number): void {
  const at = frame(GATE.x, y, GATE.z, 0);
  const [w, d] = [20.5, 15];
  b.small(0, SAND);
  box(b, at, -w, w, -3, 0, -d, d);
  for (const s of [-1, 1]) box(b, at, Math.min(s * w, s * (w - 1)), Math.max(s * w, s * (w - 1)), 0, 22.6, -d, d);
  b.fan(four(at, -w, w, -d, d, 22.59).reverse(), [[0, 0], [41, 0], [41, 30], [0, 30]]);
  b.small(0, RED.line);
  box(b, at, -w - 0.25, w + 0.25, 22, 22.4, -d - 0.25, d + 0.25);
  for (const s of [-1, 1]) {
    const face: At = (u, v, o) => at(s * u, v, s * (d + o));
    b.small(0, SAND);
    wall(b, face, -w + 1, w - 1, 0, 22.6, [behind(0, 21, 0, 27.4)]);
    iwan(b, face, 0, 21, 27.4, 6.2, 21.5, 1.1, 6.5, RED, 2);
    b.small(0, SAND);
    box(b, face, -10.5, 10.5, 22.2, 27.4, -2.5, 0.2);
    for (let i = -5; i <= 5; i++) pavilion(b, face(i * 1.78, 27.6, -0.7), 0.66, 1.25, MARBLE);
    for (const e of [-1, 1]) for (const [v, t] of [[0.4, 10.6], [11.4, 10.2]]) iwan(b, (u, h, o) => face(u + e * 15.6, h, o), v, 8.6, t, 2.5, v + t - 1.6, 0.6, 0.52, RED, 1);
    for (const e of [-7, 7]) iwan(b, (u, h, o) => at(s * (w + o), h, -s * u + e), 0.4, 11, 20, 3.2, 13, 0.6, 0.52, RED, 1);
  }
  for (const a of [-w, w]) for (const e of [-d, d]) {
    const p = at(a, 0, e);
    b.small(0, SAND);
    round(b, p.x, y, p.z, [[2.9, -2], [2.6, 1], [2.6, 26]], 8);
    b.small(0, RED.line);
    for (const v of [7, 14, 21, 25.5]) round(b, p.x, y + v, p.z, [[2.68, 0], [2.68, 0.3]], 8);
    pavilion(b, new Vector3(p.x, y + 26.2, p.z), 2.1, 3.6, SAND, MARBLE);
  }
}

const mine = (s: Solid): boolean => {
  const [x, z] = middle(s.rings[0]);
  // the blue box beside the gate too: nothing like it stands there
  return (s.kind === 1 && Math.hypot(x - TOMB.x, z - TOMB.z) < 90) || (Math.abs(x) > 120 && Math.abs(x) < 157 && Math.abs(z) < 62) || Math.hypot(x - GATE.x, z - GATE.z) < 20 || (s.kind !== 1 && s.top > 6 && Math.abs(x - GATE.x) < 75 && Math.abs(z - GATE.z) < 30);
};
const plain = (x: number, z: number, hx: number, hz: number, top: number): Solid => ({ rings: [new Float32Array([x - hx, z - hz, x + hx, z - hz, x + hx, z + hz, x - hx, z + hz])], low: 0, top, kind: 1, roof: 0, roofHeight: 0, wall: 0, cover: 0 });

/** The land round the tomb is level, the garden too; measured from space it isn't. And the map's own shapes make room. */
export function tajGround(d: PlaceData): void {
  d.solids = d.solids.filter((s) => !mine(s));
  // the long pool lies open between its two rows of cypresses
  const keep: number[] = [];
  for (let i = 0; i < d.trees.length; i += 2) if (!(Math.abs(d.trees[i] - 10) < 21 && d.trees[i + 1] > 50 && d.trees[i + 1] < 350)) keep.push(d.trees[i], d.trees[i + 1]);
  d.trees = new Float32Array(keep);
  const g = d.near;
  const step = (2 * g.half) / (g.n - 1);
  const ease = (a: number, b: number, v: number): number => {
    const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  for (let j = 0; j < g.n; j++) for (let i = 0; i < g.n; i++) {
    const [x, z] = [i * step - g.half, j * step - g.half];
    const k = (1 - ease(160, 215, Math.abs(x - 2))) * ease(-82, -62, z) * (1 - ease(392, 440, z));
    if (k > 0) g.h[j * g.n + i] += (12 - g.h[j * g.n + i]) * k;
  }
}

/** The colours of the ground here that the map has no areas for: [outline, colour]. */
export const TAJ_PLAN: readonly (readonly [readonly number[], string])[] = [
  [[-155, -62, 155, -62, 155, 58, -155, 58], '#8f5f4b'],
  [[-148, 58, 152, 58, 152, 350, -148, 350], '#6d7a3c'],
  // paths: along the middle and across, and the narrower ones
  [[-4, 58, 24, 58, 24, 350, -4, 350], '#a98a72'], [[-148, 190, 152, 190, 152, 219, -148, 219], '#a98a72'],
  [[-75, 58, -71, 58, -71, 350, -75, 350], '#a98a72'], [[86, 58, 90, 58, 90, 350, 86, 350], '#a98a72'],
  [[-148, 125, 152, 125, 152, 128.5, -148, 128.5], '#a98a72'], [[-148, 281, 152, 281, 152, 284.5, -148, 284.5], '#a98a72'],
];

export function taj(b: Bricks, ground: (x: number, z: number) => number): Solid[] {
  const y = ground(TOMB.x, TOMB.z);
  b.seed = 0;
  tomb(b, y);
  for (const a of [-1, 1]) for (const d of [-1, 1]) minaret(b, TOMB.x + a * 47.3, y, TOMB.z + d * 47.3);
  mosque(b, -139.5, y, -2, 1);
  mosque(b, 138.8, y, -3.6, -1);
  for (const [x, z] of [[-145.5, 52.6], [-146.8, -51.2], [147.6, 52], [146.6, -52.4]]) corner(b, x, y, z);
  const g = ground(GATE.x, GATE.z);
  gate(b, g);
  // --- the long pool with its fountains, the marble tank in the middle, and cypresses ---
  const pool = (x0: number, x1: number, z0: number, z1: number): void => {
    const at = frame(0, ground((x0 + x1) / 2, (z0 + z1) / 2), 0, 0);
    b.small(0, [176, 160, 142]);
    for (const [a0, a1, d0, d1] of [[x0 - 1, x0, z0 - 1, z1 + 1], [x1, x1 + 1, z0 - 1, z1 + 1], [x0, x1, z0 - 1, z0], [x0, x1, z1, z1 + 1]]) box(b, at, a0, a1, -0.5, 0.42, d0, d1);
    b.small(2, [40, 78, 88]);
    b.fan(four(at, x0, x1, z0, z1, 0.3).reverse(), [[0, 0], [0.01, 0], [0.01, 0.01], [0, 0.01]]);
    b.small(1, [150, 128, 84]);
    for (let z = z0 + 5; z < z1 - 3; z += 7.5) round(b, (x0 + x1) / 2, at(0, 0.3, 0).y, z, [[0.22, 0], [0.06, 0.25], [0.06, 0.7], [0.14, 0.85], [0.02, 1]], 6);
  };
  pool(7, 13, 66, 186);
  pool(7, 13, 224, 338);
  const t = frame(10, ground(10, 204.5), 204.5, 0);
  b.small(0, MARBLE);
  box(b, t, -13, 13, -0.5, 1.3, -13, 13);
  b.small(2, [40, 78, 88]);
  b.fan(four(t, -8.5, 8.5, -8.5, 8.5, 1.34).reverse(), [[0, 0], [0.01, 0], [0.01, 0.01], [0, 0.01]]);
  for (let z = 64; z < 346; z += 7.4) if (Math.abs(z - 204.5) > 18) for (const s of [-1, 1]) {
    const x = 10 + s * 11.6;
    const k = 0.85 + 0.25 * ((z * 7.13 + s * 3.7) % 1);
    b.small(0, [84, 66, 48]);
    round(b, x, ground(x, z), z, [[0.16, -0.2], [0.14, 0.8]], 5);
    b.small(6, [44, 62, 34]);
    round(b, x, ground(x, z) + 0.4, z, [[0.5, 0], [1.0 * k, 1], [1.05 * k, 2.4], [0.8 * k, 4.2], [0.35 * k, 5.6], [0.03, 6.4 * k]], 9);
  }
  const turned = (x: number, z: number, r: number, n: number, low: number, top: number): Solid => ({ ...plain(x, z, 1, 1, top), low, rings: [new Float32Array(Array.from({ length: 2 * n }, (_, i) => (i % 2 ? z + Math.sin(((i >> 1) / n) * 6.2832) * r : x + Math.cos(((i >> 1) / n) * 6.2832) * r)))] });
  const body = { ...plain(0, 0, 1, 1, 28), rings: [new Float32Array(chamfered(frame(TOMB.x, 0, TOMB.z, 0), 28.9, 8.4, 0).flatMap((p) => [p.x, p.z]))] };
  return [
    ...stairs(b, y), plain(TOMB.x, TOMB.z, 47.6, 47.6, 5.4), body, turned(TOMB.x, TOMB.z, 13.5, 14, 28, 56), turned(TOMB.x, TOMB.z, 7, 10, 56, 64),
    ...[-1, 1].flatMap((a) => [-1, 1].flatMap((d) => [turned(TOMB.x + a * 47.3, TOMB.z + d * 47.3, 3.2, 10, 0, 42), turned(TOMB.x + a * 17, TOMB.z + d * 17, 4.2, 8, 28, 40)])),
    ...[-1, 1].flatMap((a) => [plain(TOMB.x + a * 28.6, TOMB.z, 1.2, 10.2, 32.8), plain(TOMB.x, TOMB.z + a * 28.6, 10.2, 1.2, 32.8)]),
    plain(10, 204.5, 13, 13, 1.3),
    plain(-139.5, -2, 11, 28, 15.6), plain(138.8, -3.6, 11, 28, 15.6), plain(GATE.x, GATE.z, 20.5, 15, 22.6), ...[[-145.5, 52.6], [-146.8, -51.2], [147.6, 52], [146.6, -52.4]].map(([x, z]) => plain(x, z, 6.6, 6.6, 13.5))];
}
