import { DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, Sphere, Vector3, type BufferGeometry, type ShaderMaterial } from 'three';
import type { Town } from '../data/earth';
import { Bricks } from './cityMesh';
import type { CityStyle } from './cityStyle';
import { frontOf } from './fronts';
import { HOUSE_KINDS, houseShapes } from './houseShapes';
import { noiseVolume } from './noiseTexture';

/** Houses for the towns you fly over. The streets and plots are the ones that `streets` in earthShaders.ts paints on the ground: both work out
 *  the same numbers for each plot, so every house stands on its own painted roof. Only those near you exist; they rise as you come closer. */

export const BLOCK = [104, 68] as const;
const LOTS = [6, 4] as const;
const LOT = [92 / 6, 56 / 4] as const;
/** a piece that is made and drawn at once: this many blocks */
const PIECE = [4, 6] as const;
const SPAN = [PIECE[0] * BLOCK[0], PIECE[1] * BLOCK[1]] as const;
const MOST = PIECE[0] * PIECE[1] * LOTS[0] * LOTS[1];
/** how the streets round a real place lie, 0..1 of a turn */
export const SUBURB = 0.137;
export const HOUSES_REACH = 1300;
/** trees with leaves of their own reach this far, m */
const TREES = 230;
/** higher up than this the painted roofs are enough, m */
export const HOUSES_UP = 1500;

/** The number of a plot, 0..1; the same as `plot` in earthShaders.ts. */
export function plot(x: number, y: number, s: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(s, 0x9e3779b1);
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  return (h & 0xffff) / 65536;
}

/** Red channel of the noise as the graphics card reads it. */
function noise(x: number, y: number, z: number): number {
  const { data, width: n } = noiseVolume().image as { data: Uint8Array; width: number };
  const [i, f] = [[0, 0, 0], [0, 0, 0]];
  [x, y, z].forEach((v, k) => {
    const t = (v - Math.floor(v)) * n - 0.5;
    i[k] = Math.floor(t);
    f[k] = t - i[k];
  });
  let sum = 0;
  for (let c = 0; c < 8; c++) {
    const [a, b, d] = [c & 1, (c >> 1) & 1, c >> 2];
    const at = (((i[2] + d) & (n - 1)) * n + ((i[1] + b) & (n - 1))) * n + ((i[0] + a) & (n - 1));
    sum += data[at * 4] * (a ? f[0] : 1 - f[0]) * (b ? f[1] : 1 - f[1]) * (d ? f[2] : 1 - f[2]);
  }
  return sum / 255;
}
const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** How built up a town is at a spot; the same as `townAt` in earthShaders.ts. */
export const density = (x: number, z: number, t: Quarter): number =>
  1 - smooth(0.62, 1, Math.hypot(x - t.x, z - t.z) / t.radius + 0.75 * (noise(x / (t.radius * 1.1), z / (t.radius * 1.1), t.own) - 0.5));

/** Whether the ground shows the streets of this town at a spot, where several towns meet; the same choice as `townAt` in earthShaders.ts. */
export function owns(x: number, z: number, q: Quarter, all: readonly Quarter[]): boolean {
  const d = density(x, z, q);
  const mine = all.indexOf(q);
  return all.every((o, i) => {
    if (i === mine || Math.hypot(o.x - x, o.z - z) > o.radius * 1.35) return true;
    const other = density(x, z, o);
    return other < d || (other === d && mine < i);
  });
}

/** 0..1: how much of a big city it is. */
export const bigness = (q: Pick<Quarter, 'people' | 'town'>, tall = 1): number =>
  Math.min(1, Math.max(0, Math.log10(Math.max(1, q.people / 90)) * 0.55)) * (!q.town && tall < 0.2 ? 0.35 : 1); // round Rome or Giza nothing overlooks the old middle

