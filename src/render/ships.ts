import type { BufferGeometry } from 'three';
import type { RGB } from '../data/ground';
import { BLACK, BLADE, BODY, BOX, DARK, EIGHT, HULL, Hull, ROUND, STEEL, THIN, bevel, petals, slice, type Block, type Outline, type Slice } from './shipHull';
import { CABIN, GLASS, GLOW, LAMP, METAL, NOZZLE, PAINT, SCREEN } from './shipShaders';

/** Middle of the engine's end, and how wide it is there, m. */
export type Engine = readonly [x: number, y: number, z: number, r: number];
export interface ShipDesign {
  id: string;
  name: string;
  about: string;
  /** how many times as fast as the Kestrel it flies, gathers speed and turns */
  speed: number;
  pull: number;
  turn: number;
  /** how far behind it you sit, times the usual */
  back: number;
  engines: readonly Engine[];
  /** where the wing tips leave mist */
  tips: readonly (readonly [number, number, number])[];
  /** colour of the engines' light */
  fire: RGB;
  /** the painted bands and hot spots that belong to the Kestrel's shape */
  livery?: boolean;
  legs: readonly (readonly [x: number, z: number, top: number])[];
  blocks: readonly Block[];
  body(h: Hull): void;
  canopy?(h: Hull): void;
}

const SIDES = [-1, 1] as const;
/** An octagon with corners so wide that it is nearly round. */
const RING = bevel(EIGHT, 0.29);
const WEDGE: Outline = [[1, 0], [0.3, 1], [-0.3, 1], [-1, 0], [-0.42, -0.8], [0.42, -0.8]];
const VISOR: RGB = [0.018, 0.026, 0.036];
const rings = (x: number, y: number, list: readonly (readonly [number, number])[]): Slice[] => list.map(([z, r]) => slice(z, x, y, r, r));

/** The end of an engine: petals outside, light inside. */
export function nozzle(h: Hull, [x, y, z, r]: Engine, long = 1.3): void {
  h.loft('z', petals(14, 0.1), rings(x, y, [[z - long, r * 1.42], [z - long * 0.55, r * 1.4], [z - long * 0.12, r * 1.16], [z, r * 1.06]]), STEEL, METAL, { open: true });
  h.loft('z', ROUND, rings(x, y, [[z - 0.06, r * 1.0], [z + 0.01, r * 1.01], [z + 0.01, r * 0.95]]), [0.2, 0.19, 0.18], METAL, { open: true });
  h.loft('z', ROUND, rings(x, y, [[z - 0.9, 0], [z - 0.9, r * 0.78], [z - 0.35, r * 0.82], [z, r * 0.97]]), BLACK, NOZZLE, { open: true, inside: true });
  // a collar with bolts
  h.loft('z', petals(24, 0.05), rings(x, y, [[z - long - 0.12, r * 1.52], [z - long + 0.1, r * 1.52]]), DARK);
}
/** The mouth of an engine: a lip, a throat and a cone. */
function intake(h: Hull, x: number, y: number, z: number, r: number): void {
  h.loft('z', RING, rings(x, y, [[z + 0.1, r * 1.03], [z + 0.02, r * 1.02], [z - 0.03, r * 0.97], [z, r * 0.88], [z + 0.1, r * 0.86]]), STEEL, METAL, { open: true });
  h.loft('z', RING, rings(x, y, [[z + 0.05, r], [z + 0.05, r * 0.87], [z + 0.95, r * 0.7], [z + 0.95, 0]]), BLACK, PAINT, { open: true, inside: true });
  h.loft('z', ROUND, rings(x, y, [[z - 0.1, 0.015], [z + 0.35, r * 0.3], [z + 0.95, r * 0.46]]), STEEL, METAL);
}
/** A wing in lengths of different colours. */
function wing(h: Hull, axis: 'x' | 'y', s: Slice[], colours: readonly RGB[]): void {
  s.slice(1).forEach((b, i) => h.loft(axis, BLADE, [s[i], b], colours[i], PAINT, { open: i < s.length - 2 && i > 0 }));
}
/** Small boxes in rows: pipes, lids and machines that were put on later. */
export function greebles(h: Hull, list: readonly (readonly [x: number, y: number, z: number, w: number, h: number, d: number])[], colour: RGB = DARK, kind = PAINT): void {
  for (const [x, y, z, w, t, d] of list) h.loft('z', BOX, [slice(z - d, x, y, w, t), slice(z + d, x, y, w, t)], colour, kind, { plain: true });
}
const lamp = (h: Hull, x: number, y: number, z: number, r = 0.06): void => h.loft('z', THIN, rings(x, y, [[z - r, r * 0.4], [z, r], [z + r, r * 0.8]]), x < 0 ? [1, 0.1, 0.06] : [0.12, 1, 0.3], LAMP);
export const glow = (h: Hull, x: number, y: number, z: number, w: number, t: number, d: number, c: RGB): void => h.loft('z', BOX, [slice(z - d, x, y, w, t), slice(z + d, x, y, w, t)], c, GLOW, { plain: true });

