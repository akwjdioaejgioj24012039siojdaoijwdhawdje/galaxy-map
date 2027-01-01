import { BufferAttribute, BufferGeometry, ShapeUtils, Sphere, Vector2, Vector3 } from 'three';
import type { Ring, Solid } from '../data/places';
import type { CityStyle } from './cityStyle';

/** Corners of walls and roofs, 28 bytes each: place, how far along the wall and up it (m), which way it faces with its kind, and colour with a number
 *  that differs from building to building. */
export class Bricks {
  private pos: number[] = [];
  private wall: number[] = [];
  private face: number[] = [];
  private paint: number[] = [];
  private idx: number[] = [];
  /** 0 house, 1 stone, 2 glass, 3 iron lattice, 4 arches, 5 something small, 6 the front of a tower; +8: a roof */
  kind = 0;
  /** what it is made of (cityShaders.ts). Houses: 0 plaster, 1 brick, 2 cut stone, 3 panels. Stone: 1 with windows. Small things: 0 plain,
   *  1 painted metal, 2 glass, 3 lamp, 4 railing, 5 tiles, 6 leaves, 7 sheet metal */
  mat = 0;
  colour: readonly number[] = [128, 128, 128];
  seed = 0;

  get size(): number {
    return this.idx.length;
  }
  private corner(p: Vector3, u: number, v: number, n: Vector3): number {
    this.pos.push(p.x, p.y, p.z);
    this.wall.push(u, v);
    this.face.push(n.x * 127, n.y * 127, n.z * 127, this.kind + 16 * this.mat);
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
  /** The same from both sides. */
  sheet(ps: Vector3[], uv: [number, number][]): void {
    this.fan(ps, uv);
    this.fan([...ps].reverse(), [...uv].reverse());
  }
  /** Something small. */
  small(mat: number, colour: readonly number[], seed = this.seed): this {
    [this.kind, this.mat, this.colour, this.seed] = [5, mat, colour, seed];
    return this;
  }
  /** A smooth skin over rows of points: rows run along, points within a row around. Seen from outside, rows go to the right and points up. */
  skin(rows: Vector3[][], round = false): void {
    const [n, m] = [rows.length, rows[0].length];
    const at = rows.map((row, i) => row.map((p, j) => {
      const along = rows[Math.min(n - 1, i + 1)][j].clone().sub(rows[Math.max(0, i - 1)][j]);
      const around = rows[i][round ? (j + 1) % (m - 1) : Math.min(m - 1, j + 1)].clone().sub(rows[i][round ? (j + m - 2) % (m - 1) : Math.max(0, j - 1)]);
      const face = along.cross(around);
      if (face.lengthSq() < 1e-12) face.set(0, 1, 0);
      return this.corner(p, i, j, face.normalize());
    }));
    for (let i = 0; i + 1 < n; i++)
      for (let j = 0; j + 1 < m; j++) this.idx.push(at[i][j], at[i + 1][j], at[i + 1][j + 1], at[i][j], at[i + 1][j + 1], at[i][j + 1]);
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
  get corners(): number {
    return this.pos.length / 3;
  }
  arrays(): { pos: Float32Array<ArrayBuffer>; wall: Float32Array<ArrayBuffer>; face: Int8Array<ArrayBuffer>; paint: Uint8Array<ArrayBuffer>; idx: Uint32Array<ArrayBuffer> } {
    return { pos: new Float32Array(this.pos), wall: new Float32Array(this.wall), face: new Int8Array(this.face), paint: new Uint8Array(this.paint), idx: new Uint32Array(this.idx) };
  }
  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    const a = this.arrays();
    g.setAttribute('position', new BufferAttribute(a.pos, 3));
    g.setAttribute('aWall', new BufferAttribute(a.wall, 2));
    g.setAttribute('aFace', new BufferAttribute(a.face, 4));
    g.setAttribute('aPaint', new BufferAttribute(a.paint, 4, true));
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

const TOWERS = [[92, 112, 130], [70, 88, 104], [120, 134, 142], [104, 118, 122], [140, 146, 150], [62, 76, 92], [150, 148, 140], [98, 92, 86], [168, 174, 178]] as const;
const STONES = [[208, 194, 166], [196, 180, 150], [214, 204, 184]] as const;

/** Felt, gravel, concrete, paint and rust: what flat roofs are covered with. */
const TOPS = [[142, 140, 136], [112, 113, 115], [92, 94, 98], [164, 158, 148], [176, 174, 168], [128, 118, 106], [104, 116, 108], [126, 118, 108]] as const;
/** The picture from space gives the roofs of a quarter one and the same tan. Each gets a cover of its own, and keeps some of that. */
const topping = (seen: readonly number[], hash: number, kind: number): readonly number[] => {
  const own = TOPS[Math.floor(((hash * 17) % 1) * TOPS.length)];
  const k = kind === 2 ? 0.8 : 0.62;
  return seen.map((v, i) => v * (1 - k) + own[i] * k);
};

/** What is known of a building once it stands: enough to hang balconies and gutters on it later, when you come near. */
export interface House {
  /** its outline, always the same way round */
  out: Vector2[];
  holes: Vector2[][];
  ground: number;
  foot: number;
  eaves: number;
  top: number;
  kind: number;
  mat: number;
  roof: number;
  seed: number;
  wall: readonly number[];
  /** least size of a cell of the wall with one window in it, m; whole ones fill each wall */
  cell: number;
  floor: number;
  mansard: boolean;
  /** it doesn't stand on the ground */
  raised: boolean;
  /** it has a front of its own: only its roof is furnished */
  faced: boolean;
  /** outline of the storey on its roof */
  crown: Vector2[] | null;
}

/** An outline pulled in (or out: less than 0) by `d`; null where it would fold over itself. */
export function inset(ps: Vector2[], d: number): Vector2[] | null {
  const n = ps.length;
  const way = ps.map((p, i) => ps[(i + 1) % n].clone().sub(p).normalize());
  const out = ps.map((p, i) => {
    const [a, b] = [way[(i + n - 1) % n], way[i]];
    const k = Math.max(0.35, 1 + a.dot(b));
    return new Vector2(p.x - ((a.y + b.y) / k) * d, p.y + ((a.x + b.x) / k) * d);
  });
  return out.every((p, i) => out[(i + 1) % n].clone().sub(p).dot(way[i]) > 0.3) ? out : null;
}

/** A band around a house: `profile` gives how far out it reaches (m) and at which height, from the bottom up. */
export function rim(b: Bricks, ps: Vector2[], profile: readonly (readonly [number, number])[], colour: readonly number[]): void {
  const n = ps.length;
  const way = ps.map((p, i) => ps[(i + 1) % n].clone().sub(p).normalize());
  const mitre = ps.map((_, i) => {
    const [a, c] = [way[(i + n - 1) % n], way[i]];
    const k = Math.max(0.5, 1 + a.dot(c));
    return new Vector2((a.y + c.y) / k, -(a.x + c.x) / k);
  });
  b.colour = colour;
  const at = (i: number, [d, y]: readonly [number, number]): Vector3 => new Vector3(ps[i].x + mitre[i].x * d, y, ps[i].y + mitre[i].y * d);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const w = ps[i].distanceTo(ps[j]);
    if (w < 0.05) continue;
    let v = 0;
    for (let k = 0; k + 1 < profile.length; k++) {
      const [lo, hi] = [profile[k], profile[k + 1]];
      const tall = Math.hypot(hi[0] - lo[0], hi[1] - lo[1]);
      b.fan([at(j, lo), at(i, lo), at(i, hi), at(j, hi)], [[w, v], [0, v], [0, v + tall], [w, v + tall]]);
      v += tall;
    }
  }
}

/** One building. `ground`: height it stands on; `low`: the lowest ground under it. `roofs`: colour seen from space at a place. */
export function raise(b: Bricks, s: Solid, ground: number, low: number, colours: readonly (readonly number[])[], roofs: (x: number, z: number) => readonly number[], style: CityStyle): House {
  const rings = s.rings.map((r, i) => points(r, i > 0));
  const [cx, cz] = middle(s.rings[0]);
  const hash = s.kin ?? Math.abs(Math.sin(Math.round(cx) * 12.9898 + Math.round(cz) * 78.233) * 43758.5453) % 1;
  b.seed = Math.floor(hash * 255);
  const pool = s.kind === 2 ? TOWERS : s.kind === 1 || s.kind === 4 ? STONES : style.houses;
  const wall = s.ink ?? (s.wall ? mild(colours[s.wall], s.kind === 1 ? 168 : 196) : pool[Math.floor(hash * pool.length)]);
  const roof = s.cover ? mild(colours[s.cover], s.kind === 1 ? 168 : 190) : s.kind === 1 && s.wall ? wall : topping(roofs(cx, cz), hash, s.kind);
  const top = ground + s.top;
  const own = b.seed / 255;
  const lot = (k: number): number => (own * k) % 1; // as in the shader
  const mansard = s.kind === 0 && !s.roof && !s.low && s.top > 11 && Math.abs(twiceArea(s.rings[0])) < 3000 && lot(31) < style.mansard && !!inset(rings[0], 1.1) && !!inset(rings[0], 1.5) && rings.length === 1;
  // a roof of a shape that isn't drawn here is flat: halfway up, or at the top where there would be no walls left to carry it
  const run = s.roof === 5 && rings.length === 1 ? [1, 0.75, 0.5, 0.3, 0.16].map((k) => (k * s.roofHeight) / (s.pitch ?? 0.6)).find((d) => inset(rings[0], d)) ?? 0 : 0;
  const climb = run * (s.pitch ?? 0.6);
  const drawn = run > 0 || s.roof === 1 || s.roof === 2 || s.roof === 4 || (s.roof === 3 && rings[0].length === 4);
  const whole = s.top - s.low;
  const eaves = top - (run ? climb : s.roof === 5 ? 0 : drawn ? s.roofHeight : s.roof ? (s.roofHeight > 0.6 * whole ? 0 : s.roofHeight / 2) : mansard ? 3.3 : 0);
  const foot = s.low ? ground + s.low : low - 1.5;
  const hues = Math.max(...wall) - Math.min(...wall);
  const pick = lot(41);
  // red and brown walls are brick more often than white ones
  const brick = style.brick * (hues > 45 && wall[0] < 190 ? 1.3 : 0.5);
  const arched = s.kind === 1 && style.arches > 0 && eaves - ground > 11 && (!s.low || eaves - ground - s.low > 9);
  b.mat = s.kind === 0 ? (pick < brick ? 1 : pick < brick + style.stone ? 2 : pick < brick + style.stone + style.panels ? 3 : 0) : 0;
  const mat = b.mat;
  b.kind = s.kind;
  b.colour = wall;
  // whole windows only: floors and widths stretch a little to fit
  const faced = s.face !== undefined;
  const glazed = !faced && (s.kind === 0 || s.kind === 2);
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
        const windows = arched && w > 3.4;
        if (glazed || windows) u = 0;
        if (s.kind === 1) b.mat = windows ? 1 : 0;
        if (faced) [b.kind, b.mat] = [6, s.face!];
        if (s.gloss !== undefined) [b.kind, b.mat] = [5, s.gloss];
        if (faced) u = 0;
        const e = faced ? Math.max(1, Math.round(w / (s.bay ?? 3))) : u + (windows ? Math.round(w / 4.6) * 4.6 || w : w * fit(w, cell));
        b.fan([new Vector3(q.x, foot, q.y), new Vector3(p.x, foot, p.y), new Vector3(p.x, eaves, p.y), new Vector3(q.x, eaves, q.y)], [[e, v0], [u, v0], [u, v1], [e, v1]]);
        u += w;
      }
    }
  b.mat = 0;
  if (s.low > 0) b.flat(rings[0], rings.slice(1), foot, -1);
  b.kind = s.kind | 8;
  b.colour = roof;
  if (s.gloss !== undefined) b.small(s.gloss, wall);
  const out = rings[0];
  const house: House = { out, holes: rings.slice(1), ground, foot, eaves, top: drawn || mansard ? top : eaves, kind: s.kind, mat, roof: drawn ? s.roof : 0, seed: b.seed, wall, cell, floor: floor / up, mansard, raised: s.low > 0, faced, crown: s.crown ? points(s.crown, false) : null };
  if (mansard) {
    // sheet metal, steep at first and nearly flat on top
    const [mid, up_] = [inset(out, 1.1)!, inset(out, 1.5)!];
    b.small(7, [118, 124, 132]);
    const rows: [Vector2[], number][] = [[out, eaves], [mid, top - 0.45], [up_, top]];
    for (let k = 0; k < 2; k++) for (let i = 0; i < out.length; i++) {
      const [[lo, y0], [hi, y1]] = [rows[k], rows[k + 1]];
      const j = (i + 1) % out.length;
      const w = lo[i].distanceTo(lo[j]);
      b.fan([new Vector3(lo[j].x, y0, lo[j].y), new Vector3(lo[i].x, y0, lo[i].y), new Vector3(hi[i].x, y1, hi[i].y), new Vector3(hi[j].x, y1, hi[j].y)], [[w, 0], [0, 0], [0, 3], [w, 3]]);
    }
    b.mat = 0;
    b.kind = 8;
    b.colour = [120, 124, 130];
    b.flat(up_, [], top, 1);
    return house;
  }
  if (run) {
    // slopes on all sides of an outline of any shape, and what is left in the middle nearly level
    const up_ = inset(out, run)!;
    for (let i = 0; i < out.length; i++) {
      const j = (i + 1) % out.length;
      const ps = [new Vector3(out[j].x, eaves, out[j].y), new Vector3(out[i].x, eaves, out[i].y), new Vector3(up_[i].x, top, up_[i].y), new Vector3(up_[j].x, top, up_[j].y)];
      b.fan(ps, ps.map((p) => [p.x, p.z]));
    }
    b.flat(up_, [], top, 1);
    return house;
  }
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
  } else b.flat(out, rings.slice(1), eaves, 1);
  return house;
}
