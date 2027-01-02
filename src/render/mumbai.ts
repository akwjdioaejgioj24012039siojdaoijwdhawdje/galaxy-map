import { Vector3 } from 'three';
import type { Solid } from '../data/places';
import type { Bricks } from './cityMesh';
import { beam, box, frame, round } from './monuments';

/** The harbour front of Mumbai: the Gateway of India and the Taj Mahal Palace hotel behind it. Outlines from the map, arches and domes after photographs. */

type RGB = readonly number[];
type At = (along: number, up: number, side: number) => Vector3;
const BASALT: RGB = [190, 156, 110];
const tone = (c: RGB, k: number): RGB => c.map((v) => Math.min(255, v * k));
const MIDDLE = { x: -14, z: 4, turn: Math.atan2(-18, 22) };

/** A wall from `a0` to `a1` with pointed openings in it that you can look and fly through. */
export function pierced(b: Bricks, at: At, a0: number, a1: number, top: number, d0: number, d1: number, holes: readonly (readonly [mid: number, half: number, spring: number, tip: number])[], colour: RGB): void {
  const stone = (k = 1): void => void ([b.kind, b.mat, b.colour] = [1, 0, tone(colour, k)]);
  let from = a0;
  for (const [mid, half, spring, tip] of holes) {
    stone();
    box(b, at, from, mid - half, 0, top, d0, d1);
    // two arcs that meet in a point
    const N = 8;
    const curve = (t: number): number => spring + (tip - spring) * Math.pow(1 - Math.abs(t) ** 2.1, 0.62);
    for (let i = 0; i < 2 * N; i++) {
      const [t0, t1] = [i / N - 1, (i + 1) / N - 1];
      const [x0, x1, y0, y1] = [mid + t0 * half, mid + t1 * half, curve(t0), curve(t1)];
      const wall = (d: number, out: boolean): void => {
        const ps = [at(x0, y0, d), at(x1, y1, d), at(x1, top, d), at(x0, top, d)];
        const uv: [number, number][] = [[x0, y0], [x1, y1], [x1, top], [x0, top]];
        b.fan(out ? ps : ps.reverse(), out ? uv : uv.reverse());
      };
      stone();
      wall(d1, true);
      wall(d0, false);
      stone(0.8);
      b.fan([at(x0, y0, d0), at(x1, y1, d0), at(x1, y1, d1), at(x0, y0, d1)], [[x0, 0], [x1, 0], [x1, d1 - d0], [x0, d1 - d0]]);
      // a moulding round the arch
      b.small(0, tone(colour, 1.12));
      for (const [d, e] of [[d1, 0.14], [d0, -0.14]]) beam(b, at(x0, y0 + 0.3, d + e), at(x1, y1 + 0.3, d + e), 0.34, 0.5);
    }
    stone();
    b.fan([at(mid - half, top, d1), at(mid + half, top, d1), at(mid + half, top, d0), at(mid - half, top, d0)], [[0, 0], [1, 0], [1, 1], [0, 1]]);
    for (const s of [-1, 1]) {
      const x = mid + s * half;
      b.fan(s < 0 ? [at(x, 0, d1), at(x, 0, d0), at(x, spring, d0), at(x, spring, d1)] : [at(x, 0, d0), at(x, 0, d1), at(x, spring, d1), at(x, spring, d0)], [[0, 0], [d1 - d0, 0], [d1 - d0, spring], [0, spring]]);
    }
    from = mid + half;
  }
  stone();
  box(b, at, from, a1, 0, top, d0, d1);
}

/** A small pavilion of columns under a dome, as they stand on Indian roofs. */
export function chhatri(b: Bricks, p: Vector3, r: number, colour: RGB): void {
  b.small(0, tone(colour, 1.06));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * 2 * Math.PI;
    round(b, p.x + Math.cos(a) * r * 0.82, p.y, p.z + Math.sin(a) * r * 0.82, [[r * 0.12, 0], [r * 0.1, r * 1.3]], 6);
  }
  round(b, p.x, p.y, p.z, [[r, -0.2], [r, 0.12], [0.02, 0.14]], 12);
  round(b, p.x, p.y + r * 1.3, p.z, [[r * 0.8, 0], [r * 1.28, 0.05], [r * 1.05, 0.34], [r * 0.9, 0.4], [r * 0.94, r * 0.45], [r * 0.8, r * 0.85], [r * 0.45, r * 1.2], [r * 0.1, r * 1.4], [0.05, r * 1.85]], 14);
}