// --- Kestrel -------------------------------------------------------------------------------------------------------------------------------------
const K = { x: 1.78, y: 0.16, z: 4.3, r: 0.37 };
function kestrel(h: Hull): void {
  h.loft('z', BODY, [
    slice(-6.3, 0, -0.2, 0.07, 0.04),
    slice(-5.7, 0, -0.17, 0.28, 0.13),
    slice(-4.3, 0, -0.08, 0.6, 0.3),
    slice(-2.6, 0, 0, 0.92, 0.48),
    slice(-0.6, 0, 0.06, 1.16, 0.66),
    slice(1.7, 0, 0.1, 1.2, 0.7),
    slice(3.2, 0, 0.16, 0.98, 0.56),
    slice(3.85, 0, 0.18, 0.74, 0.4),
  ], HULL, PAINT, { smooth: 5 });
  // dark belly plate and the block between the engines
  h.loft('z', BOX, [slice(-4.4, 0, -0.36, 0.26, 0.05), slice(-2.4, 0, -0.5, 0.56, 0.06), slice(1.8, 0, -0.61, 0.76, 0.06), slice(3.3, 0, -0.42, 0.56, 0.05)], DARK);
  h.loft('z', BODY, [slice(3.8, 0, 0.18, 0.77, 0.43), slice(3.95, 0, 0.18, 0.7, 0.36)], DARK);
  h.loft('z', EIGHT, [slice(3.8, 0, 0.18, 0.6, 0.3), slice(4.05, 0, 0.18, 0.52, 0.24)], DARK);
  for (const x of [-0.24, 0.24]) h.loft('z', THIN, [slice(4.0, x, 0.18, 0.13, 0.13), slice(4.25, x, 0.18, 0.15, 0.15)], STEEL, METAL);
  // the pilot's place: a tub, a seat with someone in it and a panel of screens
  cabin(h);
  // the spine behind the canopy
  h.loft('z', EIGHT, [slice(-0.42, 0, 0.62, 0.52, 0.5), slice(0.5, 0, 0.66, 0.46, 0.42), slice(2.4, 0, 0.64, 0.28, 0.26), slice(3.5, 0, 0.5, 0.12, 0.1)], HULL, PAINT, { smooth: 4 });
  h.loft('z', BOX, [slice(0.7, 0, 1.08, 0.1, 0.05), slice(2.2, 0, 0.92, 0.07, 0.05)], DARK);
  // aerial and the air-data probe on the nose
  h.loft('y', THIN, [slice(0.95, 1.5, 0, 0.09, 0.02), slice(1.75, 1.85, 0, 0.02, 0.01)], DARK);
  h.loft('z', THIN, [slice(-7.2, 0, -0.2, 0.012, 0.012), slice(-6.2, 0, -0.2, 0.025, 0.025)], STEEL, METAL);
  // landing light under the nose
  h.loft('z', THIN, [slice(-4.75, 0, -0.33, 0.07, 0.05), slice(-4.6, 0, -0.34, 0.09, 0.07)], [1, 0.95, 0.85], LAMP);

  for (const s of [-1, 1]) {
    // wing: broad at the root, cranked and swept back, tips a little down
    h.loft('x', BLADE, [
      slice(s * 0.8, 0.6, 0.0, 2.7, 0.2),
      slice(s * 2.3, 1.25, -0.04, 1.95, 0.15),
      slice(s * 3.1, 1.85, -0.12, 1.3, 0.1),
      slice(s * 4.7, 2.75, -0.32, 0.8, 0.06),
    ], HULL, PAINT, { smooth: 4 });
    // strake from the cockpit to the wing
    h.loft('z', BLADE.map(([a, b]) => [a, b] as const), [slice(-3.7, s * 0.72, -0.05, 0.05, 0.02), slice(-1.6, s * 1.2, -0.02, 0.32, 0.07), slice(0.2, s * 1.3, 0, 0.3, 0.1)], DARK);
    // pod and lamp at the wing tip
    h.loft('z', THIN, [slice(1.6, s * 4.76, -0.32, 0.03, 0.03), slice(2.0, s * 4.76, -0.32, 0.12, 0.12), slice(3.5, s * 4.76, -0.32, 0.13, 0.13), slice(4.0, s * 4.76, -0.32, 0.07, 0.07)], DARK);
    h.loft('z', THIN, [slice(1.42, s * 4.76, -0.32, 0.02, 0.02), slice(1.52, s * 4.76, -0.32, 0.07, 0.07), slice(1.66, s * 4.76, -0.32, 0.06, 0.06)], s < 0 ? [1, 0.1, 0.06] : [0.12, 1, 0.3], LAMP);
    // fin on the engine, leaning out
    h.loft('y', BLADE, [slice(0.55, 2.7, s * 1.95, 1.15, 0.085), slice(1.3, 3.2, s * 2.25, 0.78, 0.06), slice(2.15, 3.75, s * 2.58, 0.46, 0.035)], HULL);
    h.loft('y', BLADE, [slice(2.14, 3.75, s * 2.58, 0.5, 0.05), slice(2.26, 3.82, s * 2.62, 0.48, 0.045)], DARK);
    engine(h, s);
    // sensor tubes under the strake
    h.loft('z', THIN, [slice(-3.0, s * 1.02, -0.3, 0.035, 0.035), slice(-1.7, s * 1.02, -0.3, 0.04, 0.04)], STEEL, METAL);
    h.loft('z', EIGHT, [slice(-1.75, s * 1.02, -0.28, 0.08, 0.08), slice(-1.5, s * 1.04, -0.26, 0.14, 0.13), slice(-0.2, s * 1.1, -0.24, 0.14, 0.13)], DARK);
  }
  // the back between the engines: a plate with slots, tail lamps, and air brakes on the spine
  greebles(h, [[0, 0.52, 3.55, 0.34, 0.03, 0.3], [-0.62, 0.1, 3.72, 0.07, 0.2, 0.1], [0.62, 0.1, 3.72, 0.07, 0.2, 0.1], [0, -0.16, 3.92, 0.42, 0.035, 0.06], [0, 0.52, 3.9, 0.42, 0.03, 0.06]]);
  for (const s of SIDES) {
    glow(h, s * 0.44, 0.47, 3.97, 0.09, 0.018, 0.03, [1, 0.12, 0.05]);
    greebles(h, [[s * 1.78, 0.79, 1.5, 0.1, 0.035, 0.5], [s * 1.5, 0.74, 0.5, 0.07, 0.03, 0.28], [s * 2.34, -0.1, 2.3, 0.05, 0.08, 0.6]]);
    greebles(h, [[s * 1.12, 0.42, 3.1, 0.035, 0.035, 0.75], [s * 1.16, 0.3, 3.1, 0.025, 0.025, 0.8], [s * 1.12, -0.12, 2.9, 0.04, 0.04, 0.8]], STEEL, METAL);
    // rudders
    h.loft('y', BLADE, [slice(0.85, 3.92, s * 2.07, 0.2, 0.07), slice(1.95, 4.12, s * 2.49, 0.13, 0.04)], DARK);
  }
}
/** The canopy, on its own: you look through it. */
export function canopy(h: Hull): void {
  h.loft('z', ROUND, [
    slice(-4.0, 0, 0.14, 0.05, 0.03),
    slice(-3.5, 0, 0.28, 0.3, 0.16),
    slice(-2.8, 0, 0.42, 0.47, 0.32),
    slice(-1.9, 0, 0.54, 0.54, 0.45),
    slice(-1.0, 0, 0.6, 0.52, 0.48),
    slice(-0.3, 0, 0.64, 0.46, 0.44),
    ], [0.02, 0.03, 0.04], GLASS, { smooth: 5 });
}

