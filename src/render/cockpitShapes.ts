import { BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, EllipseCurve, Euler, LatheGeometry, Matrix4, Quaternion, Shape, ShapeGeometry, SphereGeometry, Vector2, Vector3 } from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { RGB } from '../data/ground';
import { mulberry32 } from '../gen/rng';
import { BOX } from './shipHull';

/** The pilot's place of each ship, seen from the seat. Metres; your eyes are at 0, 0, 0 and look along -z. */

/** What a surface is made of, in the fourth value of aColor. */
export const [SHELL, PADDED, STEEL, LIT, DISPLAY, KNOB, LEVER] = [0, 1, 2, 3, 4, 5, 6];

export interface Cabin {
  /** half sizes of the glass dome: across, up, forward */
  dome: readonly [number, number, number];
  /** the bars of the canopy, as lines of (turn, rise) in degrees, and how wide each is, m */
  bars: readonly { line: readonly (readonly [number, number])[]; wide: number }[];
  shell: RGB;
  pad: RGB;
  /** painted parts */
  paint: RGB;
}
/** The rim on which the glass stands. */
export const SILL = -0.235;
const DEG = Math.PI / 180;

/** A point of the glass. */
export function onDome([rx, ry, rz]: readonly [number, number, number], turn: number, rise: number, out = new Vector3()): Vector3 {
  const [a, e] = [turn * DEG, rise * DEG];
  return out.set(rx * Math.sin(a) * Math.cos(e), SILL + ry * Math.sin(e), -rz * Math.cos(a) * Math.cos(e));
}

const both = (line: readonly (readonly [number, number])[], wide: number): Cabin['bars'] => [1, -1].map((s) => ({ line: line.map(([a, e]) => [a * s, e] as const), wide }));
/** One bar from the left rim over the middle to the right one; `line` is the right half, ending at turn 0. */
const arch = (line: readonly (readonly [number, number])[], wide: number): Cabin['bars'][number] => ({ line: [...line, ...line.slice(0, -1).reverse().map(([a, e]) => [-a, e] as const)], wide });
/** A ring round the middle of the view, `r` degrees wide; the part below the rim is left out. */
function ring(r: number, up: number, wide: number): Cabin['bars'][number] {
  const line: [number, number][] = [];
  for (let i = 0; i <= 40; i++) {
    const t = (-28 + (236 * i) / 40) * DEG;
    line.push([Math.cos(t) * r * 1.08, up + Math.sin(t) * r]);
  }
  return { line, wide };
}
export const CABINS: Record<string, Cabin> = {
  // a fighter's windscreen: two thin posts and a hoop over your head
  kestrel: { dome: [0.76, 0.86, 1.25], shell: [0.2, 0.21, 0.225], pad: [0.05, 0.052, 0.058], paint: [0.5, 0.13, 0.05],
    bars: [...both([[30, 0], [25, 22], [17, 46], [11, 62]], 0.03), arch([[58, 0], [54, 20], [44, 42], [24, 60], [0, 65]], 0.055)] },
  // flat panes in a heavy frame
  shrike: { dome: [0.74, 0.8, 1.2], shell: [0.3, 0.29, 0.27], pad: [0.07, 0.06, 0.05], paint: [0.55, 0.1, 0.05],
    bars: [...both([[24, 0], [19, 17], [14, 32]], 0.042), { line: [[-60, 30], [-36, 32], [-14, 32.5], [0, 33], [14, 32.5], [36, 32], [60, 30]], wide: 0.042 }, ...both([[62, 0], [59, 30], [52, 60]], 0.06), { line: [[0, 33], [0, 60], [0, 85]], wide: 0.035 }] },
  // almost all glass
  swift: { dome: [0.8, 0.8, 1.5], shell: [0.42, 0.44, 0.45], pad: [0.055, 0.07, 0.075], paint: [0.06, 0.36, 0.3],
    bars: [arch([[66, 0], [50, 17], [32, 31], [12, 42], [0, 45]], 0.032)] },
  // a round window
  wren: { dome: [0.74, 0.84, 1.1], shell: [0.17, 0.18, 0.17], pad: [0.05, 0.055, 0.05], paint: [0.2, 0.42, 0.1],
    bars: [ring(25, 10, 0.05), ...[30, 62, 90, 118, 150].map((t) => ({ line: [25, 38, 52, 66, 79].map((r) => [Math.cos(t * DEG) * r * 1.1, 10 + Math.sin(t * DEG) * r] as const), wide: 0.03 }))] },
  // a dome of glass with hardly a frame
  saucer: { dome: [0.95, 0.95, 1.2], shell: [0.34, 0.34, 0.38], pad: [0.06, 0.055, 0.075], paint: [0.36, 0.2, 0.6],
    bars: [arch([[80, 0], [66, 20], [42, 46], [16, 62], [0, 66]], 0.03)] },
  // the wide windows of a hauler
  pelican: { dome: [0.92, 0.8, 1.3], shell: [0.36, 0.35, 0.31], pad: [0.085, 0.07, 0.052], paint: [0.6, 0.3, 0.04],
    bars: [...both([[17, 0], [16, 24], [15, 62], [10, 84]], 0.04), ...both([[43, 0], [41, 24], [36, 62], [24, 84]], 0.045), ...both([[70, 0], [66, 24], [60, 62], [40, 84]], 0.05), { line: Array.from({ length: 15 }, (_, i) => [-84 + 12 * i, 24] as const), wide: 0.045 }] },
};

