import type { BufferGeometry } from 'three';
import type { RGB } from '../data/ground';
import { beam, block, PITCH } from './saturn';
import { DARK, Hull, round, slice, STEEL } from './shipHull';
import { METAL, PAINT } from './shipShaders';

/** Launch pad 39A in July 1969, in metres: x east, y up, z south; the rocket stands over (0, 0). The sizes of tower and platform are the real ones, details are simplified. */

/** Height of the platform's deck, on which the rocket stands. */
export const DECK = 26.5;
const TOP = 12.2;
const TRENCH = 8.85; // half its width
const RED: RGB = [0.5, 0.085, 0.045];
const PALE: RGB = [0.62, 0.6, 0.56];
const GREY: RGB = [0.4, 0.4, 0.39];
type P = readonly [number, number, number];

/** Middle of the red tower. */
const LUT = { z: -24.4, half: 6.1, high: 116 } as const;
/** Heights over the deck at which arms reach for the rocket, and how thick it is there. */
export const ARMS: readonly (readonly [number, number])[] = [[21, 5], [41, 5], [45.6, 5], [56, 5], [65.8, 5], [73.5, 3.3], [84.2, 3.3], [95.6, 2]];
export const ARM_HINGE: P = [LUT.half, 0, LUT.z + LUT.half];

const SQ = [[1, 1], [-1, 1], [-1, -1], [1, -1]] as const;
/** A frustum with a square foot: half widths below and above. */
const mound = (h: Hull, [x, z]: readonly [number, number], lo: number, hi: number, foot: readonly [number, number], head: readonly [number, number], c: RGB): void =>
  h.loft('y', SQ, [slice(lo, z, x, foot[1], foot[0]), slice(hi, z, x, head[1], head[0])], c, PITCH, { plain: true });