export interface Flat { u: number; v: number; w: number; h: number; d: number; seed: number; wall: readonly number[]; glass: boolean; face: number }
/** Blocks of flats and offices, more of them in the middle of big towns: two on a block, or none. Seen from afar (skyline.ts) they are the same. */
export function flats(bi: number, bj: number, big: number, centre: number, style: Pick<CityStyle, 'tall' | 'houses' | 'modest'>): Flat[] {
  // the centre of a city of millions has towers everywhere in the world; as a backdrop to real streets, only where the country is known for them
  const tall = style.modest ? style.tall * 0.75 : Math.max(style.tall, 0.6 * big);
  if (plot(bi, bj, 3) >= big * smooth(0.3, 0.95, centre) * (0.25 + 0.75 * tall) || plot(bi, bj, 2) >= 0.93) return [];
  return [0, 1].map((k) => {
    const r = plot(bi * 2 + k, bj, 4);
    const glass = tall > 0.4 && r > 0.68;
    const front = frontOf(glass, glass ? 0.12 : 0.2, plot(bi * 2 + k, bj, 15), plot(bi, bj, 5 + k), style.houses);
    return {
      u: bi * BLOCK[0] + 29 + 46 * k,
      v: bj * BLOCK[1] + 34,
      w: 26 + 12 * plot(bi, bj, 7 + k),
      h: 17 + r * 14 + tall * (r * r * 90 * big * centre + 14 * big + 190 * big * r ** 4 * smooth(0.6, 0.97, centre)),
      d: 26 + 16 * plot(bi, bj, 9 + k),
      seed: r,
      wall: front.ink,
      glass,
      face: front.face,
    };
  });
}

/** A town, or the outskirts of a real place. */
export interface Quarter {
  x: number;
  z: number;
  radius: number;
  /** a number of its own, 0..1: also how its streets lie */
  own: number;
  /** thousands */
  people: number;
  town: Town | null;
}
export interface Land {
  height(x: number, z: number): number;
  /** height of the sea or lakes, m */
  sea: number;
  /** around a real place: the colour from above (0..255), and what may stand there: 0 nothing, 1 a house, 2 a tree */
  seen: ((x: number, z: number) => readonly [number, number, number, 0 | 1 | 2]) | null;
}

interface Piece {
  key: string;
  meshes: Mesh[];
  /** x, z, half width and depth, top; to land on */
  boxes: Float32Array;
  x: number;
  z: number;
  turn: number;
}

/** A tree, one metre across: near you with a trunk and a rounder crown, far away with as few corners as will do. */
export function crown(near: boolean): BufferGeometry {
  const b = new Bricks();
  b.small(6, [255, 255, 255], 0);
  const ring = near ? [[0.05, 0.27], [0.36, 0.31], [0.52, 0.5], [0.5, 0.7], [0.34, 0.91], [0.03, 1.04]] : [[0.2, 0.2], [0.5, 0.48], [0.38, 0.86], [0.05, 1.04]];
  const n = near ? 8 : 5;
  b.skin(Array.from({ length: n + 1 }, (_, i) => ring.map(([r, y], j) => {
    const a = (-i / n) * 2 * Math.PI + j * 0.4;
    const w = 1 + 0.16 * Math.sin((i % n) * 2.3 + j * 1.7);
    return new Vector3(Math.cos(a) * r * w, y, Math.sin(a) * r * w);
  })));
  if (near) {
    b.small(7, [255, 255, 255], 0);
    b.skin(Array.from({ length: 5 }, (_, i) => [0, 0.4].map((y) => new Vector3(Math.cos((-i / 2) * Math.PI) * 0.035, y, Math.sin((-i / 2) * Math.PI) * 0.035))));
  }
  return b.geometry();
}

const [NEAR_TREE, FAR_TREE] = [HOUSE_KINDS, HOUSE_KINDS + 1];

export class TownHouses {
  readonly group = new Group();
  private readonly shapes: BufferGeometry[];
  /** the same houses with all their small parts, for those near you */
  private readonly rich: BufferGeometry[];
  /** goes up when houses come or go: shadows have to be drawn again */
  version = 0;
  private readonly pieces = new Map<string, Piece>();
  private readonly spare: Mesh[][] = Array.from({ length: HOUSE_KINDS + 2 }, () => []);
  private quarters: Quarter[] = [];
  private at = '';
  /** what is still to be made, nearest first */
  private queue: { key: string; q: Quarter; i: number; j: number; far: number }[] = [];
  private low = false;

  constructor(private readonly land: Land, private readonly style: CityStyle, private readonly walls: ShaderMaterial, readonly farWalls: ShaderMaterial) {
    this.shapes = [...houseShapes(style, false), crown(true), crown(false)];
    this.rich = houseShapes(style, true);
  }