/** What you bump into is the older, simpler gate of landmarks.ts. */
export function gateway(b: Bricks, y: number): void {
  const at = frame(MIDDLE.x, y, MIDDLE.z, MIDDLE.turn);
  const side = (d: number): At => (a, u, e) => at(d + e, u, -a); // a wall along the other way
  // the great arch in the middle, open to all four sides
  for (const [d0, d1] of [[-8, -5], [5, 8]]) pierced(b, at, -11, 11, 24, d0, d1, [[0, 5.2, 10.5, 18]], BASALT);
  for (const d of [-9.6, 9.6]) pierced(b, side(d), -5, 5, 24, -1.4, 1.4, [[0, 2.9, 7.5, 12.5]], BASALT);
  // lattice over the small doors, niches beside the big ones
  for (const s of [-1, 1]) for (const e of [-1, 1]) for (const [u0, u1] of [[3, 8.4], [11, 16.4]]) {
    b.small(0, [66, 54, 42]);
    box(b, at, s * 7.6 - 0.95, s * 7.6 + 0.95, u0, u1, Math.min(e * 7.9, e * 8.06), Math.max(e * 7.9, e * 8.06));
    b.small(0, tone(BASALT, 1.1));
    for (const a of [-1.15, 1.15]) box(b, at, s * 7.6 + a - 0.14, s * 7.6 + a + 0.14, u0 - 0.2, u1 + 0.2, e > 0 ? 8 : -8.3, e > 0 ? 8.3 : -8);
    for (const u of [u0 - 0.35, u1]) box(b, at, s * 7.6 - 1.4, s * 7.6 + 1.4, u, u + 0.35, e > 0 ? 8 : -8.5, e > 0 ? 8.5 : -8);
  }
  // the roof, its cornice and its parapet
  const rim = (h: number, a: number, d: number, u: number): void => {
    b.small(0, tone(BASALT, 1.12));
    box(b, at, -a, a, u, u + h, -d, d);
  };
  rim(0.5, 11.9, 8.9, 19.6);
  rim(0.7, 12.3, 9.3, 23.6);
  [b.kind, b.mat, b.colour] = [1, 0, BASALT];
  box(b, at, -11.2, 11.2, 24.3, 25.6, -8.2, 8.2);
  const mid = at(0, 24.8, 0);
  b.small(0, tone(BASALT, 0.94));
  round(b, mid.x, mid.y, mid.z, [[6.6, 0], [6.6, 1.2], [5.8, 1.6], [4.6, 3.4], [2.4, 4.7], [0.05, 5.2]], 22);
  // four turrets on its corners
  for (const a of [-10.6, 10.6]) for (const d of [-7.8, 7.8]) {
    const p = at(a, 0, d);
    [b.kind, b.mat, b.colour] = [1, 0, tone(BASALT, 1.02)];
    round(b, p.x, y, p.z, [[2.3, 0], [2.3, 1.4], [2, 1.6], [2, 25.8]], 8, 1.5);
    b.small(0, tone(BASALT, 1.12));
    for (const u of [9.4, 19.4, 25.6]) round(b, p.x, y + u, p.z, [[2, 0], [2.5, 0.3], [2.5, 0.65], [2, 0.75]], 8);
    chhatri(b, p.clone().setY(y + 26.4), 1.9, BASALT);
  }
  // lower halls to both sides, three arches each
  const wing: [number, number, number, number][] = [[-3.5, 1.3, 5.2, 8.2], [0, 1.45, 5.4, 8.8], [3.5, 1.3, 5.2, 8.2]];
  for (const s of [-1, 1]) {
    const c: At = (a, u, d) => at(s * 17 + a, u, d);
    for (const [d0, d1] of [[-6.4, -4.8], [4.8, 6.4]]) pierced(b, c, -5.6, 5.6, 13.4, d0, d1, wing, BASALT);
    pierced(b, side(s * 21.8), -4.8, 4.8, 13.4, -0.8, 0.8, [[0, 2.2, 5.6, 9.4]], BASALT);
    b.small(0, tone(BASALT, 1.12));
    box(b, c, -6.1, 6.1, 12.7, 13.3, -7, 7);
    [b.kind, b.mat, b.colour] = [1, 0, BASALT];
    box(b, c, -5.7, 5.7, 13.3, 14.9, -6.5, 6.5);
    for (const d of [-5.6, 5.6]) chhatri(b, c(s * 4.8, 15, d), 1.05, BASALT);
  }
  // steps down to the square
  b.small(0, [164, 142, 112]);
  box(b, at, -24, 24, -3, 0.3, -10.5, 10.5);
  box(b, at, -25, 25, -3, 0.12, -11.5, 11.5);
}