export function padGeometry(): BufferGeometry {
  const h = new Hull();
  // the raised pad, cut in two by the trench that leads the fire away
  for (const s of [-1, 1]) {
    h.loft('y', SQ, [slice(-0.5, 0, s * (TRENCH + 45), 100, 45), slice(TOP, 0, s * (TRENCH + 27), 66, 27)], PALE, PITCH, { plain: true });
    // rails for the crawler, and lamps along the edge
    block(h, [s * 14, TOP + 0.05, 30], [3, 0.06, 36], [0.3, 0.28, 0.25], PITCH);
    for (let i = 0; i < 5; i++) {
      const z = -56 + i * 28;
      beam(h, [s * 60, TOP, z], [s * 60, TOP + 14, z], 0.18, GREY);
      block(h, [s * 59.4, TOP + 14, z], [0.9, 0.35, 0.5], DARK);
    }
  }
  // the ramp up which the crawler came, from the south
  h.loft('z', SQ, [slice(64, 0, TOP / 2 - 0.3, 20, TOP / 2), slice(190, 0, -0.4, 20, 0.5)], PALE, PITCH, { plain: true });
  // wedge under the engines
  h.loft('z', SQ, [slice(-16, 0, 0, 7.6, 0.2), slice(-1, 0, 5.4, 7.6, 5.6), slice(1, 0, 5.4, 7.6, 5.6), slice(16, 0, 0, 7.6, 0.2)], [0.33, 0.31, 0.29], PITCH, { plain: true });

  // the platform with its square hole
  const [lo, hi] = [DECK - 7.6, DECK];
  const mid = (lo + hi) / 2;
  const [w, hole] = [20.6, 6.9];
  const [north, south] = [-36.5, 12.3];
  for (const s of [-1, 1]) block(h, [s * (w + hole) * 0.5, mid, (north + south) / 2], [(w - hole) / 2, 3.8, (south - north) / 2], GREY);
  block(h, [0, mid, (south + hole) / 2], [hole, 3.8, (south - hole) / 2], GREY);
  block(h, [0, mid, (north - hole) / 2], [hole, 3.8, (-hole - north) / 2], GREY);
  for (const x of [-18, 18]) for (const z of [-34, -12, 10]) {
    beam(h, [x, TOP, z], [x, lo, z], 1.1, STEEL, METAL);
    block(h, [x, TOP + 0.5, z], [2, 0.5, 2], GREY);
  }
  for (let i = 0; i < 9; i++) for (const s of [-1, 1]) block(h, [s * (w + 0.12), mid, north + 3 + i * 5.3], [0.14, 3.6, 0.3], STEEL);
  // railing round the deck
  const rail = (a: P, b: P): void => {
    for (const y of [0.55, 1.1]) beam(h, [a[0], hi + y, a[2]], [b[0], hi + y, b[2]], 0.05, PALE);
    for (let i = 0; i <= 12; i++) {
      const [x, z] = [a[0] + ((b[0] - a[0]) * i) / 12, a[2] + ((b[2] - a[2]) * i) / 12];
      beam(h, [x, hi, z], [x, hi + 1.1, z], 0.05, PALE);
    }
  };
  rail([-w + 0.3, 0, north + 0.3], [-w + 0.3, 0, south - 0.3]);
  rail([w - 0.3, 0, north + 0.3], [w - 0.3, 0, south - 0.3]);
  rail([-w + 0.3, 0, south - 0.3], [w - 0.3, 0, south - 0.3]);
  // what holds the rocket down, and the masts at its tail
  for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    block(h, [x * 5.2, hi + 1.8, z * 5.2], [0.9, 1.8, 0.9], PALE);
    block(h, [x * 4.6, hi + 4, z * 4.6], [0.7, 0.55, 0.7], STEEL, METAL);
  }
  for (const [x, z] of [[-9.6, -2], [9.6, -2], [-9.6, 4]]) {
    block(h, [x, hi + 2.4, z], [1, 2.4, 1], RED);
    beam(h, [x, hi + 4.6, z], [x * 0.78, hi + 9, z], 0.45, PALE);
  }

  // the red tower: 18 floors
  const { z, half, high } = LUT;
  const floors = 18;
  const step = high / floors;
  const corner = (i: number, y: number): P => [[half, half, -half, -half][i % 4], hi + y, z + [half, -half, -half, half][i % 4]];
  for (let i = 0; i < 4; i++) {
    beam(h, corner(i, 0), corner(i, high), 0.42, RED);
    for (let f = 0; f < floors; f++) {
      beam(h, corner(i, (f + 1) * step), corner(i + 1, (f + 1) * step), 0.24, RED);
      // two diagonals that meet under the floor
      const [a, b] = [corner(i, f * step), corner(i + 1, f * step)];
      const top: P = [(a[0] + b[0]) / 2, hi + (f + 1) * step, (a[2] + b[2]) / 2];
      beam(h, a, top, 0.17, RED);
      beam(h, b, top, 0.17, RED);
    }
  }
  for (let f = 1; f <= floors; f++) {
    block(h, [0, hi + f * step, z], [half - 0.1, 0.09, half - 0.1], [0.3, 0.1, 0.07]);
    for (const s of [-1, 1]) {
      beam(h, [s * half, hi + f * step + 1.1, z - half], [s * half, hi + f * step + 1.1, z + half], 0.06, RED);
      beam(h, [-half, hi + f * step + 1.1, z + s * half], [half, hi + f * step + 1.1, z + s * half], 0.06, RED);
    }
    if (f < floors) beam(h, [half - 1.4, hi + f * step, z - half + 0.9 + (f % 2) * 4], [half - 1.4, hi + (f + 1) * step, z - half + 4.9 - (f % 2) * 4], 0.3, RED);
  }
  // lifts, and the pipes for fuel and air
  for (const x of [-1.7, 1.7]) block(h, [x, hi + high / 2, z - 0.5], [1.25, high / 2, 1.25], [0.36, 0.09, 0.06]);
  for (const [x, r, c] of [[-4.9, 0.3, PALE], [-4.1, 0.22, STEEL], [4.9, 0.26, PALE]] as const) beam(h, [x, hi, z + half + 0.4], [x, hi + high * 0.9, z + half + 0.4], r, c, METAL);
  for (let f = 3; f < floors; f += 3) block(h, [-3.6, hi + f * step + 1.6, z + 2.6], [1.6, 1.4, 1.4], f % 2 ? GREY : PALE);
  // the crane on its head
  const y = hi + high;
  block(h, [0, y + 2.2, z], [2.4, 2.2, 2.4], RED);
  beam(h, [0, y + 4.4, z - 13], [0, y + 4.4, z + 27], 0.55, RED);
  for (const s of [-1, 1]) {
    beam(h, [s * 1.2, y + 4.4, z - 12], [s * 1.2, y + 4.4, z + 26], 0.18, RED);
    beam(h, [s * 1.2, y + 4.4, z + 26], [0, y + 9.5, z], 0.14, RED);
    beam(h, [s * 1.2, y + 4.4, z - 12], [0, y + 9.5, z], 0.14, RED);
  }
  for (let i = 0; i < 9; i++) beam(h, [i % 2 ? 1.2 : -1.2, y + 4.4, z - 11 + i * 4], [i % 2 ? -1.2 : 1.2, y + 4.4, z - 7 + i * 4], 0.1, RED);
  block(h, [0, y + 3.8, z - 12], [1.9, 1.4, 1.6], GREY);

  // the white balls that hold oxygen and hydrogen
  const ball = (x: number, bz: number, r: number, c: RGB): void => {
    h.loft('y', round(40), Array.from({ length: 21 }, (_, i) => slice(r * 1.25 - r * Math.cos((i / 20) * Math.PI), bz, x, r * Math.sin((i / 20) * Math.PI) + 1e-3, r * Math.sin((i / 20) * Math.PI) + 1e-3)), c, PAINT, { open: true });
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI) / 5;
      beam(h, [x + Math.cos(a) * r * 0.9, -0.3, bz + Math.sin(a) * r * 0.9], [x + Math.cos(a) * r * 0.97, r * 1.25, bz + Math.sin(a) * r * 0.97], 0.3, PALE);
    }
  };
  ball(-255, -205, 10.5, [0.78, 0.78, 0.76]);
  ball(262, -215, 11, [0.8, 0.8, 0.78]);
  // the huge hall where it was put together, 5.5 km away, and the building with the control rooms beside it
  block(h, [-4570, 80, 2490], [79, 80, 109], [0.7, 0.7, 0.68]);
  block(h, [-4480, 34, 2490], [40, 34, 66], [0.66, 0.66, 0.64]);
  for (const s of [-1, 1]) block(h, [-4490.9, 80, 2490 + s * 46], [0.2, 70, 11], [0.24, 0.26, 0.3]);
  block(h, [-4330, 12, 2620], [14, 12, 58], [0.72, 0.72, 0.7]);
  return h.build([]);
}