  /** how far the houses reach now, m; 0: you are too high for them */
  get reach(): number {
    return this.low ? (this.walls.uniforms.uReach.value as number) : 0;
  }
  /** nothing is built this near the middle of the land, m */
  clear = 0;
  /** Whether a spot lies in a town. */
  built(x: number, z: number): boolean {
    return this.quarters.some((q) => Math.hypot(q.x - x, q.z - z) < q.radius * 1.4 && density(x, z, q) > 0.3);
  }

  /** The towns whose streets are drawn on the ground. */
  set towns(list: Quarter[]) {
    this.quarters = list;
    this.at = '';
  }

  /** Once a frame. `share`: 0..1, less on slow machines. */
  update(x: number, z: number, up: number, share: number): void {
    // a little room, so that it doesn't switch on and off
    this.low = up < HOUSES_UP * (this.low ? 1.1 : 1);
    this.group.visible = this.low;
    if (!this.low) return;
    // from high up nobody sees the other trees, so these stand everywhere
    if (this.far_) this.far_.uniforms.uReach.value = up < 340 ? TREES * (0.75 + 0.25 * share) : 1;
    for (const m of this.far) {
      const g = m.geometry as InstancedBufferGeometry;
      const away = Math.hypot(g.boundingSphere!.center.x - x, g.boundingSphere!.center.z - z, up);
      g.instanceCount = Math.ceil((m.userData.all as number) * Math.min(1, 700 / away) * (0.4 + 0.6 * share));
    }
    const reach = HOUSES_REACH * (0.6 + 0.4 * share);
    this.walls.uniforms.uReach.value = reach;
    const at = `${Math.round(x / 90)},${Math.round(z / 90)},${reach}`;
    if (at !== this.at) {
      this.at = at;
      this.plan(x, z, reach);
    }
    const until = performance.now() + 2;
    while (this.queue.length) {
      const n = this.queue.shift()!;
      this.make(n.key, n.q, n.i, n.j);
      if (performance.now() > until) break;
    }
    const detail = up > 420 ? 0 : 260 + 240 * share;
    for (const p of this.pieces.values()) {
      const away = Math.hypot(p.x - x, p.z - z);
      for (const m of p.meshes) {
        m.material = away > 700 ? this.farWalls : this.walls;
        const { plain, rich } = m.userData as { plain: InstancedBufferGeometry; rich: InstancedBufferGeometry | null };
        const g = rich && away < detail ? rich : plain;
        if (m.geometry !== g) {
          g.instanceCount = (m.geometry as InstancedBufferGeometry).instanceCount;
          m.geometry = g;
          this.version++;
        }
      }
    }
  }

  private plan(x: number, z: number, reach: number): void {
    const wanted = new Set<string>();
    this.queue = [];
    const half = Math.hypot(...SPAN) / 2;
    for (const q of this.quarters) {
      if (Math.hypot(q.x - x, q.z - z) > q.radius * 1.4 + reach) continue;
      const [c, s] = turn(q.own);
      const [u, v] = [c * x - s * z, s * x + c * z];
      for (let i = Math.floor((u - reach) / SPAN[0]); i <= (u + reach) / SPAN[0]; i++)
        for (let j = Math.floor((v - reach) / SPAN[1]); j <= (v + reach) / SPAN[1]; j++) {
          const far = Math.hypot((i + 0.5) * SPAN[0] - u, (j + 0.5) * SPAN[1] - v);
          if (far > reach + half) continue;
          const key = `${q.own.toFixed(5)},${i},${j}`;
          wanted.add(key);
          if (!this.pieces.has(key)) this.queue.push({ key, q, i, j, far });
        }
    }
    this.queue.sort((a, b) => a.far - b.far);
    for (const [key, p] of this.pieces) if (!wanted.has(key)) {
      p.meshes.forEach((m) => {
        this.group.remove(m);
        this.spare[m.userData.shape as number].push(m);
      });
      this.pieces.delete(key);
    }
  }

