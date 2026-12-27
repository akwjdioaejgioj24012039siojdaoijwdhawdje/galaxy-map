import { AdditiveBlending, BufferAttribute, BufferGeometry, CustomBlending, CylinderGeometry, DoubleSide, FrontSide, Group, Mesh, OneFactor, OneMinusSrcAlphaFactor, type IUniform, type ShaderMaterial } from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { RGB } from '../data/ground';
import { trimSheet } from './trimSheet';
import { CABIN, ENGINE, GLASS, GLASS_F, LAMP, METAL, NOZZLE, PAINT, SCREEN, PLUME_F, PLUME_V, SHIP_F, SHIP_V } from './shipShaders';

/** One slice through a part, across its length. */
interface Slice {
  at: number;
  /** middle of the slice in the two other directions */
  mid: [number, number];
  /** half sizes */
  half: [number, number];
}
/** Outline of a slice: corners within -1..1, anticlockwise. */
type Outline = readonly (readonly [number, number])[];

const round = (n: number): Outline => Array.from({ length: n }, (_, i) => [Math.cos((i / n) * Math.PI * 2), Math.sin((i / n) * Math.PI * 2)] as const);
const ROUND = round(36);
const THIN = round(12);
/** chamfered body with a sharp edge along each side and a flat belly */
const BODY: Outline = [[1, -0.08], [0.8, 0.52], [0.42, 1], [-0.42, 1], [-0.8, 0.52], [-1, -0.08], [-0.66, -1], [0.66, -1]];
const EIGHT: Outline = [[1, 0.42], [0.42, 1], [-0.42, 1], [-1, 0.42], [-1, -0.42], [-0.42, -1], [0.42, -1], [1, -0.42]];
/** thin, with sharp front and back edges */
const BLADE: Outline = [[1, 0], [0.5, 1], [-0.62, 1], [-1, 0], [-0.62, -1], [0.5, -1]];
const BOX: Outline = [[1, 0.7], [0.7, 1], [-0.7, 1], [-1, 0.7], [-1, -0.7], [-0.7, -1], [0.7, -1], [1, -0.7]];

/** Cuts the corners off an outline twice: a narrow rounded edge instead of a knife-sharp one. */
export function bevel(o: Outline, cut = 0.14): Outline {
  const once = (p: Outline, k: number): Outline =>
    p.flatMap((a, i) => {
      const before = p[(i + p.length - 1) % p.length];
      const after = p[(i + 1) % p.length];
      const toward = (b: readonly [number, number]): [number, number] => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
      return [toward(before), toward(after)];
    });
  return once(once(o, cut), 0.27);
}

/** More slices between the given ones, along a smooth curve that never swings past them. */
export function subdivide(s: Slice[], times: number): Slice[] {
  if (times < 2 || s.length < 3) return s;
  const get = (x: Slice): number[] => [...x.mid, ...x.half];
  const v = s.map(get);
  const rise = (i: number, k: number): number => (v[i + 1][k] - v[i][k]) / (s[i + 1].at - s[i].at);
  const tangent = (i: number, k: number): number => {
    if (i === 0) return rise(0, k);
    if (i === s.length - 1) return rise(i - 1, k);
    const [a, b] = [rise(i - 1, k), rise(i, k)];
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  };
  const out: Slice[] = [];
  for (let i = 0; i < s.length - 1; i++) {
    const d = s[i + 1].at - s[i].at;
    for (let j = 0; j < times; j++) {
      const t = j / times;
      const [t2, t3] = [t * t, t * t * t];
      const [a, b, c, e] = [0, 1, 2, 3].map((k) => (2 * t3 - 3 * t2 + 1) * v[i][k] + (t3 - 2 * t2 + t) * d * tangent(i, k) + (3 * t2 - 2 * t3) * v[i + 1][k] + (t3 - t2) * d * tangent(i + 1, k));
      out.push({ at: s[i].at + d * t, mid: [a, b], half: [c, e] });
    }
  }
  return [...out, s[s.length - 1]];
}

/** Rounds the rim where a closed part ends. */
function rounded(s: Slice[]): Slice[] {
  const end = (last: Slice, next: Slice): Slice[] => {
    const r = Math.min(0.035, 0.35 * Math.min(...last.half), 0.4 * Math.abs(next.at - last.at));
    const dir = Math.sign(next.at - last.at);
    const at = (k: number, less: number): Slice => ({ at: last.at + dir * r * k, mid: last.mid, half: [last.half[0] - r * less, last.half[1] - r * less] });
    return [at(0, 1), at(0.13, 0.5), at(0.5, 0.13), at(1, 0)];
  };
  return [...end(s[0], s[1]), ...s.slice(1, -1), ...end(s[s.length - 1], s[s.length - 2]).reverse()];
}