function cabin(h: Hull): void {
  const SUIT: RGB = [0.75, 0.33, 0.08];
  h.loft('z', BOX, [slice(-3.05, 0, 0.5, 0.2, 0.05), slice(-2.62, 0, 0.6, 0.3, 0.07), slice(-2.5, 0, 0.6, 0.3, 0.06)], DARK, CABIN);
  for (const x of [-0.17, 0, 0.17]) h.loft('z', BOX, [slice(-2.5, x, 0.615, 0.07, 0.042), slice(-2.485, x, 0.615, 0.07, 0.042)], x ? [0.25, 0.8, 1] : [1, 0.62, 0.2], SCREEN);
  // seat, shoulders, helmet and visor
  h.loft('z', BOX, [slice(-1.42, 0, 0.72, 0.2, 0.2), slice(-1.28, 0, 0.74, 0.2, 0.22)], DARK, CABIN);
  h.loft('y', EIGHT, [slice(0.5, -1.72, 0, 0.13, 0.24), slice(0.64, -1.66, 0, 0.13, 0.25), slice(0.7, -1.64, 0, 0.09, 0.14)], SUIT, CABIN);
  const ball = (z: number, y: number, r: number, c: RGB, kind: number): void =>
    h.loft('z', ROUND, Array.from({ length: 11 }, (_, i) => slice(z - r * Math.cos((i / 10) * Math.PI * 0.98 + 0.03), 0, y, r * Math.sin((i / 10) * Math.PI * 0.98 + 0.03), r * Math.sin((i / 10) * Math.PI * 0.98 + 0.03))), c, kind);
  ball(-1.64, 0.79, 0.125, [0.82, 0.82, 0.8], CABIN);
  ball(-1.69, 0.79, 0.1, [0.95, 0.6, 0.16], METAL);
}

function engine(h: Hull, s: number): void {
  const { y, z, r } = K;
  const x = s * K.x;
  const ring = (at: number, k: number): Slice => slice(at, x, y, k, k * 0.96);
  h.loft('z', RING, [ring(-1.35, 0.52), ring(-1.1, 0.6), ring(1.2, 0.66), ring(2.9, 0.6), ring(3.25, 0.5)], HULL, PAINT, { open: true, smooth: 4 });
  // a polished lip round the intake
  h.loft('z', RING, [ring(-1.3, 0.535), ring(-1.37, 0.53), ring(-1.41, 0.5), ring(-1.38, 0.455), ring(-1.3, 0.445)], STEEL, METAL, { open: true });
  // cooling slots on the outside
  for (const z of [0.5, 0.72, 0.94]) h.loft('z', BOX, [slice(z, x + s * 0.62, y + 0.2, 0.035, 0.12), slice(z + 0.1, x + s * 0.62, y + 0.2, 0.035, 0.12)], BLACK);
  // the intake: a dark throat with a cone in it
  h.loft('z', RING, [ring(-1.35, 0.52), ring(-1.35, 0.45), ring(-0.4, 0.36), ring(-0.4, 0)], BLACK, PAINT, { open: true, inside: true });
  h.loft('z', ROUND, [ring(-1.5, 0.015), ring(-1.0, 0.16), ring(-0.4, 0.24)], STEEL, METAL);
  // collars
  h.loft('z', RING, [ring(-0.35, 0.655), ring(-0.05, 0.68)], DARK);
  h.loft('z', RING, [ring(2.72, 0.635), ring(2.95, 0.64)], DARK);
  nozzle(h, [x, y, z, r], 1.3);
}

