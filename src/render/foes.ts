import type { BufferGeometry } from 'three';
import { ANVIL_GUNS } from '../core/battle';
import type { RGB } from '../data/ground';
import { mulberry32 } from '../gen/rng';
import { BLACK, BLADE, BODY, BOX, DARK, EIGHT, Hull, ROUND, STEEL, THIN, bevel, slice } from './shipHull';
import { GLASS, GLOW, LAMP, METAL, PAINT } from './shipShaders';
import { glow, greebles, nozzle, type Engine, type ShipDesign } from './ships';

/** The other side's ships, made like ours: one slice after another. All invented. */

export interface Look {
  engines: readonly Engine[];
  fire: RGB;
  /** how much bigger it is drawn than it was made */
  scale: number;
  geometry(): BufferGeometry;
}
const SIDES = [-1, 1] as const;
const IRON: RGB = [0.23, 0.235, 0.25];
const SLATE: RGB = [0.13, 0.14, 0.16];
const RUST: RGB = [0.46, 0.09, 0.04];
const EMBER: RGB = [1, 0.2, 0.06];
const RING = bevel(EIGHT, 0.29);

const made = (draw: (h: Hull) => void): (() => BufferGeometry) => {
  let g: BufferGeometry | null = null;
  return () => {
    if (g) return g;
    const h = new Hull();
    draw(h);
    return (g = h.build([]));
  };
};

// --- Dart: a splinter with two blades that reach forward -----------------------------------------------------
const DART: Engine[] = [[0, 0.1, 4.6, 0.62]];
function dart(h: Hull): void {
  h.loft('z', BODY, [slice(-5.2, 0, -0.05, 0.08, 0.06), slice(-4.2, 0, 0, 0.42, 0.28), slice(-2.2, 0, 0.1, 0.86, 0.62), slice(0.2, 0, 0.15, 1.02, 0.82), slice(2.6, 0, 0.12, 0.92, 0.78), slice(3.5, 0, 0.1, 0.84, 0.72)], IRON, PAINT, { smooth: 4 });
  // one narrow eye of dark glass, and a red glow under it
  h.loft('z', ROUND, [slice(-3.5, 0, 0.3, 0.12, 0.06), slice(-2.7, 0, 0.5, 0.46, 0.26), slice(-1.5, 0, 0.74, 0.54, 0.34), slice(-0.5, 0, 0.86, 0.4, 0.24)], BLACK, GLASS, { smooth: 4 });
  glow(h, 0, -0.34, -3.4, 0.16, 0.03, 0.5, EMBER);
  for (const s of SIDES) {
    // the blade: out from the back, then long and thin toward the front
    h.loft('x', BLADE, [slice(s * 0.7, 1.6, 0.1, 1.9, 0.24), slice(s * 2.2, 1.0, 0.0, 1.5, 0.19), slice(s * 3.3, -0.2, -0.16, 1.5, 0.15)], SLATE, PAINT, { smooth: 3 });
    h.loft('z', BLADE.map(([a, b]) => [b, a] as const), [slice(-7.0, s * 2.75, -0.24, 0.02, 0.03), slice(-4.4, s * 3.1, -0.22, 0.1, 0.3), slice(-1.6, s * 3.4, -0.18, 0.2, 0.62), slice(1.0, s * 3.45, -0.1, 0.2, 0.86), slice(3.0, s * 3.2, 0.1, 0.08, 0.5)], IRON, PAINT, { smooth: 4 });
    h.loft('z', BLADE.map(([a, b]) => [b, a] as const), [slice(-1.1, s * 3.43, -0.17, 0.215, 0.69), slice(-0.5, s * 3.45, -0.15, 0.215, 0.77)], RUST);
    h.loft('z', THIN, [slice(-5.2, s * 2.96, -0.62, 0.05, 0.05), slice(-2.4, s * 3.2, -0.6, 0.1, 0.1)], STEEL, METAL);
    greebles(h, [[s * 0.82, 0.5, 1.6, 0.14, 0.1, 0.9], [s * 0.5, 0.86, 2.2, 0.1, 0.06, 0.7]]);
    h.loft('y', BLADE, [slice(0.6, 2.6, s * 0.62, 0.9, 0.09), slice(1.9, 3.6, s * 1.0, 0.35, 0.04)], SLATE);
  }
  nozzle(h, DART[0], 1.1);
}