/** An arm that bridges the gap to the rocket; it swings away at lift-off. From the hinge along -x... drawn `long` metres toward +z. */
export function armGeometry(long: number): BufferGeometry {
  const h = new Hull();
  const n = 5;
  const w = 1.5;
  for (const x of [-w, 0]) for (const y of [-1.3, 1.3]) beam(h, [x, y, 0], [x, y, long], 0.13, RED);
  for (let i = 0; i <= n; i++) {
    const z = (long * i) / n;
    for (const x of [-w, 0]) {
      beam(h, [x, -1.3, z], [x, 1.3, z], 0.1, RED);
      if (i < n) beam(h, [x, i % 2 ? -1.3 : 1.3, z], [x, i % 2 ? 1.3 : -1.3, z + long / n], 0.09, RED);
    }
    for (const y of [-1.3, 1.3]) beam(h, [-w, y, z], [0, y, z], 0.1, RED);
  }
  block(h, [-w / 2, -1.25, long / 2], [w / 2, 0.06, long / 2], [0.3, 0.1, 0.07]);
  block(h, [-w / 2, 0, long - 0.5], [0.95, 1.05, 0.6], PALE);
  beam(h, [-w / 2 - 0.4, 0.5, 0], [-w / 2 - 0.4, 0.5, long], 0.2, PALE, METAL);
  return h.build([]);
}