// --- Shrike: four wings in an X --------------------------------------------------------------------------------------------------------------------
const OCHRE: RGB = [0.72, 0.36, 0.04];
const SHRIKE: Engine[] = SIDES.flatMap((s) => [[s * 1.06, 0.66, 4.25, 0.3], [s * 1.06, -0.5, 4.25, 0.3]] as Engine[]);
function shrike(h: Hull): void {
  const PALE: RGB = [0.66, 0.66, 0.64];
  h.loft('z', BODY, [slice(-7.0, 0, -0.12, 0.1, 0.07), slice(-6.3, 0, -0.1, 0.27, 0.17), slice(-4.4, 0, -0.03, 0.42, 0.29), slice(-2.4, 0, 0.05, 0.58, 0.42), slice(-0.6, 0, 0.1, 0.72, 0.56), slice(2.6, 0, 0.1, 0.74, 0.6), slice(3.7, 0, 0.1, 0.6, 0.48)], PALE, PAINT, { smooth: 4 });
  h.loft('z', BODY, [slice(-6.02, 0, -0.09, 0.315, 0.2), slice(-5.3, 0, -0.065, 0.37, 0.245)], OCHRE);
  for (const s of SIDES) h.loft('z', BOX, [slice(-4.9, s * 0.4, -0.02, 0.03, 0.06), slice(-1.2, s * 0.69, 0.08, 0.03, 0.09)], OCHRE);
  // the cockpit: dark glass in a frame
  h.loft('z', ROUND, [slice(-3.0, 0, 0.3, 0.1, 0.05), slice(-2.3, 0, 0.44, 0.36, 0.3), slice(-1.3, 0, 0.56, 0.42, 0.42), slice(-0.5, 0, 0.58, 0.38, 0.38)], VISOR, METAL, { smooth: 4 });
  h.loft('z', ROUND, [slice(-1.34, 0, 0.565, 0.435, 0.435), slice(-1.24, 0, 0.57, 0.435, 0.435)], DARK);
  h.loft('z', EIGHT, [slice(-0.55, 0, 0.56, 0.42, 0.42), slice(0.6, 0, 0.62, 0.38, 0.34), slice(3.2, 0, 0.5, 0.22, 0.2)], PALE, PAINT, { smooth: 3 });
  h.loft('z', BOX, [slice(-2.9, 0, 0.36, 0.02, 0.06), slice(-0.5, 0, 0.98, 0.02, 0.025)], DARK);
  // the back: a plate full of pipes
  h.loft('z', EIGHT, [slice(3.65, 0, 0.1, 0.52, 0.42), slice(3.85, 0, 0.1, 0.46, 0.36)], DARK);
  greebles(h, [[0, 0.1, 3.9, 0.12, 0.26, 0.06], [-0.28, 0.16, 3.9, 0.06, 0.16, 0.05], [0.28, 0.02, 3.9, 0.06, 0.16, 0.05]], STEEL, METAL);
  glow(h, 0, 0.44, 3.88, 0.16, 0.02, 0.03, [1, 0.12, 0.05]);
  greebles(h, [[0, 0.86, 1.3, 0.14, 0.05, 0.3], [0.2, 0.8, 2.1, 0.05, 0.05, 0.4], [-0.18, 0.78, 2.2, 0.07, 0.05, 0.2], [0, -0.56, 0.4, 0.34, 0.05, 1.4]]);
  for (const s of SIDES) for (const v of SIDES) {
    const y = v > 0 ? 0.66 : -0.5;
    const out = (k: number, chord: number, thick: number, z: number): Slice => slice(s * k, z, y * 0.55 + v * 0.345 * (k - 0.7), chord, thick);
    wing(h, 'x', [out(0.6, 1.55, 0.11, 1.75), out(2.6, 1.2, 0.085, 1.4), out(3.15, 1.1, 0.08, 1.3), out(3.3, 1.07, 0.078, 1.27), out(4.9, 0.72, 0.05, 0.95)], [PALE, OCHRE, DARK, PALE]);
    // engine, with its mouth in front of the wing
    h.loft('z', RING, rings(s * 1.06, y, [[-0.35, 0.4], [0.1, 0.46], [2.2, 0.47], [3.1, 0.42]]), PALE, PAINT, { open: true, smooth: 3 });
    intake(h, s * 1.06, y, -0.4, 0.4);
    nozzle(h, [s * 1.06, y, 4.25, 0.3], 1.2);
    h.loft('z', petals(18, 0.06), rings(s * 1.06, y, [[0.9, 0.49], [1.15, 0.49]]), OCHRE);
    greebles(h, [[s * 1.06, y + v * 0.48, 2.1, 0.09, 0.05, 0.5], [s * (1.06 + 0.47), y, 1.9, 0.04, 0.09, 0.4]]);
    // a long probe on every tip
    const ty = y * 0.55 + v * 0.345 * 4.2;
    h.loft('z', EIGHT, rings(s * 4.92, ty, [[-0.3, 0.08], [0.1, 0.15], [1.5, 0.15], [1.9, 0.1]]), DARK);
    h.loft('z', THIN, rings(s * 4.92, ty, [[-3.3, 0.032], [-3.0, 0.05], [-2.9, 0.032], [-0.2, 0.05]]), STEEL, METAL);
    lamp(h, s * 4.92, ty, 1.95, 0.05);
  }
}

