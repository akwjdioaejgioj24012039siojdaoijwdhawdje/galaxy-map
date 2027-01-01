import { BufferAttribute, BufferGeometry } from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { RGB } from '../data/ground';
import { PAINT } from './shipShaders';

/** Tools to build ships with: outlines drawn along a line of slices. */

/** One slice through a part, across its length. */
export interface Slice {
  at: number;
  /** middle of the slice in the two other directions */
  mid: [number, number];
  /** half sizes */
  half: [number, number];
}
/** Outline of a slice: corners within -1..1, anticlockwise. */
export type Outline = readonly (readonly [number, number])[];

export const round = (n: number): Outline => Array.from({ length: n }, (_, i) => [Math.cos((i / n) * Math.PI * 2), Math.sin((i / n) * Math.PI * 2)] as const);
export const ROUND = round(36);
export const THIN = round(12);
/** chamfered body with a sharp edge along each side and a flat belly */
export const BODY: Outline = [[1, -0.08], [0.8, 0.52], [0.42, 1], [-0.42, 1], [-0.8, 0.52], [-1, -0.08], [-0.66, -1], [0.66, -1]];
export const EIGHT: Outline = [[1, 0.42], [0.42, 1], [-0.42, 1], [-1, 0.42], [-1, -0.42], [-0.42, -1], [0.42, -1], [1, -0.42]];
/** thin, with sharp front and back edges */
export const BLADE: Outline = [[1, 0], [0.5, 1], [-0.62, 1], [-1, 0], [-0.62, -1], [0.5, -1]];
export const BOX: Outline = [[1, 0.7], [0.7, 1], [-0.7, 1], [-1, 0.7], [-1, -0.7], [-0.7, -1], [0.7, -1], [1, -0.7]];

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

/** A big part that keeps light from the others: from, to, radius. */
export type Block = readonly [readonly number[], readonly number[], number];
/** Does a ray from p along d meet the capsule? It is looked at in a few steps, which is exact enough for soft light. */
function blocked(p: number[], d: number[], [a, b, r]: Block): boolean {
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
function openness(g: BufferGeometry, blocks: readonly Block[]): BufferAttribute {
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
      if (!blocks.some((b) => blocked(at, d, b))) free += w;
    }
    out[i] = all ? free / all : 1;
  }
  g.deleteAttribute('normal');
  return new BufferAttribute(out, 1);
}

export const HULL: RGB = [0.72, 0.71, 0.68];
export const DARK: RGB = [0.11, 0.115, 0.13];
export const STEEL: RGB = [0.36, 0.35, 0.34];
export const BLACK: RGB = [0.015, 0.015, 0.018];
/** Edges sharper than this stay sharp. */
const CREASE = 0.62;

export class Hull {
  private readonly pos: number[] = [];
  private readonly col: number[] = [];
  private readonly idx: number[] = [];

  /** Skin over the slices along `axis`. `plain`: for small parts, without rounded edges. Slices are (x, y) along z, (z, y) along x and (z, x) along y. `inside`: seen from
   *  within, like the wall of a tube. */
  loft(axis: 'x' | 'y' | 'z', outline: Outline, slices: Slice[], colour: RGB, kind = PAINT, opts: { inside?: boolean; open?: boolean; smooth?: number; plain?: boolean } = {}): void {
    if (outline.length < 9 && !opts.plain) outline = bevel(outline);
    const n = outline.length;
    if (opts.smooth) slices = subdivide(slices, opts.smooth);
    if (!opts.open && !opts.plain) slices = rounded(slices);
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

  build(blocks: readonly Block[]): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('aColor', new BufferAttribute(new Float32Array(this.col), 4));
    g.setIndex(this.idx);
    g.setAttribute('aOpen', openness(g, blocks));
    return toCreasedNormals(g, CREASE);
  }
}
/** Closes an end. */
export const flat = (s: Slice): Slice => ({ ...s, half: [0, 0] });
export const slice = (at: number, a: number, b: number, w: number, h: number): Slice => ({ at, mid: [a, b], half: [w, h] });
/** A ring of overlapping petals, like the end of a jet engine. */
export const petals = (n: number, deep: number): Outline =>
  Array.from({ length: n * 3 }, (_, i) => {
    const a = ((Math.floor(i / 3) + [0.03, 0.9, 0.96][i % 3]) / n) * Math.PI * 2;
    const r = [1, 1 - deep * 0.4, 1 - deep][i % 3];
    return [Math.cos(a) * r, Math.sin(a) * r] as const;
  });