  private readonly far: Mesh[] = [];
  private far_: ShaderMaterial | null = null;
  /** The trees of a real place (x, z by turns) seen from afar: only crowns, in pieces of half a kilometre. */
  forest(at: readonly number[], mat: ShaderMaterial): void {
    this.far_ = mat;
    const cells = new Map<string, number[]>();
    for (let i = 0; i < at.length; i += 2) {
      const key = `${Math.floor(at[i] / 500)},${Math.floor(at[i + 1] / 500)}`;
      const list = cells.get(key);
      if (list) list.push(at[i], at[i + 1]);
      else cells.set(key, [at[i], at[i + 1]]);
    }
    for (const found of cells.values()) {
      const n = found.length / 2;
      // in no order, so that any part of them is spread over the whole piece
      const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => plot(a, 7, 3) - plot(b, 7, 3));
      const list = order.flatMap((i) => [found[2 * i], found[2 * i + 1]]);
      const m = this.mesh(FAR_TREE, n);
      const g = m.geometry as InstancedBufferGeometry;
      const [place, size, wall] = ['iPlace', 'iSize', 'iWall'].map((k) => g.getAttribute(k).array);
      const [low, high] = [new Vector3(Infinity, Infinity, Infinity), new Vector3(-Infinity, -Infinity, -Infinity)];
      for (let i = 0; i < n; i++) {
        const [x, z] = [list[2 * i], list[2 * i + 1]];
        const p = new Vector3(x, this.land.height(x, z) - 0.4, z);
        const [a, b] = [plot(Math.round(x * 8), Math.round(z * 8), 1), plot(Math.round(x * 8), Math.round(z * 8), 2)];
        const w = 6.5 + 4.5 * a;
        place.set([p.x, p.y, p.z, a * 6.28], i * 4);
        size.set([w, w * 1.25, w, 0], i * 4);
        wall.set([52 + 34 * b, 78 + 26 * a, 34 + 14 * a, b * 255], i * 4);
        low.min(p);
        high.max(p);
      }
      g.instanceCount = n;
      g.boundingSphere!.center.addVectors(low, high).multiplyScalar(0.5);
      g.boundingSphere!.radius = low.distanceTo(high) / 2 + 24;
      m.material = mat;
      m.userData.all = n;
      this.far.push(m);
      this.group.add(m);
    }
  }

  private mesh(shape: number, most = MOST): Mesh {
    const old = most === MOST ? this.spare[shape].pop() : null;
    if (old) return old;
    const g = new InstancedBufferGeometry();
    const s = this.shapes[shape];
    g.index = s.index;
    for (const n of Object.keys(s.attributes)) g.setAttribute(n, s.attributes[n]);
    for (const n of ['iPlace', 'iSize']) g.setAttribute(n, new InstancedBufferAttribute(new Float32Array(most * 4), 4).setUsage(DynamicDrawUsage));
    for (const n of ['iWall', 'iRoof']) g.setAttribute(n, new InstancedBufferAttribute(new Uint8Array(most * 4), 4, true).setUsage(DynamicDrawUsage));
    g.boundingSphere = new Sphere();
    const m = new Mesh(g, this.walls);
    m.matrixAutoUpdate = false;
    m.userData.shape = shape;
    m.userData.plain = g;
    m.userData.rich = null;
    if (shape < HOUSE_KINDS) {
      // the same houses, drawn with other corners
      const r = new InstancedBufferGeometry();
      const s2 = this.rich[shape];
      r.index = s2.index;
      for (const n of Object.keys(s2.attributes)) r.setAttribute(n, s2.attributes[n]);
      for (const n of ['iPlace', 'iSize', 'iWall', 'iRoof']) r.setAttribute(n, g.getAttribute(n));
      r.boundingSphere = g.boundingSphere;
      m.userData.rich = r;
    }
    return m;
  }

  private make(key: string, q: Quarter, pi: number, pj: number): void {
    const { land, style } = this;
    const [c, s] = turn(q.own);
    const angle = Math.fround(q.own) * 6.283;
    const mx = c * (pi + 0.5) * SPAN[0] + s * (pj + 0.5) * SPAN[1];
    const mz = -s * (pi + 0.5) * SPAN[0] + c * (pj + 0.5) * SPAN[1];
    const piece: Piece = { key, meshes: [], boxes: new Float32Array(0), x: mx, z: mz, turn: angle };
    this.pieces.set(key, piece);
    const out: [number[], number[], number[], number[]][] = Array.from({ length: HOUSE_KINDS + 1 }, () => [[], [], [], []]);
    const boxes: number[] = [];
    let [lo, hi] = [Infinity, -Infinity];
    const put = (shape: number, u: number, v: number, y: number, w: number, h: number, d: number, top: number, wall: readonly number[], roof: readonly number[], seed: number, kind: number): void => {
      const x = c * u + s * v;
      const z = -s * u + c * v;
      const o = out[shape];
      o[0].push(x, y, z, angle);
      o[1].push(w, h, d, top);
      o[2].push(wall[0] * 0.86, wall[1] * 0.86, wall[2] * 0.86, seed * 255);
      o[3].push(roof[0], roof[1], roof[2], kind);
      if (shape < HOUSE_KINDS) boxes.push(u, v, w / 2, d / 2, y + h + (shape < 3 ? top * 0.5 : shape === 4 ? 3.2 : 0));
      lo = Math.min(lo, y);
      hi = Math.max(hi, y + h + Math.max(top, 4));
    };
    const big = bigness(q, this.style.tall);
    // where two towns meet, only one of them builds on a spot
    const near = q.town ? this.quarters.filter((o) => o === q || Math.hypot(o.x - mx, o.z - mz) < o.radius * 1.35 + 400) : [q];
    for (let bi = pi * PIECE[0]; bi < (pi + 1) * PIECE[0]; bi++)
      for (let bj = pj * PIECE[1]; bj < (pj + 1) * PIECE[1]; bj++) {
        const [u0, v0] = [bi * BLOCK[0], bj * BLOCK[1]];
        const world = (u: number, v: number): [number, number] => [c * u + s * v, -s * u + c * v];
        const mid = world(u0 + BLOCK[0] / 2, v0 + BLOCK[1] / 2);
        const thick = q.town ? density(...mid, q) : 0.9;
        if (thick < 0.45 || Math.hypot(...mid) < this.clear) continue;
        const mine = (u: number, v: number, w: number, d: number): boolean =>
          [[-w, -d], [w, -d], [-w, d], [w, d], [0, 0]].every(([a, b]) => owns(...world(u + a, v + b), q, near));
        const shared = near.length > 1 && !mine(u0 + BLOCK[0] / 2, v0 + BLOCK[1] / 2, BLOCK[0] / 2, BLOCK[1] / 2);
        const [h0, h1, h2, h3] = [[6, 6], [98, 6], [6, 62], [98, 62]].map(([u, v]) => land.height(...world(u0 + u, v0 + v)));
        if (Math.min(h0, h1, h2, h3) < land.sea + 0.9 || Math.max(h0, h1, h2, h3) - Math.min(h0, h1, h2, h3) > 22) continue;
        const ground = (u: number, v: number): number => {
          const [a, b] = [(u - u0 - 6) / 92, (v - v0 - 6) / 56];
          return (h0 + (h1 - h0) * a) * (1 - b) + (h2 + (h3 - h2) * a) * b;
        };
        const centre = Math.max(0, 1 - Math.hypot(mid[0] - q.x, mid[1] - q.z) / q.radius);
        const park = plot(bi, bj, 2) >= 0.93;
        const high = flats(bi, bj, big, centre, style);
        const many = high.length > 0;
        high.forEach((t, k) => {
          const spot = land.seen?.(...world(t.u, t.v));
          if ((spot && spot[3] !== 1) || (shared && !mine(t.u, t.v, t.w / 2, t.d / 2))) return;
          put(plot(bi, bj, 13 + k) < 0.55 ? 5 : 6, t.u, t.v, ground(t.u, t.v), t.w, t.h, t.d, 3.2, t.wall, [128, 124, 118], t.seed, 6 + 16 * t.face);
        });
        for (let i = 0; i < LOTS[0]; i++)
          for (let j = 0; j < LOTS[1]; j++) {
            const [a, b] = [bi * 8 + i, bj * 8 + j];
            const [n, free, narrow] = [plot(a, b, 0), plot(a, b, 1), plot(a, b, 6)];
            const [u, v] = [u0 + 6 + (i + 0.51) * LOT[0], v0 + 6 + (j + 0.49) * LOT[1]];
            if (shared && !mine(u, v, LOT[0] / 2, LOT[1] / 2)) continue;
            const spot = land.seen ? land.seen(...world(u, v)) : null;
            if (spot && (!spot[3] || (spot[3] === 2 && free < 0.12))) continue;
            const y = ground(u, v);
            if (park || free > 0.86 || spot?.[3] === 2) {
              if (y < land.sea + 1.2) continue;
              const t = (spot?.[3] === 2 ? 11 : 6) + 6 * n;
              const leaf = [58 + 34 * free, 84 + 26 * n, 38 + 14 * n];
              put(NEAR_TREE, u + (n - 0.5) * 6, v + (free - 0.9) * 20, y - 0.4, t, t * 1.15, t, 0, leaf, leaf, free, 0);
              continue;
            }
            if (many && Math.abs(((u - u0 - 6) % 46) - 23) < 21 && Math.abs(v - v0 - 34) < 20) continue;
            const wide = LOT[0] * (0.78 - 0.2 * narrow);
            const deep = LOT[1] * 0.78;
            const floors = 1 + Math.floor(narrow * 1.6 + thick * centre * Math.min(4.2, q.people ** 0.22) * (0.5 + 0.7 * free));
            const roofed = plot(a, b, 7) < style.pitched && floors < 6;
            const paint = pick(style.houses, plot(a, b, 8));
            const cover = n < 0.34 ? [133, 84, 64] : n < 0.62 ? [112, 107, 102] : n < 0.85 ? [153, 145, 133] : [82, 84, 92];
            const m = plot(a, b, 9);
            const stuff = m < style.brick ? 1 : m < style.brick + style.stone ? 2 : m < style.brick + style.stone + style.panels ? 3 : 0;
            const shape = plot(a, b, 10);
            put(roofed ? (shape < 0.42 ? 0 : shape < 0.7 ? 1 : 2) : shape < 0.7 || floors < 2 ? 3 : 4, u - narrow * 0.1 * LOT[0], v, y, wide, floors * 3.2, deep, roofed ? 2.2 + 1.8 * free : 2.3, paint, spot ? cover.map((k, i) => (k + Math.min(210, spot[i] * 1.25)) / 2) : cover, n, stuff * 16);
          }
      }
    piece.boxes = new Float32Array(boxes);
    if (hi < lo) return;
    out.forEach((o, shape) => {
      const n = o[0].length / 4;
      if (!n) return;
      const m = this.mesh(shape);
      const g = m.geometry as InstancedBufferGeometry;
      ['iPlace', 'iSize', 'iWall', 'iRoof'].forEach((name, k) => {
        const a = g.getAttribute(name) as InstancedBufferAttribute;
        a.array.set(o[k]);
        a.clearUpdateRanges();
        a.addUpdateRange(0, n * 4);
        a.needsUpdate = true;
      });
      g.instanceCount = n;
      g.boundingSphere!.center.set(mx, (lo + hi) / 2, mz);
      // the round Earth moves them down a little
      g.boundingSphere!.radius = Math.hypot(SPAN[0] / 2, SPAN[1] / 2, (hi - lo) / 2) + 14;
      piece.meshes.push(m);
      this.version++;
      this.group.add(m);
    });
  }

  /** Height of the roof over a spot, or -Infinity. */
  top(x: number, z: number): number {
    if (!this.low) return -Infinity;
    let best = -Infinity;
    for (const q of this.quarters) {
      if (Math.hypot(q.x - x, q.z - z) > q.radius * 1.4) continue;
      const [c, s] = turn(q.own);
      const [u, v] = [c * x - s * z, s * x + c * z];
      const b = this.pieces.get(`${q.own.toFixed(5)},${Math.floor(u / SPAN[0])},${Math.floor(v / SPAN[1])}`)?.boxes;
      if (b) for (let i = 0; i < b.length; i += 5) if (b[i + 4] > best && Math.abs(b[i] - u) < b[i + 2] && Math.abs(b[i + 1] - v) < b[i + 3]) best = b[i + 4];
    }
    return best;
  }

  dispose(): void {
    for (const p of this.pieces.values()) for (const m of p.meshes) gone(m);
    for (const m of this.far) m.geometry.dispose();
    for (const m of this.spare.flat()) gone(m);
    for (const s of [...this.shapes, ...this.rich]) s.dispose();
    this.pieces.clear();
    this.group.clear();
  }
}

export const turn = (own: number): [number, number] => [Math.cos(Math.fround(own) * 6.283), Math.sin(Math.fround(own) * 6.283)];
export const pick = <T>(list: readonly T[], k: number): T => list[Math.min(list.length - 1, Math.floor(k * list.length))];
const gone = (m: Mesh): void => {
  m.userData.plain.dispose();
  m.userData.rich?.dispose();
};