/** Where the three screens sit: middle, turn to the side, half width, half height. They lean back to face you. */
export const SCREENS = [
  { x: 0, y: -0.398, z: -0.806, turn: 0, w: 0.172, h: 0.086 },
  { x: -0.318, y: -0.398, z: -0.775, turn: 0.3, w: 0.088, h: 0.086 },
  { x: 0.318, y: -0.398, z: -0.775, turn: -0.3, w: 0.088, h: 0.086 },
] as const;
const LEAN = -0.43;

/** a bar's cut, its corners taken off once */
const ROUNDED = BOX.flatMap((a, i) => {
  const [b, c] = [BOX[(i + BOX.length - 1) % BOX.length], BOX[(i + 1) % BOX.length]];
  return [b, c].map((q) => [a[0] + (q[0] - a[0]) * 0.22, a[1] + (q[1] - a[1]) * 0.22] as const);
});
/** Work that is done a little at a time, so that the picture doesn't stop meanwhile. */
export type Slow<T> = Generator<undefined, T, undefined>;
/** Collects parts, each with its colour and what it is made of. */
class Maker {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly uv: number[] = [];
  readonly col: number[] = [];

  add(g: BufferGeometry, at: Matrix4 | null, colour: RGB, kind = SHELL, uv?: (i: number, a: number, b: number) => [number, number]): void {
    const flat = g.index ? g.toNonIndexed() : g;
    if (!flat.getAttribute('normal')) flat.computeVertexNormals();
    if (at) flat.applyMatrix4(at);
    const [p, n, t] = ['position', 'normal', 'uv'].map((k) => flat.getAttribute(k));
    for (let i = 0; i < p.count; i++) {
      this.pos.push(p.getX(i), p.getY(i), p.getZ(i));
      this.nor.push(n.getX(i), n.getY(i), n.getZ(i));
      this.uv.push(...(uv ? uv(i, t?.getX(i) ?? 0, t?.getY(i) ?? 0) : [0, 0]));
      this.col.push(...colour, kind);
    }
  }
  /** A box with rounded edges. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, colour: RGB, kind = SHELL, turn?: Euler, r = 0.006): void {
    this.add(new RoundedBoxGeometry(w, h, d, 2, Math.min(r, 0.45 * Math.min(w, h, d))), place(x, y, z, turn), colour, kind);
  }
  /** A bar along a line; `out`: which way its back points. */
  sweep(line: readonly Vector3[], out: (p: Vector3, i: number) => Vector3, wide: number, deep: number, colour: RGB, kind = SHELL, sink = 0): void {
    const o = wide < 0.02 ? BOX : ROUNDED;
    const pos: number[] = [];
    const idx: number[] = [];
    line.forEach((p, i) => {
      const along = line[Math.min(i + 1, line.length - 1)].clone().sub(line[Math.max(0, i - 1)]).normalize();
      const up = out(p, i);
      up.addScaledVector(along, -up.dot(along)).normalize();
      const side = new Vector3().crossVectors(along, up);
      for (const [a, b] of o) {
        const q = p.clone().addScaledVector(side, (a * wide) / 2).addScaledVector(up, (b * deep) / 2 - sink);
        pos.push(q.x, q.y, q.z);
      }
      if (!i) return;
      const n = o.length;
      for (let j = 0; j < n; j++) {
        const [a, b, c, d] = [(i - 1) * n + j, (i - 1) * n + ((j + 1) % n), i * n + j, i * n + ((j + 1) % n)];
        idx.push(a, b, c, b, d, c);
      }
    });
    this.add(solid(pos, idx), null, colour, kind);
  }
  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(this.uv), 2));
    g.setAttribute('aColor', new BufferAttribute(new Float32Array(this.col), 4));
    return g;
  }
}
function solid(pos: number[], idx: number[], crease = 0.5): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  return toCreasedNormals(g, crease);
}
const place = (x: number, y: number, z: number, turn = new Euler()): Matrix4 => new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(turn), new Vector3(1, 1, 1));
/** The line through some points, in `n` steps along a smooth curve. */
function smoothLine(dome: Cabin['dome'], line: Cabin['bars'][number]['line'], n = Math.max(30, line.length * 6)): Vector3[] {
  const at = (i: number): readonly [number, number] => line[Math.max(0, Math.min(line.length - 1, i))];
  return Array.from({ length: n + 1 }, (_, k) => {
    const t = (k / n) * (line.length - 1);
    const i = Math.min(line.length - 2, Math.floor(t));
    const f = t - i;
    const c = [0, 1].map((j) => {
      const [a, b, d, e] = [at(i - 1)[j], at(i)[j], at(i + 1)[j], at(i + 2)[j]];
      return 0.5 * (2 * b + (d - a) * f + (2 * a - 5 * b + 4 * d - e) * f * f + (3 * b - a - 3 * d + e) * f ** 3);
    });
    return onDome(dome, c[0], c[1]);
  });
}