/** The hotel: grey stone with red domes, and the tower of 1973 next to it. */
export function palaceParts(solids: readonly Solid[]): Solid[] {
  const s = solids.find((o) => o.rings[0].length === 32 && o.top === 76);
  if (!s) return [];
  Object.assign(s, { top: 31, kind: 1, ink: [182, 168, 146], kin: 0.4 });
  return [{ rings: [new Float32Array([-120.8, -16.5, -112.2, -36.2, -141.8, -49, -150.4, -29.3])], low: 0, top: 76, kind: 2, roof: 0, roofHeight: 0, wall: 0, cover: 0, face: 3, bay: 3.1, ink: [214, 204, 184], kin: 0.4 }];
}
export function palaceRoof(b: Bricks, y: number): void {
  const [p, q] = [new Vector3(-166.2, y + 31, 96), new Vector3(-121.5, y + 31, -6)];
  const way = q.clone().sub(p).normalize();
  const into = new Vector3(way.z, 0, -way.x).multiplyScalar(way.z < 0 ? 1 : -1); // away from the sea
  const spot = (t: number, d: number): Vector3 => p.clone().lerp(q, t).addScaledVector(into, d);
  const red: RGB = [158, 74, 56];
  const dome = (c: Vector3, r: number, drum: number): void => {
    [b.kind, b.mat, b.colour] = [1, 0, [188, 174, 152]];
    round(b, c.x, c.y - 1, c.z, [[r * 1.04, 0], [r * 1.04, drum + 1]], 12, r * 0.52);
    b.small(0, [206, 194, 172]);
    round(b, c.x, c.y + drum - 0.2, c.z, [[r * 1.04, 0], [r * 1.2, 0.3], [r * 1.2, 0.8], [r, 1]], 12);
    b.small(5, red);
    round(b, c.x, c.y + drum + 0.7, c.z, [[r, 0], [r * 1.02, r * 0.35], [r * 0.9, r * 0.75], [r * 0.64, r * 1.1], [r * 0.3, r * 1.34], [r * 0.16, r * 1.42]], 20);
    b.small(0, [206, 194, 172]);
    round(b, c.x, c.y + drum + 0.6 + r * 1.4, c.z, [[r * 0.17, 0], [r * 0.17, r * 0.3], [r * 0.24, r * 0.32], [r * 0.14, r * 0.5], [0.06, r * 0.62], [0.05, r * 1]], 10);
  };
  dome(spot(0.5, 9), 8.6, 11);
  for (const t of [0.04, 0.96]) dome(spot(t, 4.6), 4.2, 5);
  for (const t of [0.34, 0.66]) dome(spot(t, 3.4), 2.6, 4);
  // steep red roofs between the domes
  for (const [t0, t1] of [[0.09, 0.31], [0.37, 0.43], [0.57, 0.63], [0.69, 0.91]]) {
    const at = (t: number, d: number, u: number): Vector3 => spot(t, d).add(new Vector3(0, u, 0));
    const face = (...ps: Vector3[]): void => b.sheet(ps, ps.map((v) => [v.distanceTo(ps[0]), v.y]));
    b.small(5, red);
    const [a, c, e, f] = [at(t0, 1.2, 0), at(t1, 1.2, 0), at(t1 - 0.015, 6, 5.4), at(t0 + 0.015, 6, 5.4)];
    const [g, h] = [at(t1, 10.8, 0), at(t0, 10.8, 0)];
    face(a, c, e, f);
    face(g, h, f, e);
    face(c, g, e);
    face(h, a, f);
  }
}