// --- Swift: an arrowhead ---------------------------------------------------------------------------------------------------------------------------
const SWIFT: Engine[] = [[-1.0, 0.06, 4.9, 0.36], [0, 0.1, 5.15, 0.44], [1.0, 0.06, 4.9, 0.36]];
function swift(h: Hull): void {
  const SLATE: RGB = [0.15, 0.165, 0.185];
  const MINT: RGB = [0.05, 0.5, 0.4];
  h.loft('z', WEDGE, [slice(-7.6, 0, -0.08, 0.06, 0.03), slice(-5.2, 0, -0.04, 0.5, 0.2), slice(-2.4, 0, 0.02, 1.15, 0.42), slice(0.6, 0, 0.08, 1.95, 0.56), slice(3.0, 0, 0.08, 2.5, 0.56), slice(3.9, 0, 0.08, 2.35, 0.44)], SLATE, PAINT, { smooth: 4 });
  // plates laid over the wedge
  for (const s of SIDES) {
    h.loft('z', WEDGE, [slice(-4.6, s * 0.46, 0.05, 0.05, 0.03), slice(-1.8, s * 0.95, 0.2, 0.32, 0.13), slice(2.6, s * 1.75, 0.3, 0.55, 0.16), slice(3.5, s * 1.8, 0.28, 0.5, 0.12)], [0.26, 0.28, 0.3], PAINT, { smooth: 3 });
    h.loft('z', BOX, [slice(-3.9, s * 0.9, 0.03, 0.015, 0.02), slice(0.6, s * 1.99, 0.09, 0.02, 0.03), slice(3.0, s * 2.53, 0.09, 0.02, 0.03)], MINT, GLOW);
    wing(h, 'x', [slice(s * 2.0, 2.4, 0.06, 1.7, 0.1), slice(s * 3.2, 3.2, -0.05, 1.05, 0.07), slice(s * 3.35, 3.3, -0.065, 0.98, 0.065), slice(s * 4.1, 3.9, -0.14, 0.5, 0.04)], [SLATE, MINT, SLATE]);
    // fins, leaning in
    h.loft('y', BLADE, [slice(0.35, 3.3, s * 1.75, 1.1, 0.09), slice(1.1, 4.0, s * 1.56, 0.72, 0.06), slice(1.75, 4.55, s * 1.4, 0.4, 0.035)], SLATE);
    h.loft('y', BLADE, [slice(1.74, 4.55, s * 1.4, 0.43, 0.045), slice(1.83, 4.62, s * 1.375, 0.4, 0.04)], MINT);
    h.loft('y', BLADE, [slice(-0.95, 4.1, s * 2.05, 0.35, 0.03), slice(-0.2, 3.4, s * 1.9, 0.7, 0.07)], SLATE);
    // mouths under the wedge
    h.loft('z', BOX, [slice(-1.1, s * 0.72, -0.42, 0.42, 0.17), slice(2.8, s * 0.85, -0.38, 0.5, 0.2)], SLATE);
    h.loft('z', BOX, [slice(-1.13, s * 0.72, -0.42, 0.36, 0.12), slice(-1.02, s * 0.72, -0.42, 0.36, 0.12)], BLACK);
    lamp(h, s * 4.1, -0.14, 4.35, 0.05);
    greebles(h, [[s * 0.52, 0.6, 2.1, 0.06, 0.04, 0.8], [s * 1.0, 0.56, 2.9, 0.12, 0.05, 0.35], [s * 0.3, 0.66, 1.2, 0.05, 0.03, 0.25]]);
  }
  // a low slit of a cockpit
  h.loft('z', ROUND, [slice(-3.6, 0, 0.16, 0.08, 0.04), slice(-2.6, 0, 0.36, 0.34, 0.2), slice(-1.2, 0, 0.5, 0.42, 0.28), slice(0.2, 0, 0.56, 0.28, 0.16)], VISOR, METAL, { smooth: 4 });
  h.loft('z', EIGHT, [slice(-0.5, 0, 0.5, 0.36, 0.24), slice(1.4, 0, 0.56, 0.3, 0.2), slice(3.8, 0, 0.4, 0.16, 0.12)], SLATE, PAINT, { smooth: 3 });
  // the block the engines sit in
  h.loft('z', EIGHT, [slice(3.3, 0, 0.08, 1.62, 0.5), slice(4.0, 0, 0.08, 1.56, 0.46), slice(4.15, 0, 0.08, 1.48, 0.4)], DARK);
  for (const e of SWIFT) nozzle(h, e, 1.0);
  greebles(h, [[-0.52, 0.46, 4.1, 0.05, 0.05, 0.2], [0.52, 0.46, 4.1, 0.05, 0.05, 0.2], [-0.52, -0.28, 4.1, 0.05, 0.05, 0.2], [0.52, -0.28, 4.1, 0.05, 0.05, 0.2]], STEEL, METAL);
}

// --- Wren: a ball with three blades ------------------------------------------------------------------------------------------------------------------
const WREN: Engine[] = [[-0.5, 0.1, 2.75, 0.34], [0.5, 0.1, 2.75, 0.34]];
function wren(h: Hull): void {
  const MIST: RGB = [0.42, 0.47, 0.52];
  const BLUE: RGB = [0.05, 0.13, 0.36];
  const ball = (r: number, c: RGB, kind: number, a0: number, a1: number, z = -0.7): void =>
    h.loft('z', ROUND, Array.from({ length: 15 }, (_, i) => {
      const a = (a0 + ((a1 - a0) * i) / 14) * Math.PI;
      return slice(z - r * Math.cos(a), 0, 0.1, Math.max(r * Math.sin(a), 0.01), Math.max(r * Math.sin(a), 0.01));
    }), c, kind, { open: true });
  ball(1.3, MIST, PAINT, 0.23, 0.98);
  // the round window, and the frame that holds it
  ball(1.27, VISOR, METAL, 0.005, 0.25);
  for (const a of [0.1, 0.235]) ball(1.32, a > 0.2 ? DARK : STEEL, a > 0.2 ? PAINT : METAL, a, a + 0.014);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4 + 0.125) * Math.PI * 2;
    h.loft('z', THIN, [0.1, 0.15, 0.2, 0.245].map((t) => slice(-0.7 - 1.31 * Math.cos(t * Math.PI), Math.cos(a) * 1.31 * Math.sin(t * Math.PI), 0.1 + Math.sin(a) * 1.31 * Math.sin(t * Math.PI), 0.035, 0.035)), STEEL, METAL);
  }
  h.loft('z', ROUND, [slice(-0.74, 0, 0.1, 1.315, 1.315), slice(-0.58, 0, 0.1, 1.315, 1.315)], BLUE);
  // neck and engine room
  h.loft('z', EIGHT, [slice(0.2, 0, 0.1, 1.0, 0.86), slice(1.2, 0, 0.1, 0.98, 0.62), slice(1.9, 0, 0.1, 0.92, 0.5)], MIST, PAINT, { smooth: 3 });
  h.loft('z', EIGHT, [slice(1.85, 0, 0.1, 0.86, 0.45), slice(2.0, 0, 0.1, 0.82, 0.4)], DARK);
  for (const e of WREN) nozzle(h, e, 0.85);
  greebles(h, [[0, 0.72, 1.3, 0.26, 0.06, 0.4], [0, 0.56, 1.92, 0.3, 0.05, 0.1], [0, -0.34, 1.92, 0.3, 0.05, 0.1]]);
  glow(h, 0, 0.1, 2.02, 0.06, 0.16, 0.03, [1, 0.12, 0.05]);
  // one blade up, two down and out, swept back like a swallow's
  const top: [number, number, number, number][] = [[0.75, 0.5, 0.75, 0.16], [1.7, 0.75, 0.82, 0.12], [2.6, 1.15, 0.72, 0.09], [2.75, 1.22, 0.69, 0.088], [3.7, 1.85, 0.32, 0.05]];
  wing(h, 'y', top.map(([y, z, c, t]) => slice(y, z, 0, c, t)), [MIST, BLUE, DARK, BLUE]);
  for (const s of SIDES) {
    wing(h, 'x', [[0.7, 0.5, 0.75, 0.16], [1.6, 0.75, 0.82, 0.12], [2.5, 1.15, 0.72, 0.09], [2.65, 1.22, 0.69, 0.088], [3.6, 1.85, 0.32, 0.05]].map(([x, z, c, t]) => slice(s * x, z, 0.1 - (x - 0.5) * 0.36, c, t)), [MIST, BLUE, DARK, BLUE]);
    lamp(h, s * 3.6, 0.1 - 3.1 * 0.36, 2.2, 0.05);
    h.loft('z', THIN, rings(s * 0.62, -0.72, [[-2.1, 0.03], [-1.9, 0.05], [-0.9, 0.06]]), STEEL, METAL);
  }
  h.loft('z', THIN, rings(0, 3.72, [[1.6, 0.03], [1.9, 0.07], [2.3, 0.05]]), DARK);
}