/** How far the dash comes round toward you at the sides. */
const wrap = (x: number): number => 0.42 * x * x;
/** The cut through the dash, from the foot of the window over the hood and down the face: forward, up. */
const HOOD: readonly (readonly [number, number])[] = [[-1.32, -0.3], [-1.12, -0.268], [-0.96, -0.258], [-0.86, -0.262], [-0.81, -0.27], [-0.792, -0.279], [-0.79, -0.288], [-0.8, -0.296], [-0.83, -0.3], [-0.875, -0.303]];
const FACE: readonly (readonly [number, number])[] = [[-0.875, -0.3], [-0.87, -0.308], [-0.744, -0.572], [-0.735, -0.59], [-0.735, -0.9]];

function dash(m: Maker, wide: number, line: typeof HOOD, colour: RGB, kind: number): void {
  const pos: number[] = [];
  const idx: number[] = [];
  const n = 48;
  for (let i = 0; i <= n; i++) {
    const x = ((i / n) * 2 - 1) * wide;
    // the hood has a hump over the middle screen
    for (const [z, y] of line) pos.push(x, y + (line === HOOD && z > -1.2 ? 0.02 * Math.exp(-((x / 0.24) ** 4)) : 0), z + wrap(x));
    if (!i) continue;
    for (let j = 0; j < line.length - 1; j++) {
      const [a, b] = [(i - 1) * line.length + j, i * line.length + j];
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  m.add(solid(pos, idx, 0.7), null, colour, kind);
}
/** A flat plate with round corners and, if you like, a hole. */
function plate(w: number, h: number, r: number, hole?: readonly [number, number, number]): BufferGeometry {
  const ring_ = (w2: number, h2: number, r2: number): Vector2[] => [[1, 1, 0], [-1, 1, 90], [-1, -1, 180], [1, -1, 270]].flatMap(([x, y, a]) => new EllipseCurve(x * (w2 - r2), y * (h2 - r2), r2, r2, a * DEG, (a + 90) * DEG).getPoints(5));
  const s = new Shape(ring_(w, h, r));
  if (hole) s.holes.push(new Shape(ring_(...hole)));
  return new ShapeGeometry(s);
}

/** A screen in its frame, with a row of keys below it. `n`: which of the three. */
function screen(m: Maker, n: number, c: Cabin): void {
  const s = SCREENS[n];
  const at = new Matrix4().makeTranslation(s.x, s.y, s.z).multiply(new Matrix4().makeRotationFromEuler(new Euler(LEAN, s.turn, 0, 'YXZ')));
  const put = (x: number, y: number, z: number): Matrix4 => at.clone().multiply(new Matrix4().makeTranslation(x, y, z));
  const frame: RGB = [0.055, 0.057, 0.062];
  const rim = 0.016;
  // the frame: four bars round the glass, and the glass a little behind them
  for (const [x, y, w, h] of [[0, s.h + rim / 2, 2 * s.w + 2 * rim, rim], [0, -s.h - rim / 2, 2 * s.w + 2 * rim, rim], [-s.w - rim / 2, 0, rim, 2 * s.h], [s.w + rim / 2, 0, rim, 2 * s.h]]) m.add(new RoundedBoxGeometry(w, h, 0.034, 1, 0.005), put(x, y, -0.005), frame, SHELL);
  m.add(plate(s.w + 0.002, s.h + 0.002, 0.008), put(0, 0, 0.002), [n, 0, 0], DISPLAY, (_, a, b) => [(a / (s.w + 0.002) + 1) / 2, (b / (s.h + 0.002) + 1) / 2]);
  const keys = n ? 4 : 8;
  for (let i = 0; i < keys; i++) m.add(new RoundedBoxGeometry(0.019, 0.011, 0.014, 1, 0.003), put(((i + 0.5) / keys - 0.5) * 2 * s.w * 0.96, -s.h - 0.031, 0.006), (i + n) % 5 ? [0.1, 0.1, 0.108] : c.paint, KNOB);
  for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) m.add(new CylinderGeometry(0.0032, 0.0036, 0.003, 10).rotateX(Math.PI / 2), put(x * (s.w + rim / 2), y * (s.h + rim / 2), 0.0125), [0.4, 0.4, 0.4], STEEL);
}

const knob = (r: number, h: number): BufferGeometry => new LatheGeometry([[0, h], [r * 0.72, h], [r * 0.84, h * 0.94], [r * 0.9, h * 0.8], [r, h * 0.12], [r * 1.18, 0]].map(([x, y]) => new Vector2(x, y)).reverse(), 20);
/** A small lamp. Its number goes in the red channel, so that the shader knows when it is lit. */
export const LAMPS = ['gear', 'boost', 'low', 'fire', 'hit', 'power'] as const;

/** Small things on a flat top: switches, knobs, keys and lamps. */
function controls(m: Maker, on: (x: number, y: number, h?: number) => Matrix4, w: number, d: number, c: Cabin, seed: number): void {
  const r = mulberry32(seed);
  const rows = Math.round(d / 0.052);
  for (let j = 0; j < rows; j++) {
    const y = ((j + 0.5) / rows - 0.5) * d;
    const kind = r();
    const n = kind < 0.25 ? 3 : 5;
    for (let i = 0; i < n; i++) {
      const x = ((i + 0.5) / n - 0.5) * w * 0.84;
      if (kind < 0.25) {
        m.add(knob(0.0125, 0.016), on(x, y), [0.07, 0.07, 0.075], KNOB);
        m.add(new BoxGeometry(0.002, 0.0015, 0.01), on(x, y - 0.006, 0.0165), [0.8, 0.78, 0.72], SHELL);
      } else if (kind < 0.6) {
        // a toggle: collar and lever
        m.add(new CylinderGeometry(0.0055, 0.0062, 0.005, 12), on(x, y, 0.0025), [0.45, 0.45, 0.44], STEEL);
        const lean = (r() < 0.7 ? -1 : 1) * 0.42;
        m.add(new CylinderGeometry(0.0028, 0.0017, 0.022, 10).translate(0, 0.011, 0), on(x, y, 0.003).multiply(new Matrix4().makeRotationX(lean)), [0.62, 0.62, 0.6], STEEL);
      } else {
        const lit = r() < 0.3;
        m.add(new RoundedBoxGeometry(0.02, 0.01, 0.016, 1, 0.003), on(x, y, 0.004), lit ? [5, 0, 0] : r() < 0.14 ? c.paint : [0.11, 0.11, 0.118], lit ? LIT : KNOB);
      }
    }
  }
}

/** Everything that stands still. */
export function* cabin(c: Cabin): Slow<BufferGeometry> {
  const m = new Maker();
  const [rx, , rz] = c.dome;
  const wide = rx * 0.99;
  const dark = c.shell.map((v) => v * 0.55) as RGB;
  dash(m, wide, HOOD, c.pad, PADDED);
  dash(m, wide, FACE, dark, SHELL);
  // a seam with a bead along the edge of the hood
  const edge = Array.from({ length: 61 }, (_, i) => {
    const x = ((i / 60) * 2 - 1) * wide;
    return new Vector3(x, -0.2665 + 0.02 * Math.exp(-((x / 0.24) ** 4)), -0.822 + wrap(x));
  });
  m.sweep(edge, () => new Vector3(0, 1, 0), 0.006, 0.006, c.pad.map((v) => v * 2.2) as RGB, PADDED);
  // a painted band under it, in the ship's colour
  m.sweep(edge.map((p) => new Vector3(p.x, p.y - 0.033, p.z - 0.048)), () => new Vector3(0, 0, 1), 0.007, 0.007, c.paint, KNOB);
  // --- the panes' bars, each with a rubber seal behind and bolts in it ---
  const centre = new Vector3(0, SILL, 0);
  const out = (p: Vector3): Vector3 => p.clone().sub(centre).multiply(new Vector3(1 / rx ** 2, 1 / c.dome[1] ** 2, 1 / rz ** 2)).normalize();
  for (const b of c.bars) {
    yield;
    const line = smoothLine(c.dome, b.line);
    m.sweep(line, out, b.wide * 1.5, 0.008, [0.018, 0.018, 0.02], PADDED, -0.004);
    m.sweep(line, out, b.wide, b.wide * 0.85, c.shell, SHELL, b.wide * 0.4);
    m.sweep(line, out, b.wide * 0.42, 0.006, dark, PADDED, b.wide * 0.83);
    let since = 0.03;
    for (let i = 1; i < line.length; i++) {
      since += line[i].distanceTo(line[i - 1]);
      if (since < 0.075) continue;
      since = 0;
      const n = out(line[i]);
      const side = new Vector3().crossVectors(line[i].clone().sub(line[i - 1]), n).normalize();
      for (const s of [-1, 1]) m.add(new CylinderGeometry(0.0034, 0.004, 0.003, 8).applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), n.clone().negate())), place(...line[i].clone().addScaledVector(n, -b.wide * 0.83).addScaledVector(side, s * b.wide * 0.33).toArray()), [0.42, 0.42, 0.41], STEEL);
    }
  }
  // --- the rim and the walls below it ---
  const rim = Array.from({ length: 81 }, (_, i) => onDome(c.dome, -122 + (244 * i) / 80, 0));
  const level = (p: Vector3): Vector3 => new Vector3(p.x, 0, p.z).normalize();
  m.sweep(rim, level, 0.05, 0.075, c.shell, SHELL, 0.01);
  m.sweep(rim.map((p) => p.clone().setY(SILL - 0.045)), level, 0.055, 0.05, c.pad, PADDED, 0.012);
  const pos: number[] = [];
  const idx: number[] = [];
  const down = [[0, 0.995], [-0.06, 0.985], [-0.065, 0.96], [-0.3, 0.93], [-0.75, 0.86]];
  rim.forEach((p, i) => {
    for (const [y, k] of down) pos.push(p.x * k, SILL + y, p.z * k);
    if (i) for (let j = 0; j < down.length - 1; j++) {
      const [a, b] = [(i - 1) * down.length + j, i * down.length + j];
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  });
  m.add(solid(pos, idx), null, c.shell, SHELL);
  yield;
  for (const s of [-1, 1]) {
    yield;
    // ribs on the wall, a handle, and a pipe
    for (const t of [66, 84, 102]) {
      const p = onDome(c.dome, s * t, 0);
      m.box(p.x * 0.955, SILL - 0.2, p.z * 0.955, 0.03, 0.27, 0.045, dark, SHELL, new Euler(0, -s * (t - 90) * DEG, 0));
    }
    m.sweep(Array.from({ length: 21 }, (_, i) => onDome([rx * 0.9, 1, rz * 0.9], s * (56 + 2.6 * i), 0).setY(SILL - 0.13 - 0.01 * Math.sin(i * 0.5))), level, 0.014, 0.014, [0.36, 0.2, 0.07], STEEL);
    // --- the side console ---
    const x = s * (rx * 0.9 - 0.13);
    const tilt = new Euler(0.16, 0, s * 0.12);
    m.box(x, -0.6, -0.35, 0.25, 0.2, 0.82, dark, SHELL, tilt, 0.02);
    m.box(x, -0.5, -0.35, 0.225, 0.012, 0.78, c.shell.map((v) => v * 0.62) as RGB, SHELL, tilt, 0.004);
    const top = place(x, -0.494, -0.35, tilt);
    for (const [z, d, seed] of [[0.06, 0.3, 5], [0.3, 0.14, 9]]) controls(m, (a, b, h = 0) => top.clone().multiply(new Matrix4().makeTranslation(a, h, z + b)), 0.2, d, c, seed + s * 2 + 40 * rz);
    // the gate in which the lever or the stick moves
    m.add(new RoundedBoxGeometry(0.1, 0.014, 0.2, 1, 0.006), top.clone().multiply(new Matrix4().makeTranslation(0, 0.004, -0.22)), [0.05, 0.05, 0.055], SHELL);
    // dials beside the screens
    for (const [k, y] of [[0, -0.352], [1, -0.44]]) {
      const dx = s * 0.487;
      const at = place(dx, y, -0.77 + 0.155 - (y + 0.415) * -0.42, new Euler(LEAN, -s * 0.55, 0, 'YXZ'));
      m.add(new LatheGeometry([[0.0375, -0.006], [0.0385, 0.006], [0.036, 0.0085], [0.0325, 0.007], [0.0315, 0]].map(([a, b]) => new Vector2(a, b)), 36).rotateX(Math.PI / 2), at, [0.3, 0.3, 0.3], STEEL);
      m.add(plate(0.032, 0.032, 0.0319), at.clone().multiply(new Matrix4().makeTranslation(0, 0, 0.0015)), [3 + k + (s > 0 ? 2 : 0), 0, 0], DISPLAY, (_, a, b) => [a / 0.064 + 0.5, b / 0.064 + 0.5]);
    }
    // keys between the screens
    for (let j = 0; j < 5; j++) m.add(new RoundedBoxGeometry(0.014, 0.014, 0.012, 1, 0.003), place(s * 0.2, -0.333 - 0.03 * j, -0.8335 + 0.0138 * j + wrap(0.2), new Euler(LEAN, 0, 0)), j === 1 ? [5, 0, 0] : [0.1, 0.1, 0.108], j === 1 ? LIT : KNOB);
  }
  for (let n = 0; n < 3; n++) screen(m, n, c);
  // warning lamps under the hood
  for (let i = 0; i < 5; i++) m.add(new RoundedBoxGeometry(0.03, 0.009, 0.006, 1, 0.002), place((i - 2) * 0.037, -0.2985, -0.846, new Euler(-0.2, 0, 0)), [i, 0, 0], LIT);
  // knees, belts and floor aren't seen; a dark floor keeps the light out
  m.add(new BoxGeometry(2, 0.02, 2.4), place(0, -0.92, -0.2), [0.03, 0.03, 0.03], SHELL);
  return yield* finish(m);
}
/** The lever for the engines, which turns about 0, 0, 0. */
export function* throttle(c: Cabin): Slow<BufferGeometry> {
  const m = new Maker();
  m.box(0, 0.05, 0, 0.016, 0.12, 0.022, [0.42, 0.42, 0.41], STEEL);
  m.add(new SphereGeometry(0.5, 24, 16).scale(0.052, 0.046, 0.088), place(0, 0.118, 0), c.pad, LEVER);
  m.box(0, 0.118, -0.03, 0.058, 0.03, 0.034, [0.08, 0.08, 0.085], LEVER, undefined, 0.012);
  m.add(knob(0.008, 0.009), place(0.014, 0.137, 0.008), c.paint, KNOB);
  m.add(knob(0.007, 0.007), place(-0.012, 0.139, -0.008), [0.3, 0.3, 0.3], KNOB);
  return yield* finish(m);
}
/** The stick you steer with. */
export function* stick(c: Cabin): Slow<BufferGeometry> {
  const m = new Maker();
  // a rubber boot, a shaft and a grip with a hat switch and a trigger
  m.add(new LatheGeometry([[0.05, 0], [0.046, 0.008], [0.041, 0.006], [0.036, 0.016], [0.031, 0.014], [0.026, 0.024], [0.021, 0.022], [0.016, 0.034], [0, 0.036]].map(([a, b]) => new Vector2(a, b)), 28), null, [0.03, 0.03, 0.032], PADDED);
  m.add(new CylinderGeometry(0.01, 0.011, 0.07, 14), place(0, 0.05, 0), [0.4, 0.4, 0.4], STEEL);
  m.add(new LatheGeometry([[0, 0.07], [0.026, 0.07], [0.028, 0.076], [0.02, 0.084], [0.0185, 0.1], [0.021, 0.122], [0.0185, 0.15], [0.022, 0.17], [0.0265, 0.184], [0.025, 0.2], [0.016, 0.21], [0, 0.212]].map(([a, b]) => new Vector2(a, b)), 26).scale(1, 1, 1.3), new Matrix4().makeRotationX(0.16), c.pad, LEVER);
  const head = new Matrix4().makeRotationX(0.16);
  m.add(knob(0.0075, 0.008), head.clone().multiply(new Matrix4().makeTranslation(0.008, 0.207, 0.012)), c.paint, KNOB);
  m.add(knob(0.006, 0.01), head.clone().multiply(new Matrix4().makeTranslation(-0.009, 0.206, -0.004)), [0.32, 0.32, 0.32], KNOB);
  m.add(new RoundedBoxGeometry(0.01, 0.03, 0.012, 1, 0.004), head.clone().multiply(new Matrix4().makeTranslation(0, 0.168, -0.031)), c.paint, KNOB);
  return yield* finish(m);
}
/** Where the two stand. */
export const standing = (c: Cabin, s: -1 | 1): Matrix4 => place(s * (c.dome[0] * 0.9 - 0.13), -0.49, -0.35, new Euler(0.16, 0, s * 0.12)).multiply(new Matrix4().makeTranslation(0, 0.01, -0.22));