/** Big parts that keep light from each other: from, to, radius. */
const BLOCKS: [number[], number[], number][] = [
  [[0, 0, -3.6], [0, 0.08, 3.2], 0.72],
  [[-ENGINE.x, ENGINE.y, -0.9], [-ENGINE.x, ENGINE.y, 2.9], 0.58],
  [[ENGINE.x, ENGINE.y, -0.9], [ENGINE.x, ENGINE.y, 2.9], 0.58],
  [[-3.2, -0.08, 1.4], [3.2, -0.08, 1.4], 0.16],
];
/** Does a ray from p along d meet the capsule? It is looked at in a few steps, which is exact enough for soft light. */
function blocked(p: number[], d: number[], [a, b, r]: (typeof BLOCKS)[number]): boolean {
  const inside = (q: number[], grow: number): boolean => {
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const t = Math.min(1, Math.max(0, ((q[0] - a[0]) * ab[0] + (q[1] - a[1]) * ab[1] + (q[2] - a[2]) * ab[2]) / (ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2)));
    return Math.hypot(q[0] - a[0] - ab[0] * t, q[1] - a[1] - ab[1] * t, q[2] - a[2] - ab[2] * t) < r + grow;
  };
  if (inside(p, 0.1)) return false; // part of it
  for (const s of [0.18, 0.4, 0.7, 1.1, 1.6]) if (inside([p[0] + d[0] * s, p[1] + d[1] * s, p[2] + d[2] * s], 0)) return true;
  return false;
}
const AROUND = Array.from({ length: 22 }, (_, i) => {
  const y = 1 - (2 * i + 1) / 22;
  const r = Math.sqrt(1 - y * y);
  return [r * Math.cos(i * 2.39996), y, r * Math.sin(i * 2.39996)];
});
/** How much of the sky each point of the ship sees, 0..1. */
function openness(g: BufferGeometry): BufferAttribute {
  g.computeVertexNormals();
  const [p, n] = [g.attributes.position, g.attributes.normal];
  const out = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const at = [p.getX(i) + n.getX(i) * 0.03, p.getY(i) + n.getY(i) * 0.03, p.getZ(i) + n.getZ(i) * 0.03];
    let [all, free] = [0, 0];
    for (const d of AROUND) {
      const w = d[0] * n.getX(i) + d[1] * n.getY(i) + d[2] * n.getZ(i);
      if (w <= 0) continue;
      all += w;
      if (!BLOCKS.some((b) => blocked(at, d, b))) free += w;
    }
    out[i] = all ? free / all : 1;
  }
  g.deleteAttribute('normal');
  return new BufferAttribute(out, 1);
}

const HULL: RGB = [0.72, 0.71, 0.68];
const DARK: RGB = [0.11, 0.115, 0.13];
const STEEL: RGB = [0.36, 0.35, 0.34];
const BLACK: RGB = [0.015, 0.015, 0.018];
/** Edges sharper than this stay sharp. */
const CREASE = 0.62;

class Hull {
  private readonly pos: number[] = [];
  private readonly col: number[] = [];
  private readonly idx: number[] = [];

  /** Skin over the slices along `axis`. Slices are (x, y) along z, (z, y) along x and (z, x) along y. `inside`: seen from
   *  within, like the wall of a tube. */
  loft(axis: 'x' | 'y' | 'z', outline: Outline, slices: Slice[], colour: RGB, kind = PAINT, opts: { inside?: boolean; open?: boolean; smooth?: number } = {}): void {
    if (outline.length < 9 && outline !== THIN) outline = bevel(outline);
    const n = outline.length;
    if (opts.smooth) slices = subdivide(slices, opts.smooth);
    if (!opts.open) slices = rounded(slices);
    const ends = opts.open ? slices : [flat(slices[0]), ...slices, flat(slices[slices.length - 1])];
    const start = this.pos.length / 3;
    for (const s of ends)
      for (const [a, b] of outline) {
        const u = s.mid[0] + s.half[0] * a;
        const v = s.mid[1] + s.half[1] * b;
        this.pos.push(...(axis === 'z' ? [u, v, s.at] : axis === 'x' ? [s.at, v, u] : [v, s.at, u]));
        this.col.push(...colour, kind);
      }
    // which way round the corners go, so that every side faces out
    const flip = (axis === 'x') !== slices[slices.length - 1].at < slices[0].at !== !!opts.inside;
    for (let j = 0; j < ends.length - 1; j++)
      for (let i = 0; i < n; i++) {
        const [a, b] = [start + j * n + i, start + j * n + ((i + 1) % n)];
        this.idx.push(...(flip ? [a, a + n, b, b, a + n, b + n] : [a, b, a + n, b, b + n, a + n]));
      }
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('aColor', new BufferAttribute(new Float32Array(this.col), 4));
    g.setIndex(this.idx);
    g.setAttribute('aOpen', openness(g));
    return toCreasedNormals(g, CREASE);
  }
}
/** Closes an end. */
const flat = (s: Slice): Slice => ({ ...s, half: [0, 0] });
const slice = (at: number, a: number, b: number, w: number, h: number): Slice => ({ at, mid: [a, b], half: [w, h] });