// --- Pelican: a hauler -----------------------------------------------------------------------------------------------------------------------------
const PELICAN: Engine[] = SIDES.flatMap((s) => [[s * 3.35, 0.72, 5.1, 0.5], [s * 3.35, -0.5, 5.1, 0.5]] as Engine[]);
function pelican(h: Hull): void {
  const SAND: RGB = [0.5, 0.46, 0.36];
  const RUST: RGB = [0.58, 0.2, 0.05];
  h.loft('z', EIGHT, [slice(-4.4, 0, -0.1, 1.5, 0.62), slice(-3.6, 0, -0.08, 1.95, 0.8), slice(3.6, 0, -0.08, 1.95, 0.8), slice(4.5, 0, 0, 1.55, 0.62)], SAND);
  // the head, with windows all round
  h.loft('z', EIGHT, [slice(-7.0, 0, -0.1, 0.6, 0.3), slice(-6.3, 0, 0.02, 1.05, 0.56), slice(-4.9, 0, 0.2, 1.25, 0.8), slice(-3.5, 0, 0.3, 1.2, 0.84)], SAND, PAINT, { smooth: 3 });
  h.loft('z', EIGHT, [slice(-6.25, 0, 0.42, 0.72, 0.12), slice(-5.5, 0, 0.66, 0.96, 0.3), slice(-4.7, 0, 0.78, 1.0, 0.36)], VISOR, METAL);
  for (const x of [-0.62, -0.21, 0.21, 0.62]) h.loft('z', BOX, [slice(-6.28, x * 0.8, 0.52, 0.03, 0.06), slice(-5.5, x, 0.93, 0.03, 0.06), slice(-4.7, x, 1.12, 0.03, 0.06)], SAND);
  h.loft('z', EIGHT, [slice(-4.75, 0, 0.8, 1.05, 0.38), slice(-3.9, 0, 0.8, 1.0, 0.36), slice(-3.3, 0, 0.6, 0.8, 0.3)], SAND);
  h.loft('z', EIGHT, [slice(-5.95, 0, -0.08, 1.14, 0.46), slice(-5.6, 0, -0.04, 1.19, 0.52)], RUST);
  // what it carries
  const loads: RGB[] = [[0.1, 0.2, 0.3], [0.55, 0.3, 0.05], [0.3, 0.33, 0.3], [0.36, 0.08, 0.06], [0.45, 0.45, 0.43], [0.08, 0.24, 0.2]];
  for (const [i, c] of loads.entries()) {
    const [x, z] = [i % 2 ? 0.92 : -0.92, -2.0 + Math.floor(i / 2) * 2.25];
    h.loft('z', BOX, [slice(z - 1.02, x, 1.27, 0.84, 0.56), slice(z + 1.02, x, 1.27, 0.84, 0.56)], c);
    for (let k = -4; k <= 4; k++) h.loft('z', BOX, [slice(z + k * 0.22 - 0.045, x, 1.27, 0.875, 0.53), slice(z + k * 0.22 + 0.045, x, 1.27, 0.875, 0.53)], c, PAINT, { plain: true });
    for (const d of [-1.0, 1.0]) h.loft('z', BOX, [slice(z + d - 0.06, x, 1.27, 0.9, 0.6), slice(z + d + 0.06, x, 1.27, 0.9, 0.6)], DARK);
  }
  greebles(h, [[0, 1.3, 0.3, 0.05, 0.4, 3.3], [0, 0.72, 4.0, 1.2, 0.1, 0.4]], STEEL, METAL);
  for (const s of SIDES) {
    // arms to the engines
    for (const y of [0.55, -0.38]) h.loft('x', BOX, [slice(s * 1.7, 2.5, y, 1.2, 0.17), slice(s * 3.1, 2.7, y * 1.1, 0.9, 0.14)], SAND);
    h.loft('y', BOX, [slice(-0.5, 2.7, s * 3.35, 1.0, 0.13), slice(0.72, 2.7, s * 3.35, 1.0, 0.13)], DARK);
    for (const y of [0.72, -0.5]) {
      h.loft('z', RING, rings(s * 3.35, y, [[0.6, 0.6], [1.1, 0.68], [3.1, 0.7], [3.7, 0.62]]), SAND, PAINT, { open: true, smooth: 3 });
      h.loft('z', RING, rings(s * 3.35, y, [[1.5, 0.705], [1.95, 0.715]]), RUST);
      intake(h, s * 3.35, y, 0.55, 0.6);
      nozzle(h, [s * 3.35, y, 5.1, 0.5], 1.4);
      greebles(h, [[s * 4.05, y, 2.6, 0.05, 0.14, 0.6]]);
    }
    h.loft('z', BOX, [slice(-3.3, s * 1.97, -0.1, 0.05, 0.22), slice(3.3, s * 1.97, -0.1, 0.05, 0.22)], DARK);
    greebles(h, [[s * 2.03, 0.02, -2.2, 0.06, 0.16, 0.5], [s * 2.03, -0.12, -0.6, 0.06, 0.1, 0.7], [s * 2.03, 0.05, 0.9, 0.06, 0.14, 0.3], [s * 1.5, -0.86, 0, 0.1, 0.08, 2.8]]);
    for (const z of [-2.9, -1.3, 0.3]) glow(h, s * 2.03, 0.28, z, 0.02, 0.05, 0.14, [1, 0.75, 0.4]);
    lamp(h, s * 4.12, 0.72, 2.0, 0.07);
    glow(h, s * 1.1, 0.42, 4.52, 0.16, 0.04, 0.04, [1, 0.12, 0.05]);
  }
  // the door at the back, and a dish on top of the head
  h.loft('z', EIGHT, [slice(4.4, 0, -0.06, 1.2, 0.44), slice(4.62, 0, -0.06, 1.12, 0.38)], DARK);
  for (const x of [-0.5, 0, 0.5]) greebles(h, [[x, -0.06, 4.66, 0.03, 0.32, 0.03]], STEEL, METAL);
  h.loft('y', THIN, [slice(1.1, -4.1, 0.5, 0.05, 0.05), slice(1.62, -4.1, 0.5, 0.04, 0.04)], STEEL, METAL);
  h.loft('y', ROUND, [slice(1.55, -4.1, 0.5, 0.06, 0.06), slice(1.66, -4.1, 0.5, 0.3, 0.3), slice(1.8, -4.1, 0.5, 0.42, 0.42)], [0.62, 0.62, 0.6]);
  h.loft('y', THIN, [slice(1.1, -3.7, -0.6, 0.03, 0.03), slice(2.5, -3.6, -0.6, 0.01, 0.01)], DARK);
}

