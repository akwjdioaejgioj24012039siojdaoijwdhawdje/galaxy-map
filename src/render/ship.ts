import { AdditiveBlending, BufferAttribute, BufferGeometry, CylinderGeometry, DoubleSide, Group, Mesh, type IUniform, type ShaderMaterial } from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { RGB } from '../data/ground';
import { ENGINE, GLASS, LAMP, METAL, NOZZLE, PAINT, PLUME_F, PLUME_V, SHIP_F, SHIP_V } from './shipShaders';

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
const ROUND = round(20);
const THIN = round(8);
/** chamfered body with a sharp edge along each side and a flat belly */
const BODY: Outline = [[1, -0.08], [0.8, 0.52], [0.42, 1], [-0.42, 1], [-0.8, 0.52], [-1, -0.08], [-0.66, -1], [0.66, -1]];
const EIGHT: Outline = [[1, 0.42], [0.42, 1], [-0.42, 1], [-1, 0.42], [-1, -0.42], [-0.42, -1], [0.42, -1], [1, -0.42]];
/** thin, with sharp front and back edges */
const BLADE: Outline = [[1, 0], [0.5, 1], [-0.62, 1], [-1, 0], [-0.62, -1], [0.5, -1]];
const BOX: Outline = [[1, 0.7], [0.7, 1], [-0.7, 1], [-1, 0.7], [-1, -0.7], [-0.7, -1], [0.7, -1], [1, -0.7]];

const HULL: RGB = [0.72, 0.71, 0.68];
const DARK: RGB = [0.11, 0.115, 0.13];
const STEEL: RGB = [0.36, 0.35, 0.34];
const BLACK: RGB = [0.015, 0.015, 0.018];
/** Edges sharper than this stay sharp. */
const CREASE = 0.5;

class Hull {
  private readonly pos: number[] = [];
  private readonly col: number[] = [];
  private readonly idx: number[] = [];

  /** Skin over the slices along `axis`. Slices are (x, y) along z, (z, y) along x and (z, x) along y. `inside`: seen from
   *  within, like the wall of a tube. */
  loft(axis: 'x' | 'y' | 'z', outline: Outline, slices: Slice[], colour: RGB, kind = PAINT, opts: { inside?: boolean; open?: boolean } = {}): void {
    const n = outline.length;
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
  ], HULL);
  // dark belly plate and the block between the engines
  h.loft('z', BOX, [slice(-4.4, 0, -0.36, 0.26, 0.05), slice(-2.4, 0, -0.5, 0.56, 0.06), slice(1.8, 0, -0.61, 0.76, 0.06), slice(3.3, 0, -0.42, 0.56, 0.05)], DARK);
  h.loft('z', BODY, [slice(3.8, 0, 0.18, 0.77, 0.43), slice(3.95, 0, 0.18, 0.7, 0.36)], DARK);
  h.loft('z', EIGHT, [slice(3.8, 0, 0.18, 0.6, 0.3), slice(4.05, 0, 0.18, 0.52, 0.24)], DARK);
  for (const x of [-0.24, 0.24]) h.loft('z', THIN, [slice(4.0, x, 0.18, 0.13, 0.13), slice(4.25, x, 0.18, 0.15, 0.15)], STEEL, METAL);
  // canopy, and the spine behind it
  h.loft('z', ROUND, [
    slice(-4.0, 0, 0.14, 0.05, 0.03),
    slice(-3.5, 0, 0.28, 0.3, 0.16),
    slice(-2.8, 0, 0.42, 0.47, 0.32),
    slice(-1.9, 0, 0.54, 0.54, 0.45),
    slice(-1.0, 0, 0.6, 0.52, 0.48),
    slice(-0.3, 0, 0.64, 0.46, 0.44),
  ], [0.02, 0.03, 0.04], GLASS);
  h.loft('z', EIGHT, [slice(-0.42, 0, 0.62, 0.52, 0.5), slice(0.5, 0, 0.66, 0.46, 0.42), slice(2.4, 0, 0.64, 0.28, 0.26), slice(3.5, 0, 0.5, 0.12, 0.1)], HULL);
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
    ], HULL);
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

function engine(h: Hull, s: number): void {
  const { y, z, r } = ENGINE;
  const x = s * ENGINE.x;
  const ring = (at: number, k: number): Slice => slice(at, x, y, k, k * 0.96);
  h.loft('z', EIGHT, [ring(-1.35, 0.52), ring(-1.1, 0.6), ring(1.2, 0.66), ring(2.9, 0.6), ring(3.25, 0.5)], HULL, PAINT, { open: true });
  // the intake: a dark throat with a cone in it
  h.loft('z', EIGHT, [ring(-1.35, 0.52), ring(-1.35, 0.45), ring(-0.4, 0.36), ring(-0.4, 0)], BLACK, PAINT, { open: true, inside: true });
  h.loft('z', ROUND, [ring(-1.5, 0.015), ring(-1.0, 0.16), ring(-0.4, 0.24)], STEEL, METAL);
  // collars
  h.loft('z', EIGHT, [ring(-0.35, 0.655), ring(-0.05, 0.68)], DARK);
  h.loft('z', EIGHT, [ring(2.72, 0.635), ring(2.95, 0.64)], DARK);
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
    const skin = material(SHIP_V, SHIP_F, { uniforms: { ...uniforms, uThrust: this.thrust, uHeat: this.heat } });
    this.legs = new Mesh(legs(), skin);
    this.group.add(new Mesh(body(), skin), this.legs);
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