// --- Talon: an eye held by three claws ------------------------------------------------------------------------
const TALON: Engine[] = [[-0.72, -0.05, 3.9, 0.46], [0.72, -0.05, 3.9, 0.46]];
function talon(h: Hull): void {
  // the eye: a ball in a heavy collar, with a round window
  h.loft('z', ROUND, [slice(-2.9, 0, 0, 0.72, 0.72), slice(-2.5, 0, 0, 1.18, 1.18), slice(-1.6, 0, 0, 1.52, 1.52), slice(-0.5, 0, 0, 1.56, 1.56), slice(0.6, 0, 0, 1.3, 1.3), slice(1.6, 0, 0, 1.12, 1.0)], IRON, PAINT, { smooth: 4 });
  h.loft('z', ROUND, [slice(-3.02, 0, 0, 0.02, 0.02), slice(-2.98, 0, 0, 0.4, 0.4), slice(-2.84, 0, 0, 0.74, 0.74)], BLACK, GLASS, { smooth: 2 });
  h.loft('z', ROUND, [slice(-2.96, 0, 0, 0.84, 0.84), slice(-2.72, 0, 0, 0.98, 0.98)], DARK);
  h.loft('z', BOX, [slice(-3.0, 0, 0, 0.03, 0.8), slice(-2.9, 0, 0, 0.03, 0.8)], STEEL, METAL);
  h.loft('z', BOX, [slice(-3.0, 0, 0, 0.8, 0.03), slice(-2.9, 0, 0, 0.8, 0.03)], STEEL, METAL);
  h.loft('z', RING, [slice(-1.0, 0, 0, 1.66, 1.66), slice(-0.4, 0, 0, 1.7, 1.7)], DARK);
  h.loft('z', BODY, [slice(0.9, 0, 0, 1.3, 0.94), slice(2.7, 0, -0.05, 1.32, 0.7), slice(3.3, 0, -0.05, 1.2, 0.56)], SLATE);
  for (let i = 0; i < 3; i++) {
    const a = Math.PI / 2 + (i * Math.PI * 2) / 3;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    // a claw: from the collar out, then curving to the front. Square slices, so it can point any way
    const at = (z: number, r: number, w: number): ReturnType<typeof slice> => slice(z, c * r, s * r, w * (0.35 + 0.65 * Math.abs(c)), w * (0.35 + 0.65 * Math.abs(s)));
    h.loft('z', EIGHT, [at(-6.4, 2.5, 0.05), at(-5.0, 3.1, 0.24), at(-3.0, 3.62, 0.46), at(-0.8, 3.74, 0.66), at(1.2, 3.3, 0.72), at(2.6, 2.5, 0.5)], IRON, PAINT, { smooth: 4 });
    h.loft('z', EIGHT, [at(-4.3, 3.3, 0.4), at(-3.7, 3.46, 0.46)], RUST);
    h.loft('z', BOX, [at(-0.9, 1.9, 0.5), at(-0.2, 2.5, 0.95), at(0.9, 2.5, 0.95), at(1.5, 1.9, 0.5)], DARK);
    h.loft('z', THIN, [at(-5.4, 2.72, 0.09), at(-2.2, 3.3, 0.13)], STEEL, METAL);
    h.loft('z', THIN, [at(-5.52, 2.7, 0.05), at(-5.4, 2.72, 0.08)], EMBER, LAMP);
  }
  glow(h, 0, 0.62, 2.9, 0.5, 0.03, 0.22, EMBER);
  for (const e of TALON) nozzle(h, e, 1.0);
}