/** Your helmet, shoulders and the back of the seat: only their shadow is seen. */
export function pilot(): BufferGeometry {
  const m = new Maker();
  m.add(new SphereGeometry(0.135, 20, 14), place(0, 0.01, 0.06), [0, 0, 0]);
  m.box(0, -0.3, 0.1, 0.46, 0.2, 0.2, [0, 0, 0], SHELL, undefined, 0.08);
  m.box(0, -0.22, 0.34, 0.44, 1.05, 0.1, [0, 0, 0], SHELL, undefined, 0.04);
  return m.build();
}

/** The glass, seen from inside. */
export function glass(c: Cabin): BufferGeometry {
  const g = new SphereGeometry(1, 48, 24, 0, Math.PI * 2, 0, Math.PI * 0.53);
  const d = c.dome.map((v) => v * 1.004);
  return g.applyMatrix4(new Matrix4().makeScale(d[0], d[1], d[2])).applyMatrix4(new Matrix4().makeTranslation(0, SILL, 0));
}

// --- baked light ---
const CELL = 0.026;
const LOW = [-1.05, -0.95, -1.55];
const SIZE = [81, 76, 76];
const AROUND = Array.from({ length: 22 }, (_, i) => {
  const y = 1 - (2 * i + 1) / 22;
  const r = Math.sqrt(1 - y * y);
  return [r * Math.cos(i * 2.39996), y, r * Math.sin(i * 2.39996)];
});
/** How much light from outside gets to each point, 0..1: looked up in a coarse model made of little cubes. */
function* bake(g: BufferGeometry): Slow<BufferAttribute> {
  const [p, n] = [g.getAttribute('position'), g.getAttribute('normal')];
  const full = new Uint8Array(SIZE[0] * SIZE[1] * SIZE[2]);
  const cell = (x: number, y: number, z: number): number => {
    const [i, j, k] = [Math.floor((x - LOW[0]) / CELL), Math.floor((y - LOW[1]) / CELL), Math.floor((z - LOW[2]) / CELL)];
    return i < 0 || j < 0 || k < 0 || i >= SIZE[0] || j >= SIZE[1] || k >= SIZE[2] ? -1 : (k * SIZE[1] + j) * SIZE[0] + i;
  };
  const [a, b, c, q] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  for (let i = 0; i < p.count; i += 3) {
    if (i % 9000 === 0) yield;
    a.fromBufferAttribute(p, i);
    b.fromBufferAttribute(p, i + 1);
    c.fromBufferAttribute(p, i + 2);
    const m = Math.min(90, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / (CELL * 0.7)));
    for (let u = 0; u <= m; u++)
      for (let v = 0; v <= m - u; v++) {
        q.copy(a).multiplyScalar(1 - (u + v) / m).addScaledVector(b, u / m).addScaledVector(c, v / m);
        const at = cell(q.x, q.y, q.z);
        if (at >= 0) full[at] = 1;
      }
  }
  const out = new Float32Array(p.count);
  // corners that several triangles share are worked out once
  const known = new Map<number, number>();
  const [pa, na] = [p.array, n.array];
  for (let i = 0; i < p.count; i++) {
    if (i % 1500 === 0) yield;
    const [nx, ny, nz] = [na[3 * i], na[3 * i + 1], na[3 * i + 2]];
    const [x, y, z] = [pa[3 * i] + nx * 1.9 * CELL, pa[3 * i + 1] + ny * 1.9 * CELL, pa[3 * i + 2] + nz * 1.9 * CELL];
    // nearly the same place and lean is good enough: the model is made of cubes three times this size
    const key = ((((Math.round((x + 2) * 110) * 512 + Math.round((y + 2) * 110)) * 512 + Math.round((z + 2) * 110)) * 7 + Math.round(nx * 2 + 3)) * 7 + Math.round(ny * 2 + 3)) * 7 + Math.round(nz * 2 + 3);
    const was = known.get(key);
    if (was !== undefined) {
      out[i] = was;
      continue;
    }
    let all = 0;
    let free = 0;
    for (let k = 0; k < AROUND.length; k++) {
      const d = AROUND[k];
      const w = d[0] * nx + d[1] * ny + d[2] * nz;
      if (w <= 0.05) continue;
      all += w;
      let open = true;
      for (let t = CELL; t < 0.75; t += CELL * 1.25) {
        const [i_, j_, k_] = [((x + d[0] * t - LOW[0]) / CELL) | 0, ((y + d[1] * t - LOW[1]) / CELL) | 0, ((z + d[2] * t - LOW[2]) / CELL) | 0];
        if (i_ < 1 || j_ < 1 || k_ < 1 || i_ >= SIZE[0] || j_ >= SIZE[1] || k_ >= SIZE[2]) break;
        if (full[(k_ * SIZE[1] + j_) * SIZE[0] + i_]) {
          open = false;
          break;
        }
      }
      if (open) free += w * (d[1] > -0.15 ? 1 : 0.15);
    }
    known.set(key, (out[i] = all ? free / all : 1));
  }
  return new BufferAttribute(out, 1);
}
/** Long triangles are cut up, so that the baked light can follow them. */
function* finish(m: Maker): Slow<BufferGeometry> {
  const names = ['position', 'normal', 'uv', 'aColor'] as const;
  const from = m.build();
  const lists = names.map((k) => from.getAttribute(k));
  const out: number[][] = names.map(() => []);
  type Corner = number[][];
  const mid = (a: Corner, b: Corner): Corner => a.map((v, k) => v.map((x, i) => (x + b[k][i]) / 2));
  const far = (a: Corner, b: Corner): number => Math.hypot(a[0][0] - b[0][0], a[0][1] - b[0][1], a[0][2] - b[0][2]);
  const cut = (a: Corner, b: Corner, c: Corner, left: number): void => {
    const [ab, bc, ca] = [far(a, b), far(b, c), far(c, a)];
    const most = Math.max(ab, bc, ca);
    if (!left || most < 0.08) {
      for (const q of [a, b, c]) q.forEach((v, k) => out[k].push(...v));
      return;
    }
    // always across the longest side, which both neighbours agree on
    if (ab === most) {
      const q = mid(a, b);
      cut(a, q, c, left - 1);
      cut(q, b, c, left - 1);
    } else if (bc === most) {
      const q = mid(b, c);
      cut(a, b, q, left - 1);
      cut(a, q, c, left - 1);
    } else {
      const q = mid(c, a);
      cut(a, b, q, left - 1);
      cut(q, b, c, left - 1);
    }
  };
  const corner = (i: number): Corner => lists.map((l) => Array.from({ length: l.itemSize }, (_, j) => l.array[i * l.itemSize + j]));
  for (let i = 0; i < lists[0].count; i += 3) {
    if (i % 6000 === 0) yield;
    const q = lists[0].array;
    const side = (a: number, b: number): number => Math.hypot(q[3 * a] - q[3 * b], q[3 * a + 1] - q[3 * b + 1], q[3 * a + 2] - q[3 * b + 2]);
    if (Math.max(side(i, i + 1), side(i + 1, i + 2), side(i + 2, i)) < 0.08) {
      lists.forEach((l, k) => {
        for (let j = i * l.itemSize; j < (i + 3) * l.itemSize; j++) out[k].push(l.array[j]);
      });
      continue;
    }
    cut(corner(i), corner(i + 1), corner(i + 2), 12);
  }
  const g = new BufferGeometry();
  names.forEach((k, i) => g.setAttribute(k, new BufferAttribute(new Float32Array(out[i]), lists[i].itemSize)));
  yield;
  g.setAttribute('aOpen', yield* bake(g));
  return g;
}
