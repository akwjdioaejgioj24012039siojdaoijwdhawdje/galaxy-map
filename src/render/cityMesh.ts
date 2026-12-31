import { BufferAttribute, BufferGeometry, ShapeUtils, Sphere, Vector2, Vector3 } from 'three';
import type { Ring, Solid } from '../data/places';

/** Corners of walls and roofs, 28 bytes each: place, how far along the wall and up it (m), which way it faces with its kind, and colour with a number
 *  that differs from building to building. */
export class Bricks {
  private pos: number[] = [];
  private wall: number[] = [];
  private face: number[] = [];
  private paint: number[] = [];
  private idx: number[] = [];
  /** 0 house, 1 stone, 2 glass, 3 iron lattice, 4 arches; +8: a roof */
  kind = 0;
  colour: readonly number[] = [128, 128, 128];
  seed = 0;

  get size(): number {
    return this.idx.length;
  }
  private corner(p: Vector3, u: number, v: number, n: Vector3): number {
    this.pos.push(p.x, p.y, p.z);
    this.wall.push(u, v);
    this.face.push(n.x * 127, n.y * 127, n.z * 127, this.kind);
    this.paint.push(this.colour[0], this.colour[1], this.colour[2], this.seed);
    return this.pos.length / 3 - 1;
  }
  private readonly ab = new Vector3();
  private readonly ac = new Vector3();
  /** A flat shape with its corners the way a clock runs backwards, seen from outside. uv: along and up. */
  fan(ps: Vector3[], uv: [number, number][], normals?: Vector3[]): void {
    const n = normals ? null : this.ab.subVectors(ps[1], ps[0]).cross(this.ac.subVectors(ps[ps.length - 1], ps[0])).normalize();
    const at = ps.map((p, i) => this.corner(p, uv[i][0], uv[i][1], n ?? normals![i]));
    for (let i = 2; i < at.length; i++) this.idx.push(at[0], at[i - 1], at[i]);
  }
  flat(ps: Vector2[], holes: Vector2[][], y: number, up: 1 | -1): void {
    const n = new Vector3(0, up, 0);
    const all = [ps, ...holes].flat();
    const at = all.map((p) => this.corner(new Vector3(p.x, y, p.y), p.x, p.y, n));
    for (const [a, b, c] of ShapeUtils.triangulateShape(ps, holes)) {
      const [p, q, r] = [all[a], all[b], all[c]];
      const turn = (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
      // x to the right and z down the page: up is the other way round
      if ((turn < 0) === (up > 0)) this.idx.push(at[a], at[b], at[c]);
      else this.idx.push(at[a], at[c], at[b]);
    }
  }
  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('aWall', new BufferAttribute(new Float32Array(this.wall), 2));
    g.setAttribute('aFace', new BufferAttribute(new Int8Array(this.face), 4));
    g.setAttribute('aPaint', new BufferAttribute(new Uint8Array(this.paint), 4, true));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    g.boundingSphere ??= new Sphere();
    return g;
  }
}

export const twiceArea = (r: Ring): number => {
  let a = 0;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1];
  return a;
};
/** Points of a ring, seen from above always round the same way: outsides one way, holes the other. */
const points = (r: Ring, hole: boolean): Vector2[] => {
  const p = Array.from({ length: r.length / 2 }, (_, i) => new Vector2(r[2 * i], r[2 * i + 1]));
  return twiceArea(r) > 0 !== hole ? p : p.reverse();
};
export function middle(r: Ring): [number, number] {
  let [x, z] = [0, 0];
  for (let i = 0; i < r.length; i += 2) [x, z] = [x + r[i], z + r[i + 1]];
  return [(2 * x) / r.length, (2 * z) / r.length];
}

/** People write "yellow" for sandstone: keep the hue, lose the poster paint. */
function mild(c: readonly number[], most = 196): readonly number[] {
  const [hi, lo] = [Math.max(...c), Math.min(...c)];
  const s = hi ? (hi - lo) / hi : 0;
  const k = s > 0.3 ? (0.3 + (s - 0.3) * 0.12) / s : 1;
  const light = Math.min(1, most / Math.max(1, hi)) * (1 - 0.4 * Math.max(0, s - 0.3)); // brick rather than pink
  return c.map((v) => (hi - (hi - v) * k) * light);
}

const HOUSES = [[214, 203, 184], [196, 180, 158], [178, 160, 142], [222, 215, 203], [170, 128, 104], [152, 110, 92], [188, 186, 182], [205, 190, 166], [160, 156, 150], [228, 222, 208]] as const;
const TOWERS = [[92, 112, 130], [70, 88, 104], [120, 134, 142], [104, 118, 122], [140, 146, 150], [62, 76, 92], [150, 148, 140], [98, 92, 86], [168, 174, 178]] as const;
const STONES = [[208, 194, 166], [196, 180, 150], [214, 204, 184]] as const;