// --- Anvil: a warship of 400 m -------------------------------------------------------------------------------
const ANVIL: Engine[] = [[-30, 0, 198, 13], [30, 0, 198, 13], [0, 9, 200, 11], [0, -12, 198, 8]];
function anvil(h: Hull): void {
  const r = mulberry32(411);
  const PALE: RGB = [0.36, 0.36, 0.37];
  h.loft('z', BODY, [slice(-128, 0, 0, 30, 10), slice(-90, 0, 0, 38, 15), slice(-30, 0, 0, 46, 20), slice(60, 0, 0, 54, 23), slice(150, 0, 0, 56, 25), slice(180, 0, 0, 48, 21)], PALE, PAINT, { smooth: 3 });
  h.loft('z', BODY, [slice(179, 0, 0, 46, 20), slice(188, 0, 0, 42, 17)], DARK);
  // armour laid over it, in steps
  h.loft('z', BODY, [slice(-62, 0, 1.5, 34, 20.5), slice(28, 0, 2, 42, 23.5)], IRON);
  h.loft('z', BODY, [slice(40, 0, 2, 46, 25), slice(138, 0, 2, 48, 27.5)], IRON);
  for (const s of SIDES) {
    // the two prongs of the bow, with the big gun's rails between them
    h.loft('z', BODY, [slice(-208, s * 21, 0, 4, 3), slice(-196, s * 22, 0, 9, 7), slice(-140, s * 23, 0, 14, 11), slice(-70, s * 24, 0, 18, 15)], PALE, PAINT, { smooth: 3 });
    h.loft('z', BODY, [slice(-172, s * 22.5, 0, 12.6, 9.8), slice(-164, s * 22.6, 0, 13.2, 10.2)], RUST);
    h.loft('z', BOX, [slice(-190, s * 9.5, 0, 1.6, 2.4), slice(-120, s * 9, 0, 2.2, 3)], STEEL, METAL);
    glow(h, s * 7.2, 0, -150, 0.25, 0.9, 34, EMBER);
    // a deep groove along each side, full of machines
    h.loft('z', BOX, [slice(-74, s * 41, -1.5, 4, 3.4), slice(40, s * 50.5, -1.5, 4, 3.8), slice(160, s * 54.5, -1.5, 3, 3.8)], BLACK);
    for (let i = 0; i < 70; i++) {
      const z = -70 + 228 * ((i + r()) / 70);
      const x = z < 40 ? 41 + ((z + 74) / 114) * 9.5 : 50.5 + ((z - 40) / 120) * 4;
      greebles(h, [[s * (x + 3.4), -1.5 + (r() - 0.5) * 5, z, 0.6 + r(), 0.5 + 1.2 * r(), 0.7 + 1.6 * r()]], r() < 0.3 ? STEEL : DARK);
    }
    // fins under the engines
    h.loft('y', BLADE, [slice(-16, 150, s * 30, 30, 2.4), slice(-44, 172, s * 42, 14, 1)], IRON);
    h.loft('x', BLADE, [slice(s * 50, 140, -6, 34, 2.6), slice(s * 92, 168, -14, 14, 1)], IRON);
    h.loft('x', BLADE, [slice(s * 84, 163, -12.2, 18.4, 1.6), slice(s * 88, 165.4, -13.1, 16.2, 1.4)], RUST);
  }
  // spine, tower and bridge
  h.loft('z', EIGHT, [slice(-44, 0, 24, 9, 4), slice(-20, 0, 27, 14, 6), slice(150, 0, 30, 17, 8), slice(168, 0, 27, 12, 5)], PALE);
  h.loft('y', BOX, [slice(32, 92, 0, 26, 13), slice(50, 98, 0, 17, 9), slice(60, 101, 0, 12, 7)], IRON);
  h.loft('x', BOX, [slice(-27, 100, 63, 7, 3.6), slice(27, 100, 63, 7, 3.6)], PALE);
  glow(h, 0, 63.6, 92.6, 20, 0.5, 0.5, [1, 0.85, 0.6]);
  for (const s of SIDES) h.loft('y', ROUND, [slice(66, 102, s * 14, 3, 3), slice(69.5, 102, s * 14, 2.6, 2.6), slice(71, 102, s * 14, 1, 1)], DARK);
  h.loft('y', THIN, [slice(66, 105, 0, 0.7, 0.7), slice(88, 106, 0, 0.15, 0.15)], STEEL, METAL);
  // roofs, hatches and pipes on every deck
  for (let i = 0; i < 200; i++) {
    const z = -56 + 216 * r();
    const x = (r() - 0.5) * 50;
    // how high the hull is there: it gets lower toward the bow and toward its sides
    const k = Math.max(0, Math.min(1, (z + 90) / 240));
    const round = (1 - Math.min(0.95, Math.abs(x) / (38 + 18 * k)) ** 2.5) ** 0.4;
    const spine = Math.abs(x) < 15 && z > -20;
    const below = r() > 0.7;
    const y = below ? -(15 + 10 * k) * round : spine ? 31 + 5 * ((z + 20) / 170) : (17 + 10.5 * k) * round;
    if (Math.abs(x) < 20 && z > 62 && z < 122) continue;
    greebles(h, [[x, y, z, 0.6 + 2.6 * r(), 0.4 + 1.5 * r() ** 2, 0.8 + 4 * r()]], r() < 0.25 ? STEEL : r() < 0.5 ? IRON : DARK);
  }
  // the hangar: a lit slot in the belly
  h.loft('z', BOX, [slice(-20, 0, -23.5, 15, 1.4), slice(50, 0, -25.5, 15, 1.4)], BLACK);
  glow(h, 0, -25.6, 15, 11, 0.3, 30, [0.5, 0.75, 1]);
  for (const [x, y, z] of ANVIL_GUNS) {
    const up = Math.sign(y);
    h.loft('y', EIGHT, [slice(y - up * 3, z, x, 6, 6), slice(y + up * 1.2, z, x, 5, 5), slice(y + up * 3.4, z - 0.6, x, 3, 3.2)], DARK);
    for (const s of SIDES) h.loft('z', THIN, [slice(z - 13, x + s * 1.3, y + up * 1.6, 0.42, 0.42), slice(z - 2, x + s * 1.3, y + up * 1.4, 0.6, 0.6)], STEEL, METAL);
  }
  for (const e of ANVIL) nozzle(h, e, e[3] * 0.9);
}

export const FOES = {
  dart: { engines: DART, fire: [1, 0.3, 0.1], scale: 1.5, geometry: made(dart) },
  talon: { engines: TALON, fire: [1, 0.22, 0.08], scale: 1.6, geometry: made(talon) },
  anvil: { engines: ANVIL, fire: [1, 0.42, 0.16], scale: 1, geometry: made(anvil) },
} as const satisfies Record<string, Look>;

const ours = new Map<string, Look>();
/** One of our own ships, glass and all in one piece. */
export function friend(d: ShipDesign): Look {
  let l = ours.get(d.id);
  if (!l) {
    let g: BufferGeometry | null = null;
    ours.set(d.id, (l = {
      engines: d.engines, fire: d.fire, scale: 1,
      geometry: () => {
        if (g) return g;
        const h = new Hull();
        d.body(h);
        d.canopy?.(h);
        return (g = h.build(d.blocks));
      },
    }));
  }
  return l;
}
