import { BufferAttribute, BufferGeometry } from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { RGB } from '../data/ground';
import { PALE, SKIN_WET } from './deepShaders';

/** Animals of the sea in metres, true to size, each with its head towards +x. Their shapes are simplified. */

type P = readonly [number, number, number];
/** One ring of a body: how far along, its middle's height, half height, half width, colour of the back, colour of the belly. */
type Ring = readonly [x: number, y: number, h: number, w: number, top: RGB, belly: RGB];

const mix = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

/** Soft shapes: bodies, fins and arms, joined into one geometry. */
export class Flesh {
  private readonly pos: number[] = [];
  private readonly col: number[] = [];
  private readonly open: number[] = [];
  private readonly idx: number[] = [];
  constructor(private readonly kind: number = SKIN_WET) {}

  grid(nu: number, nv: number, at: (u: number, v: number) => P, colour: (u: number, v: number) => RGB, o: { kind?: number | ((u: number, v: number) => number); open?: (u: number, v: number) => number; gone?: (u: number, v: number) => boolean } = {}): void {
    const start = this.pos.length / 3;
    for (let i = 0; i <= nu; i++)
      for (let j = 0; j <= nv; j++) {
        const [u, v] = [i / nu, j / nv];
        this.pos.push(...at(u, v));
        this.col.push(...colour(u, v), typeof o.kind === 'function' ? o.kind(u, v) : (o.kind ?? this.kind));
        this.open.push(o.open?.(u, v) ?? 1);
      }
    const n = nv + 1;
    for (let i = 0; i < nu; i++)
      for (let j = 0; j < nv; j++) {
        if (o.gone?.((i + 0.5) / nu, (j + 0.5) / nv)) continue;
        const a = start + i * n + j;
        this.idx.push(a, a + 1, a + n, a + 1, a + n + 1, a + n);
      }
  }
  /** A body along x through the rings. */
  body(rings: readonly Ring[], around = 18, along = 40, belly = 0.2): void {
    const r = (u: number): { q: number[]; top: RGB; low: RGB } => {
      const k = u * (rings.length - 1);
      const i = Math.min(rings.length - 2, Math.floor(k));
      const t = k - i;
      const [a, b] = [rings[i], rings[i + 1]];
      const [p, n] = [rings[Math.max(0, i - 1)], rings[Math.min(rings.length - 1, i + 2)]];
      const q = [0, 1, 2, 3].map((j) => {
        const [v0, v1, v2, v3] = [p[j], a[j], b[j], n[j]] as number[];
        const s = 0.5 * (2 * v1 + (v2 - v0) * t + (2 * v0 - 5 * v1 + 4 * v2 - v3) * t * t + (3 * v1 - v0 - 3 * v2 + v3) * t ** 3);
        return j > 1 ? Math.max(0.0005, s) : s;
      });
      return { q, top: mix(a[4], b[4], t), low: mix(a[5], b[5], t) };
    };
    this.grid(along, around, (u, v) => {
      const { q } = r(u);
      const a = v * Math.PI * 2;
      return [q[0], q[1] + Math.cos(a) * q[2], Math.sin(a) * q[3]];
    }, (u, v) => {
      const { top, low } = r(u);
      const y = Math.cos(v * Math.PI * 2);
      return mix(low, top, Math.min(1, Math.max(0, (y + belly) / 0.5 + 0.5)));
    });
  }
  /** A thin fin between two edges, each given by its corners. */
  fin(a: readonly P[], b: readonly P[], c: RGB, tip: RGB = c): void {
    // a smooth edge through the corners
    const on = (l: readonly P[], u: number): P => {
      const n = l.length - 1;
      const k = Math.min(0.99999, u) * n;
      const i = Math.floor(k);
      const t = k - i;
      const [p0, p1, p2, p3] = [l[Math.max(0, i - 1)], l[i], l[i + 1], l[Math.min(n, i + 2)]];
      return [0, 1, 2].map((j) => 0.5 * (2 * p1[j] + (p2[j] - p0[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t * t + (3 * p1[j] - p0[j] - 3 * p2[j] + p3[j]) * t ** 3)) as unknown as P;
    };
    this.grid((a.length - 1) * 6, 6, (u, v) => mix(on(a, u) as unknown as RGB, on(b, u) as unknown as RGB, v) as unknown as P, (_, v) => mix(c, tip, v));
  }
  /** An arm or a tentacle through points, thinning out. */
  arm(points: readonly P[], from: number, to: number, c: RGB, tip: RGB = c, sides = 7): void {
    const n = points.length - 1;
    const at = (u: number): number[] => {
      const k = Math.min(0.99999, u) * n;
      const i = Math.floor(k);
      const t = k - i;
      const [p0, p1, p2, p3] = [points[Math.max(0, i - 1)], points[i], points[i + 1], points[Math.min(n, i + 2)]];
      return [0, 1, 2].map((j) => 0.5 * (2 * p1[j] + (p2[j] - p0[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t * t + (3 * p1[j] - p0[j] - 3 * p2[j] + p3[j]) * t ** 3));
    };
    this.grid(n * 5, sides, (u, v) => {
      const [p, q] = [at(u), at(Math.min(1, u + 0.01))];
      const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
      const l = Math.hypot(...d) || 1;
      const [x, y, z] = d.map((k) => k / l);
      // two directions across it
      const s = Math.abs(y) < 0.9 ? [z, 0, -x] : [0, -z, y];
      const m = Math.hypot(...s) || 1;
      const a = s.map((k) => k / m);
      const b = [y * a[2] - z * a[1], z * a[0] - x * a[2], x * a[1] - y * a[0]];
      const r = from + (to - from) * u;
      const [c_, s_] = [Math.cos(v * 6.28318) * r, Math.sin(v * 6.28318) * r];
      return [p[0] + a[0] * c_ + b[0] * s_, p[1] + a[1] * c_ + b[1] * s_, p[2] + a[2] * c_ + b[2] * s_];
    }, (u) => mix(c, tip, u));
  }
  ball([x, y, z]: P, r: number | P, c: RGB, kind = this.kind): void {
    const [a, b, d] = typeof r === 'number' ? [r, r, r] : r;
    this.grid(12, 18, (u, v) => [x + Math.sin(u * Math.PI) * Math.cos(v * 6.28318) * a, y + Math.cos(u * Math.PI) * b, z + Math.sin(u * Math.PI) * Math.sin(v * 6.28318) * d], () => c, { kind });
  }
  eyes(x: number, y: number, z: number, r: number, c: RGB = [0.015, 0.015, 0.02]): void {
    for (const s of [-1, 1]) this.ball([x, y, s * z], r, c, PALE);
  }
  build(crease = 1.2): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('aColor', new BufferAttribute(new Float32Array(this.col), 4));
    g.setAttribute('aOpen', new BufferAttribute(new Float32Array(this.open), 1));
    g.setIndex(this.idx);
    return toCreasedNormals(g, crease);
  }
}

/** A fusilier of the open reef, blue and yellow, 30 cm. */
export function reefFish(): BufferGeometry {
  const f = new Flesh();
  const [blue, silver, gold]: RGB[] = [[0.05, 0.3, 0.62], [0.72, 0.8, 0.84], [0.95, 0.72, 0.1]];
  f.body([[0.15, 0, 0.002, 0.002, blue, silver], [0.135, 0, 0.017, 0.012, blue, silver], [0.09, 0, 0.035, 0.021, blue, silver], [0.03, 0, 0.041, 0.022, gold, silver], [-0.04, 0, 0.032, 0.016, gold, silver], [-0.09, 0, 0.014, 0.007, gold, gold], [-0.11, 0, 0.011, 0.004, gold, gold]], 10, 16);
  for (const s of [-1, 1]) f.fin([[-0.105, 0, 0], [-0.125, s * 0.012, 0]], [[-0.15, s * 0.05, 0], [-0.13, s * 0.012, 0]], gold);
  f.fin([[0.06, 0.036, 0], [0.0, 0.038, 0], [-0.07, 0.018, 0]], [[0.04, 0.056, 0], [-0.02, 0.052, 0], [-0.085, 0.03, 0]], blue);
  f.fin([[0.0, -0.036, 0], [-0.07, -0.018, 0]], [[-0.02, -0.052, 0], [-0.085, -0.03, 0]], silver);
  f.eyes(0.115, 0.008, 0.014, 0.007);
  return f.build();
}

/** A reef manta, 4 m from wing tip to wing tip. */
export function manta(): BufferGeometry {
  const f = new Flesh();
  const [back, belly, mark]: RGB[] = [[0.03, 0.035, 0.045], [0.78, 0.8, 0.8], [0.42, 0.45, 0.48]];
  for (const side of [1, -1]) {
    f.grid(26, 22, (u, v) => {
      const z = (u * 2 - 1) * 2;
      const k = Math.abs(z) / 2;
      const front = 0.62 - 0.35 * k ** 1.3 - 0.62 * k ** 3;
      const end = -0.72 + 0.62 * Math.min(1, k * 2.2) ** 0.8 - 0.5 * k ** 2.5;
      const x = front + (end - front) * v;
      const thick = (0.19 * (1 - k) ** 1.6 + 0.012) * Math.sin(Math.PI * Math.min(1, v * 0.97 + 0.03)) ** 0.7;
      return [x, side * thick + 0.05 * (1 - k), z];
    }, (u, v) => {
      const k = Math.abs(u * 2 - 1);
      if (side < 0) return v < 0.12 || k > 0.86 ? mark : belly;
      return k > 0.16 && k < 0.42 && v > 0.16 && v < 0.34 + k * 0.3 ? mark : back;
    });
  }
  for (const s of [-1, 1]) {
    f.fin([[0.62, 0.04, s * 0.2], [0.58, 0.02, s * 0.42]], [[0.94, -0.06, s * 0.17], [0.9, -0.1, s * 0.25]], back);
    f.ball([0.5, 0.07, s * 0.46], 0.035, [0.01, 0.01, 0.012], PALE);
  }
  f.arm([[-0.66, 0.05, 0], [-1.2, 0.04, 0], [-1.9, 0.02, 0]], 0.03, 0.004, back);
  f.fin([[-0.6, 0.08, 0], [-0.72, 0.06, 0]], [[-0.68, 0.17, 0], [-0.76, 0.1, 0]], back);
  return f.build();
}

/** A jellyfish of the twilight, its bell `r` wide to each side. For the see-through material: the fourth number is how thick it looks. */
export function jellyfish(r: number, long: number, c: RGB, inner: RGB): BufferGeometry {
  const f = new Flesh(1);
  for (const k of [1, 0.9])
    f.grid(16, 36, (u, v) => {
      const a = u * Math.PI * 0.56;
      const w = v * Math.PI * 2;
      const lobes = 1 + 0.035 * Math.cos(w * 16) * u ** 4;
      return [Math.sin(a) * r * k * Math.cos(w) * lobes, Math.cos(a) * r * 0.78 * k, Math.sin(a) * r * k * Math.sin(w) * lobes];
    }, (u) => mix(inner, c, u), { kind: k === 1 ? 0.9 : 0.5 });
  f.ball([0, r * 0.3, 0], [r * 0.34, r * 0.2, r * 0.34], inner, 1.4);
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const l = long * (0.65 + 0.35 * Math.abs(Math.sin(i * 2.4)));
    const p = (k: number): P => [Math.cos(a) * r * 0.97, -l * k, Math.sin(a) * r * 0.97];
    f.arm([p(0), p(0.33), p(0.66), p(1)], r * 0.014, r * 0.003, c, c, 4);
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    f.grid(20, 4, (u, v) => {
      const w = r * (0.15 - 0.08 * u) * (v - 0.5) * 2;
      const o = r * 0.16 + 0.06 * r * Math.sin(u * 22 + v * 3);
      return [Math.cos(a) * o - Math.sin(a) * w, r * 0.2 - u * long * 0.62, Math.sin(a) * o + Math.cos(a) * w];
    }, () => inner, { kind: 0.9 });
  }
  return f.build(3);
}

/** A giant squid, 9 m with its two long arms. */
export function giantSquid(): BufferGeometry {
  const f = new Flesh();
  const [red, pale, dark]: RGB[] = [[0.5, 0.13, 0.08], [0.72, 0.42, 0.34], [0.3, 0.07, 0.05]];
  // it swims tail first: the head, with the arms, comes last
  f.body([[2.1, 0, 0.01, 0.01, dark, red], [1.8, 0, 0.07, 0.07, dark, red], [1.1, 0, 0.19, 0.2, red, pale], [0.4, 0, 0.25, 0.27, red, pale], [0.05, 0, 0.23, 0.25, red, pale], [-0.06, 0, 0.15, 0.16, red, pale], [-0.32, 0, 0.17, 0.19, red, pale], [-0.5, 0, 0.13, 0.15, red, pale]], 20, 40);
  for (const s of [-1, 1]) f.fin([[2.05, 0, s * 0.02], [1.7, 0, s * 0.08], [1.3, 0, s * 0.15]], [[1.95, 0, s * 0.2], [1.62, 0.01, s * 0.42], [1.3, 0, s * 0.18]], red, pale);
  f.eyes(-0.26, 0.02, 0.17, 0.085, [0.8, 0.72, 0.5]);
  f.eyes(-0.26, 0.02, 0.215, 0.05);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.39;
    const l = 2.1 + 0.5 * Math.sin(i * 2.2);
    const p = (k: number, o: number): P => [-0.46 - l * k, Math.cos(a) * o + 0.1 * Math.sin(k * 5 + i), Math.sin(a) * o + 0.1 * Math.cos(k * 4 + i)];
    f.arm([p(0, 0.08), p(0.3, 0.2), p(0.6, 0.26), p(1, 0.17)], 0.055, 0.006, red, pale);
  }
  for (const s of [-1, 1]) {
    f.arm([[-0.46, 0, s * 0.05], [-2, -0.1, s * 0.16], [-4, 0.12, s * 0.3], [-5.9, -0.05, s * 0.2]], 0.026, 0.016, pale, red);
    f.body([[-5.8, -0.03, 0.02, 0.02, pale, pale], [-6.2, -0.08, 0.055, 0.03, pale, pale], [-6.7, -0.1, 0.01, 0.008, pale, pale]].map(([x, y, h, w, a, b]) => [x, y, h, w, a, b] as unknown as Ring), 8, 8);
  }
  return f.build();
}

/** A sperm whale bull, 15 m. */
export function spermWhale(): BufferGeometry {
  const f = new Flesh();
  const [grey, low, mouth]: RGB[] = [[0.1, 0.105, 0.115], [0.17, 0.175, 0.18], [0.62, 0.62, 0.6]];
  f.body([[7.4, 0.35, 0.25, 0.2, grey, low], [7.3, 0.3, 0.95, 0.62, grey, low], [6.6, 0.2, 1.22, 0.85, grey, low], [4.8, 0.15, 1.32, 1.02, grey, low], [3, 0.05, 1.4, 1.22, grey, low], [1.2, -0.1, 1.48, 1.36, grey, low], [-1, -0.1, 1.38, 1.24, grey, low], [-3, 0, 1.1, 0.92, grey, low], [-4.8, 0.08, 0.72, 0.5, grey, low], [-6.2, 0.1, 0.38, 0.22, grey, low], [-6.9, 0.1, 0.16, 0.14, grey, low]], 30, 70);
  f.body([[6.1, -1.12, 0.05, 0.05, grey, mouth], [5.6, -1.2, 0.13, 0.15, grey, mouth], [4, -1.28, 0.2, 0.22, mouth, grey], [2.6, -1.3, 0.3, 0.45, grey, low], [1.6, -1.1, 0.3, 0.6, grey, low]], 12, 16);
  for (const s of [-1, 1]) {
    f.fin([[-6.4, 0.1, s * 0.05], [-7.05, 0.1, s * 0.03]], [[-7.35, 0.16, s * 1.95], [-7.5, 0.16, s * 1.9]], grey);
    f.fin([[-6.4, 0.16, s * 0.05], [-7.05, 0.12, s * 0.03]], [[-7.35, 0.18, s * 1.95], [-7.5, 0.18, s * 1.9]], grey);
    f.fin([[2.3, -0.85, s * 1.1], [1.3, -0.85, s * 1.15]], [[1.7, -1.5, s * 1.95], [1.1, -1.45, s * 1.85]], grey);
    f.ball([3.3, -0.62, s * 1.1], [0.09, 0.07, 0.05], [0.02, 0.02, 0.02], PALE);
  }
  f.body([[-2.1, 1.0, 0.2, 0.2, grey, grey], [-2.9, 1.16, 0.28, 0.2, grey, grey], [-3.5, 0.95, 0.14, 0.14, grey, grey], [-4, 0.82, 0.15, 0.12, grey, grey], [-4.6, 0.68, 0.12, 0.1, grey, grey], [-5.2, 0.5, 0.1, 0.1, grey, grey]], 10, 24);
  return f.build();
}

/** A dumbo octopus, 50 cm: it flies with its ears. Body along y, for 'dumbo' moves. */
export function dumbo(): BufferGeometry {
  const f = new Flesh(PALE);
  const [pink, pale]: RGB[] = [[0.86, 0.5, 0.42], [0.95, 0.78, 0.7]];
  f.ball([0, 0.09, 0], [0.115, 0.14, 0.105], pink);
  // the skirt between its arms
  f.grid(14, 48, (u, v) => {
    const a = v * Math.PI * 2;
    const k = Math.sin(u * 1.75);
    const r = 0.08 + 0.17 * k * (1 + 0.13 * Math.cos(a * 8) * u);
    return [Math.cos(a) * r, 0.05 - 0.26 * u, Math.sin(a) * r];
  }, (u) => mix(pink, pale, u));
  // ears: round fins
  for (const s of [-1, 1])
    f.grid(12, 12, (u, v) => {
      const a = (v - 0.5) * 2.5;
      const r = 0.15 * u;
      return [0.01 + Math.sin(a) * r * 0.62, 0.15 + 0.03 * u * u, s * (0.06 + Math.cos(a) * r)];
    }, (u) => mix(pink, pale, u));
  f.eyes(0.075, 0.07, 0.075, 0.018);
  return f.build();
}

/** The Mariana snailfish, 25 cm: see-through pink, without scales. */
export function snailfish(): BufferGeometry {
  const f = new Flesh(PALE);
  const [pink, white, liver]: RGB[] = [[0.9, 0.72, 0.7], [0.96, 0.88, 0.86], [0.78, 0.42, 0.34]];
  f.body([[0.115, 0, 0.004, 0.006, white, white], [0.105, 0.002, 0.018, 0.022, white, white], [0.075, 0.004, 0.028, 0.029, pink, white], [0.04, 0, 0.029, 0.026, pink, liver], [0.005, 0, 0.023, 0.018, pink, pink], [-0.05, 0.002, 0.014, 0.008, white, pink], [-0.1, 0.002, 0.006, 0.003, white, white], [-0.135, 0.002, 0.002, 0.001, white, white]], 16, 36);
  for (const s of [1, -1]) f.fin([[0.03, s * 0.02, 0], [-0.03, s * 0.014, 0], [-0.13, s * 0.001, 0]], [[0.02, s * 0.036, 0], [-0.045, s * 0.032, 0], [-0.142, s * 0.008, 0]], pink, white);
  for (const s of [-1, 1]) f.fin([[0.06, -0.016, s * 0.022], [0.054, -0.006, s * 0.026], [0.046, 0.006, s * 0.025]], [[0.03, -0.034, s * 0.04], [0.004, -0.022, s * 0.062], [0.012, 0.006, s * 0.052]], white);
  f.eyes(0.094, 0.01, 0.0185, 0.0042);
  return f.build();
}

/** A sea cucumber of the deepest floor, 12 cm, walking on its tube feet. */
export function seaCucumber(): BufferGeometry {
  const f = new Flesh(PALE);
  const [c, d]: RGB[] = [[0.78, 0.62, 0.66], [0.6, 0.36, 0.42]];
  f.body([[0.06, 0.022, 0.006, 0.01, c, d], [0.045, 0.024, 0.018, 0.021, c, d], [0, 0.026, 0.021, 0.024, c, d], [-0.045, 0.024, 0.017, 0.02, c, d], [-0.062, 0.02, 0.004, 0.006, c, d]], 14, 18);
  for (let i = 0; i < 6; i++) for (const s of [-1, 1]) f.arm([[0.045 - i * 0.018, 0.012, s * 0.015], [0.045 - i * 0.018, 0.004, s * 0.024], [0.044 - i * 0.018, 0, s * 0.026]], 0.003, 0.002, c, c, 5);
  for (const s of [-1, 1]) f.arm([[0.035, 0.04, s * 0.01], [0.04, 0.06, s * 0.016], [0.03, 0.075, s * 0.02]], 0.003, 0.001, c, c, 5);
  return f.build();
}

/** An amphipod, a shrimp-like scavenger of the trenches, 5 cm. */
export function amphipod(): BufferGeometry {
  const f = new Flesh(PALE);
  const [c, d]: RGB[] = [[0.9, 0.8, 0.66], [0.8, 0.52, 0.34]];
  f.body([[0.022, -0.001, 0.002, 0.002, c, d], [0.018, 0.002, 0.005, 0.004, c, d], [0.008, 0.005, 0.007, 0.005, c, d], [-0.006, 0.004, 0.007, 0.0045, c, d], [-0.018, -0.002, 0.004, 0.003, c, d], [-0.023, -0.009, 0.002, 0.0015, c, d]], 9, 20);
  for (let i = 0; i < 6; i++) for (const s of [-1, 1]) f.arm([[0.012 - i * 0.005, 0, s * 0.003], [0.013 - i * 0.006, -0.006, s * 0.007], [0.01 - i * 0.007, -0.012, s * 0.006]], 0.0009, 0.0003, d, c, 4);
  for (const s of [-1, 1]) f.arm([[0.021, 0.001, s * 0.002], [0.032, 0.004, s * 0.006], [0.042, 0, s * 0.009]], 0.0006, 0.0002, d, c, 4);
  return f.build();
}
