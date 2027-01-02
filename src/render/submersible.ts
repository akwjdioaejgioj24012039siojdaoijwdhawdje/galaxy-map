import { BufferGeometry } from 'three';
import type { RGB } from '../data/ground';
import { beam, block } from './saturn';
import { BLACK, DARK, Hull, round, slice, THIN, type Outline } from './shipHull';
import { GLASS, LAMP, METAL, PAINT } from './shipShaders';

/** A submersible for two, as the "Limiting Factor" that dived to both places: 4.6 m wide, 1.9 m thick, 3.7 m high. Metres round its middle; its windows look along +z. */

const WHITE: RGB = [0.82, 0.83, 0.82];
const ORANGE: RGB = [0.95, 0.3, 0.05];
const GREY: RGB = [0.3, 0.31, 0.32];
const STEEL: RGB = [0.52, 0.53, 0.54];
/** a square with very round corners */
const PILLOW: Outline = Array.from({ length: 56 }, (_, i) => {
  const a = (i / 56) * Math.PI * 2;
  const p = (v: number): number => Math.sign(v) * Math.abs(v) ** 0.72;
  return [p(Math.cos(a)), p(Math.sin(a))] as const;
});
const DISC = round(28);

/** Where its lamps are, all together. */
export const LAMPS_AT = [0, 0.15, 1.35] as const;