function body(): BufferGeometry {
  const h = new Hull();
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
  return h.build();
}

/** The canopy, on its own: you look through it. */
export function canopy(): BufferGeometry {
  const h = new Hull();
  h.loft('z', ROUND, [
    slice(-4.0, 0, 0.14, 0.05, 0.03),
    slice(-3.5, 0, 0.28, 0.3, 0.16),
    slice(-2.8, 0, 0.42, 0.47, 0.32),
    slice(-1.9, 0, 0.54, 0.54, 0.45),
    slice(-1.0, 0, 0.6, 0.52, 0.48),
    slice(-0.3, 0, 0.64, 0.46, 0.44),
    ], [0.02, 0.03, 0.04], GLASS, { smooth: 5 });
  return h.build();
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

/** An octagon with corners so wide that it is nearly round. */
const RING = bevel(EIGHT, 0.29);
function engine(h: Hull, s: number): void {
  const { y, z, r } = ENGINE;
  const x = s * ENGINE.x;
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
  // exhaust: steel petals outside, light inside
  h.loft('z', ROUND, [ring(3.0, 0.52), ring(3.6, 0.5), ring(z, r + 0.04), ring(z, r)], STEEL, METAL, { open: true });
  h.loft('z', ROUND, [ring(3.4, 0), ring(3.4, r * 0.78), ring(z, r)], BLACK, NOZZLE, { open: true, inside: true });
}

function legs(): BufferGeometry {
  const h = new Hull();
  for (const [x, z] of [[0, -3.4], [-1.5, 1.9], [1.5, 1.9]]) {
    const out = Math.sign(x) * 0.12;
    h.loft('y', ROUND, [slice(-1.0, z, x, 0.11, 0.11), slice(-0.2, z, x, 0.12, 0.12)], DARK);
    h.loft('y', ROUND, [slice(-1.56, z, x + out, 0.055, 0.055), slice(-0.9, z, x, 0.06, 0.06)], STEEL, METAL);
    h.loft('y', THIN, [slice(-1.2, z + 0.02, x + out * 0.5, 0.035, 0.035), slice(-0.3, z + 0.62, x, 0.04, 0.04)], STEEL, METAL);
    h.loft('y', EIGHT, [slice(-1.62, z, x + out, 0.42, 0.24), slice(-1.56, z, x + out, 0.42, 0.24), slice(-1.48, z, x + out, 0.2, 0.12)], DARK);
  }
  return h.build();
}

/** The ship to look at. Invented, of course. */
export class ShipModel {
  readonly group = new Group();
  private readonly legs: Mesh;
  private readonly plumes: Mesh[] = [];
  private readonly thrust: IUniform<number> = { value: 0 };
  private readonly heat: IUniform<number> = { value: 0 };

  constructor(uniforms: Record<string, IUniform>, material: (v: string, f: string, extra: object) => ShaderMaterial) {
    const skin = material(SHIP_V, SHIP_F, { uniforms: { ...uniforms, uThrust: this.thrust, uHeat: this.heat, uSheet: { value: trimSheet() } } });
    this.legs = new Mesh(legs(), skin);
    const glass = new Mesh(canopy(), material(SHIP_V, GLASS_F, {
      uniforms: { ...uniforms, uThrust: this.thrust, uHeat: this.heat },
      transparent: true, depthWrite: false, side: FrontSide, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
    }));
    glass.layers.set(1); // lets the light in
    glass.renderOrder = 3;
    this.group.add(new Mesh(body(), skin), this.legs, glass);
    const flame = material(PLUME_V, PLUME_F, { uniforms: { uThrust: this.thrust, uTime: uniforms.uTime }, transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending });
    const cone = new CylinderGeometry(ENGINE.r * 0.9, 0.04, 1, 20, 14, true).rotateX(-Math.PI / 2).translate(0, 0, 0.5);
    for (const s of [-1, 1]) {
      const p = new Mesh(cone, flame);
      p.position.set(s * ENGINE.x, ENGINE.y, ENGINE.z - 0.25);
      p.layers.set(1); // light throws no shadow
      p.renderOrder = 6;
      this.plumes.push(p);
      this.group.add(p);
    }
    this.group.rotation.order = 'YXZ';
    this.group.traverse((o) => (o.frustumCulled = false));
  }

  /** `thrust` and `heat` 0..1, `gear` 0 up .. 1 down. */
  update(thrust: number, heat: number, gear: number): void {
    this.thrust.value = thrust;
    this.heat.value = heat;
    this.legs.position.y = 1.15 * (1 - gear);
    this.legs.visible = gear > 0.02;
    for (const p of this.plumes) {
      p.visible = thrust > 0.02;
      p.scale.set(1, 1, 0.8 + 7 * thrust);
    }
  }

  dispose(): void {
    this.group.traverse((o) => (o as Mesh).geometry?.dispose());
  }
}