/** One building. `ground`: height it stands on; `low`: the lowest ground under it. `roofs`: colour seen from space at a place. */
export function raise(b: Bricks, s: Solid, ground: number, low: number, colours: readonly (readonly number[])[], roofs: (x: number, z: number) => readonly number[]): void {
  const rings = s.rings.map((r, i) => points(r, i > 0));
  const [cx, cz] = middle(s.rings[0]);
  const hash = Math.abs(Math.sin(Math.round(cx) * 12.9898 + Math.round(cz) * 78.233) * 43758.5453) % 1;
  b.seed = Math.floor(hash * 255);
  const pool = s.kind === 2 ? TOWERS : s.kind === 1 || s.kind === 4 ? STONES : HOUSES;
  const wall = s.wall ? mild(colours[s.wall], s.kind === 1 ? 168 : 196) : pool[Math.floor(hash * pool.length)];
  const roof = s.cover ? mild(colours[s.cover], s.kind === 1 ? 168 : 190) : s.kind === 1 && s.wall ? wall : roofs(cx, cz);
  const top = ground + s.top;
  const eaves = top - (s.roof ? s.roofHeight : 0);
  const foot = s.low ? ground + s.low : low - 1.5;
  b.kind = s.kind;
  b.colour = wall;
  // whole windows only: floors and widths stretch a little to fit
  const glazed = s.kind === 0 || s.kind === 2;
  const own = b.seed / 255;
  const [cell, floor] = s.kind === 2 ? [1.6 + 1.4 * ((own * 7) % 1), 3.9] : [2.5 + 1.3 * ((own * 5) % 1), 3.2];
  const fit = (long: number, by: number): number => (glazed ? (Math.max(1, Math.round(long / by)) * by) / long : 1);
  const up = fit(eaves - ground, floor);
  if (eaves > foot + 0.05)
    for (const r of rings) {
      let u = 0;
      for (let i = 0; i < r.length; i++) {
        const [p, q] = [r[i], r[(i + 1) % r.length]];
        const w = p.distanceTo(q);
        if (w < 0.05) continue;
        const v0 = (foot - ground) * up;
        const v1 = (eaves - ground) * up;
        if (glazed) u = 0;
        const e = u + w * fit(w, cell);
        b.fan([new Vector3(q.x, foot, q.y), new Vector3(p.x, foot, p.y), new Vector3(p.x, eaves, p.y), new Vector3(q.x, eaves, q.y)], [[e, v0], [u, v0], [u, v1], [e, v1]]);
        u += w;
      }
    }
  if (s.low > 0) b.flat(rings[0], rings.slice(1), foot, -1);
  b.kind = s.kind | 8;
  b.colour = roof;
  const out = rings[0];
  const n = out.length;
  const side = (i: number): [Vector3, Vector3] => [new Vector3(out[i].x, eaves, out[i].y), new Vector3(out[(i + 1) % n].x, eaves, out[(i + 1) % n].y)];
  if (s.roof === 1 || (s.roof === 4 && n !== 4)) {
    if (s.kind === 1) b.kind = 1; // a stone pyramid is wall all the way up
    const tip = new Vector3(cx, top, cz);
    for (let i = 0; i < n; i++) {
      const [p, q] = side(i);
      const w = p.distanceTo(q);
      b.fan([q, p, tip], [[w, 0], [0, 0], [w / 2, s.roofHeight]]);
    }
  } else if (s.roof === 2) {
    const N = 6;
    for (let k = 0; k < N; k++) {
      const [a0, a1] = [(k / N) * (Math.PI / 2), ((k + 1) / N) * (Math.PI / 2)];
      const at = (p: Vector2, a: number): Vector3 => new Vector3(cx + (p.x - cx) * Math.cos(a), eaves + s.roofHeight * Math.sin(a), cz + (p.y - cz) * Math.cos(a));
      const lean = (p: Vector2, a: number): Vector3 => new Vector3((p.x - cx) * Math.cos(a) * s.roofHeight, p.distanceTo(new Vector2(cx, cz)) ** 2 * Math.sin(a), (p.y - cz) * Math.cos(a) * s.roofHeight).normalize();
      for (let i = 0; i < n; i++) {
        const [p, q] = [out[i], out[(i + 1) % n]];
        const ps = [at(q, a0), at(p, a0), at(p, a1), at(q, a1)];
        const ns = [lean(q, a0), lean(p, a0), lean(p, a1), lean(q, a1)];
        if (k === N - 1) [ps.length, ns.length] = [3, 3];
        b.fan(ps, ps.map((v) => [v.x, v.z]), ns);
      }
    }
  } else if ((s.roof === 3 || s.roof === 4) && n === 4) {
    // the ridge runs along the longer sides
    const o = out[0].distanceTo(out[1]) >= out[1].distanceTo(out[2]) ? 0 : 1;
    const [a, c, d, e] = [0, 1, 2, 3].map((i) => new Vector3(out[(i + o) % 4].x, eaves, out[(i + o) % 4].y));
    const inset = s.roof === 4 ? Math.min(0.45, (a.distanceTo(e) / a.distanceTo(c)) * 0.5) : 0;
    const r0 = a.clone().lerp(e, 0.5);
    const r1 = c.clone().lerp(d, 0.5);
    const [m0, m1] = [r0.clone().lerp(r1, inset), r1.clone().lerp(r0, inset)];
    m0.y = m1.y = top;
    const uv = (ps: Vector3[]): [number, number][] => ps.map((p) => [p.x, p.z]);
    for (const f of [[c, a, m0, m1], [e, d, m1, m0]]) b.fan(f, uv(f));
    for (const f of [[a, e, m0], [d, c, m1]]) {
      if (s.roof === 3) [b.kind, b.colour] = [s.kind, wall];
      b.fan(f, f.map((p) => [Math.hypot(p.x - f[0].x, p.z - f[0].z), 3 + p.y - eaves]));
    }
  } else b.flat(out, rings.slice(1), s.roof ? (eaves + top) / 2 : top, 1);
}