// --- Saucer ----------------------------------------------------------------------------------------------------------------------------------------
const SAUCER: Engine[] = SIDES.map((s) => [s * 0.9, -0.1, 4.35, 0.26] as const);
function saucer(h: Hull): void {
  const SILVER: RGB = [0.6, 0.62, 0.66];
  const VIOLET: RGB = [0.62, 0.36, 1];
  const disc = (list: readonly (readonly [y: number, r: number])[]): Slice[] => list.map(([y, r]) => slice(y, 0, 0, r, r));
  const WIDE = Array.from({ length: 48 }, (_, i) => [Math.cos((i / 48) * Math.PI * 2), Math.sin((i / 48) * Math.PI * 2)] as const);
  // two shallow bowls, rim to rim, with a dark groove between them
  h.loft('y', WIDE, disc([[-0.95, 0.9], [-0.86, 1.7], [-0.6, 2.8], [-0.3, 3.9], [-0.14, 4.5]]), SILVER, METAL, { smooth: 3 });
  h.loft('y', WIDE, disc([[-0.16, 4.36], [0.08, 4.36]]), DARK);
  h.loft('y', WIDE, disc([[0.05, 4.55], [0.16, 4.45], [0.4, 3.5], [0.66, 2.3], [0.84, 1.6]]), SILVER, METAL, { smooth: 3 });
  // rings of plates
  for (const [y, r] of [[0.47, 3.24], [0.7, 2.14]] as const) h.loft('y', WIDE, disc([[y - 0.02, r + 0.07], [y + 0.035, r - 0.03]]), DARK);
  // the dome, and who sits in it
  h.loft('y', WIDE, disc([[0.78, 1.52], [0.92, 1.5], [0.95, 1.4]]), DARK);
  h.loft('y', WIDE, disc([[0.9, 1.36], [1.25, 1.27], [1.6, 1.02], [1.85, 0.66], [1.98, 0.28], [2.0, 0.02]]), VISOR, METAL, { smooth: 4 });
  // lamps all round the rim, and the drive below
  for (let i = 0; i < 24; i++) {
    const a = ((i + 0.5) / 24) * Math.PI * 2;
    glow(h, Math.cos(a) * 4.37, -0.04, Math.sin(a) * 4.37, 0.1, 0.055, 0.1, i % 3 ? VIOLET : [1, 0.85, 0.6]);
  }
  h.loft('y', WIDE, disc([[-1.02, 0.5], [-0.98, 0.8], [-0.9, 0.95]]), VIOLET, GLOW);
  h.loft('y', WIDE, disc([[-1.0, 0.98], [-0.86, 1.2]]), DARK);
  for (const s of SIDES) {
    nozzle(h, [s * 0.9, -0.1, 4.35, 0.26], 0.7);
    lamp(h, s * 4.5, 0.02, 0, 0.07);
  }
}