export function submersible(): BufferGeometry {
  const h = new Hull();
  // the white shell: (height, half width, half thickness, how far forward)
  const shell = [[-1.42, 1.5, 0.52, 0], [-1.3, 1.78, 0.7, 0], [-0.9, 2.02, 0.84, 0], [-0.2, 2.14, 0.9, 0], [0.5, 2.1, 0.88, 0], [1.05, 1.92, 0.76, 0], [1.36, 1.62, 0.56, 0], [1.44, 1.4, 0.44, 0]];
  h.loft('y', PILLOW, shell.map(([y, w, d, z]) => slice(y, z, 0, d, w)), WHITE, PAINT, { smooth: 4 });
  // a band all round, and its orange fin
  h.loft('y', PILLOW, [slice(0.56, 0, 0, 0.895, 2.112), slice(0.72, 0, 0, 0.875, 2.07)], ORANGE, PAINT, { open: true });
  for (const s of [-1, 1]) h.loft('x', PILLOW, [slice(s * 1.1 - 0.05, 0, 1.45, 0.34, 0.34), slice(s * 1.1 + 0.05, 0, 1.45, 0.34, 0.34)], ORANGE);
  // the tower with the hatch
  h.loft('y', DISC, [slice(1.38, 0, 0, 0.5, 0.56), slice(1.62, 0, 0, 0.45, 0.48), slice(1.8, 0, 0, 0.42, 0.44)], WHITE);
  h.loft('y', DISC, [slice(1.8, 0, 0, 0.36, 0.36), slice(1.85, 0, 0, 0.33, 0.33)], STEEL, METAL);
  beam(h, [-0.18, 1.89, 0], [0.18, 1.89, 0], 0.02, ORANGE);
  // the pressure ball looks out of the shell, with its three windows
  const ball = [-0.9, -0.84, -0.66, -0.36, 0, 0.36, 0.66, 0.84, 0.9].map((k) => slice(-0.52 + k * 0.86, 0.34, 0, Math.sqrt(Math.max(0.0004, 1 - k * k)) * 0.86, Math.sqrt(Math.max(0.0004, 1 - k * k)) * 0.86));
  h.loft('y', round(48), ball, [0.5, 0.51, 0.52], METAL, { smooth: 4, plain: true });
  h.loft('z', round(48), [slice(0.72, 0, -0.56, 0.84, 0.82), slice(0.96, 0, -0.56, 0.75, 0.73), slice(0.99, 0, -0.56, 0.7, 0.68)], WHITE, PAINT, { open: true });
  for (const [x, y, z, r] of [[-0.42, -0.44, 1.03, 0.2], [0.42, -0.44, 1.03, 0.2], [0, -0.92, 1.0, 0.2]]) {
    h.loft('z', DISC, [slice(z - 0.24, x * 0.9, y, r * 1.5, r * 1.5), slice(z + 0.06, x, y, r * 1.34, r * 1.34), slice(z + 0.1, x, y, r * 1.12, r * 1.12)], STEEL, METAL, { plain: true });
    h.loft('z', DISC, [slice(z + 0.09, x, y, r, r), slice(z + 0.125, x, y, r * 0.8, r * 0.8), slice(z + 0.135, x, y, r * 0.3, r * 0.3)], BLACK, GLASS, { plain: true });
  }
  // ten lamps on two bars
  for (const [y, n, wide] of [[0.34, 6, 1.5], [-1.3, 4, 1.1]] as const) {
    beam(h, [-wide, y, 1.04], [wide, y, 1.04], 0.03, DARK, METAL);
    for (const s of [-1, 1]) beam(h, [s * wide * 0.7, y, 0.7], [s * wide * 0.7, y, 1.05], 0.03, DARK, METAL);
    for (let i = 0; i < n; i++) {
      const x = -wide + 0.12 + ((2 * wide - 0.24) * i) / (n - 1);
      block(h, [x, y, 1.1], [0.15, 0.085, 0.06], DARK, METAL);
      block(h, [x, y, 1.155], [0.125, 0.062, 0.012], WHITE, LAMP);
    }
  }
  // cameras on short arms
  for (const s of [-1, 1]) {
    beam(h, [s * 1.3, 0.95, 0.66], [s * 1.38, 1.0, 1.05], 0.025, STEEL, METAL);
    h.loft('z', THIN, [slice(1.0, s * 1.38, 1.0, 0.075, 0.075), slice(1.24, s * 1.38, 1.0, 0.075, 0.075)], DARK, METAL);
    h.loft('z', THIN, [slice(1.235, s * 1.38, 1.0, 0.055, 0.055), slice(1.25, s * 1.38, 1.0, 0.05, 0.05)], BLACK, GLASS, { plain: true });
  }
  // thrusters at both ends, five each: a ring with a small screw in it
  const screw = (x: number, y: number, z: number, axis: 'x' | 'y' | 'z', r: number): void => {
    const at = (k: number, a: number): ReturnType<typeof slice> => (axis === 'z' ? slice(z + k, x, y, a, a) : axis === 'y' ? slice(y + k, z, x, a, a) : slice(x + k, z, y, a, a));
    h.loft(axis, DISC, [at(-0.12, r), at(-0.1, r * 1.08), at(0.06, r * 1.13), at(0.12, r * 1.05)], GREY, PAINT, { open: true });
    h.loft(axis, DISC, [at(-0.12, r), at(0.12, r * 0.98)], BLACK, PAINT, { open: true, inside: true });
    h.loft(axis, THIN, [at(-0.16, 0.02), at(-0.1, 0.055), at(0.12, 0.05)], STEEL, METAL, { plain: true });
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.3;
      const [p, q] = [Math.cos(a) * r * 0.92, Math.sin(a) * r * 0.92];
      beam(h, [x, y, z], axis === 'z' ? [x + p, y + q, z + 0.03] : axis === 'y' ? [x + p, y + 0.03, z + q] : [x + 0.03, y + p, z + q], 0.03, STEEL, METAL);
    }
  };
  for (const s of [-1, 1]) {
    for (const y of [-0.55, 0.28]) {
      screw(s * 2.2, y, 0.3, 'z', 0.19);
      screw(s * 2.2, y - 0.02, -0.34, 'y', 0.19);
    }
    screw(s * 2.16, 0.86, 0, 'x', 0.15);
    beam(h, [s * 2.1, -0.95, 0], [s * 2.16, 1.0, 0], 0.045, GREY);
  }
  // the arm on its right-hand side, folded
  const arm: [number, number, number][] = [[-1.25, -0.95, 0.78], [-1.5, -0.8, 1.12], [-1.05, -1.15, 1.38], [-0.72, -1.05, 1.62]];
  for (let i = 1; i < arm.length; i++) beam(h, arm[i - 1], arm[i], 0.05 - i * 0.006, ORANGE);
  for (const [x, y, z] of arm) h.loft('z', THIN, [slice(z - 0.07, x, y, 0.07, 0.07), slice(z + 0.07, x, y, 0.07, 0.07)], DARK, METAL);
  for (const s of [-1, 1]) beam(h, [-0.72, -1.05, 1.62], [-0.66 + s * 0.06, -1.05 + s * 0.05, 1.82], 0.014, STEEL, METAL);
  // what it stands on, and the weights it drops to come back up
  for (const s of [-1, 1]) {
    beam(h, [s * 0.95, -1.82, -0.72], [s * 0.95, -1.82, 0.9], 0.05, GREY, METAL);
    for (const z of [-0.45, 0.45]) beam(h, [s * 0.95, -1.82, z], [s * 0.9, -1.3, z * 0.8], 0.04, GREY, METAL);
    block(h, [s * 0.5, -1.55, 0], [0.16, 0.13, 0.42], [0.17, 0.17, 0.18], METAL);
  }
  // an antenna and a flashing lamp for when it is back up
  beam(h, [0.34, 1.7, -0.3], [0.34, 2.25, -0.3], 0.014, DARK);
  block(h, [-0.34, 1.72, -0.28], [0.05, 0.07, 0.05], ORANGE);
  return h.build([[[-1.4, 0, 0], [1.4, 0, 0], 0.85], [[0, -0.52, 0.34], [0, -0.52, 0.35], 0.8]]);
}