export const SHIPS: readonly ShipDesign[] = [
  {
    id: 'kestrel', name: 'Kestrel', about: 'Does everything well.', speed: 1, pull: 1, turn: 1, back: 1, livery: true,
    engines: SIDES.map((s) => [s * K.x, K.y, K.z, K.r] as const), tips: SIDES.map((s) => [s * 4.76, -0.32, 4] as const), fire: [0.16, 0.45, 1],
    legs: [[0, -3.4, -0.2], [-1.5, 1.9, -0.2], [1.5, 1.9, -0.2]],
    blocks: [[[0, 0, -3.6], [0, 0.08, 3.2], 0.72], [[-K.x, K.y, -0.9], [-K.x, K.y, 2.9], 0.58], [[K.x, K.y, -0.9], [K.x, K.y, 2.9], 0.58], [[-3.2, -0.08, 1.4], [3.2, -0.08, 1.4], 0.16]],
    body: kestrel, canopy,
  },
  {
    id: 'shrike', name: 'Shrike', about: 'Four wings and four engines. A quick fighter.', speed: 1.45, pull: 1.3, turn: 1.15, back: 1,
    engines: SHRIKE, tips: SIDES.flatMap((s) => [[s * 4.92, 1.81, 2] as const, [s * 4.92, -1.72, 2] as const]), fire: [1, 0.3, 0.16],
    legs: [[0, -3.2, -0.25], [-0.7, 2.2, -0.4], [0.7, 2.2, -0.4]],
    blocks: [[[0, 0.1, -4], [0, 0.1, 3.2], 0.55], ...SHRIKE.map(([x, y]): Block => [[x, y, 0], [x, y, 3], 0.42])],
    body: shrike,
  },
  {
    id: 'swift', name: 'Swift', about: 'The fastest, but it takes wide turns.', speed: 2.2, pull: 1.5, turn: 0.7, back: 1.05,
    engines: SWIFT, tips: SIDES.map((s) => [s * 4.1, -0.14, 4.3] as const), fire: [0.1, 0.9, 0.7],
    legs: [[0, -3.0, -0.25], [-1.5, 2.2, -0.2], [1.5, 2.2, -0.2]],
    blocks: [[[0, 0, -2], [0, 0.05, 3.5], 0.5], [[-1.4, 0.05, 1.5], [-1.4, 0.05, 3.5], 0.42], [[1.4, 0.05, 1.5], [1.4, 0.05, 3.5], 0.42]],
    body: swift,
  },
  {
    id: 'wren', name: 'Wren', about: 'Small and light. Turns on the spot.', speed: 1.2, pull: 2, turn: 1.75, back: 0.85,
    engines: WREN, tips: [[-3.6, -1.02, 2.2], [3.6, -1.02, 2.2], [0, 3.7, 2.2]], fire: [0.35, 1, 0.25],
    legs: [[0, -1.5, -0.7], [-0.7, 1.3, -0.3], [0.7, 1.3, -0.3]],
    blocks: [[[0, 0.1, -0.72], [0, 0.1, -0.68], 1.2], [[0, 0.1, 0.5], [0, 0.1, 1.9], 0.6]],
    body: wren,
  },
  {
    id: 'pelican', name: 'Pelican', about: 'A big, slow hauler. Steady for looking around.', speed: 0.55, pull: 0.6, turn: 0.55, back: 1.25,
    engines: PELICAN, tips: SIDES.map((s) => [s * 4.1, 0.72, 4] as const), fire: [1, 0.55, 0.18],
    legs: [[0, -4.6, -0.4], [-1.4, 2.6, -0.6], [1.4, 2.6, -0.6]],
    blocks: [[[-0.9, 0.1, -3.4], [-0.9, 0.1, 3.6], 0.85], [[0.9, 0.1, -3.4], [0.9, 0.1, 3.6], 0.85], ...PELICAN.map(([x, y]): Block => [[x, y, 1], [x, y, 3.6], 0.6])],
    body: pelican,
  },
  {
    id: 'saucer', name: 'UFO', about: 'Nobody knows how it does that. Far faster than all the others, and it turns on a coin: a cheat.', speed: 4.5, pull: 5, turn: 2.6, back: 1.1,
    engines: SAUCER, tips: SIDES.map((s) => [s * 4.5, 0, 0.4] as const), fire: [0.62, 0.36, 1],
    legs: [[0, -2.4, -0.5], [-2.0, 1.5, -0.5], [2.0, 1.5, -0.5]],
    blocks: [[[0, 0, -2.2], [0, 0, 2.2], 0.7], [[-2.2, 0, 0], [2.2, 0, 0], 0.7]],
    body: saucer,
  },
];
export const shipOf = (id: string | null): ShipDesign => SHIPS.find((s) => s.id === id) ?? SHIPS[0];

/** The ship that was picked last, on the ground or in a battle. */
const KEY = 'galaxy-map.ship';
export const savedShip = (): ShipDesign => {
  try {
    return shipOf(localStorage.getItem(KEY));
  } catch {
    return SHIPS[0];
  }
};
export const keepShip = (d: ShipDesign): void => {
  try {
    localStorage.setItem(KEY, d.id);
  } catch { /* storage is not allowed here */ }
};

export function legs(d: ShipDesign): BufferGeometry {
  const h = new Hull();
  for (const [x, z, top] of d.legs) {
    const out = Math.sign(x) * 0.12;
    h.loft('y', ROUND, [slice(-1.0, z, x, 0.11, 0.11), slice(top, z, x, 0.12, 0.12)], DARK);
    h.loft('y', ROUND, [slice(-1.56, z, x + out, 0.055, 0.055), slice(-0.9, z, x, 0.06, 0.06)], STEEL, METAL);
    h.loft('y', THIN, [slice(-1.2, z + 0.02, x + out * 0.5, 0.035, 0.035), slice(-0.3, z + 0.62, x, 0.04, 0.04)], STEEL, METAL);
    h.loft('y', EIGHT, [slice(-1.62, z, x + out, 0.42, 0.24), slice(-1.56, z, x + out, 0.42, 0.24), slice(-1.48, z, x + out, 0.2, 0.12)], DARK);
  }
  return h.build(d.blocks);
}
