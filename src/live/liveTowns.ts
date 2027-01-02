import { BufferAttribute, BufferGeometry, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, Sphere, type ShaderMaterial } from 'three';
import type { Patch } from '../data/earth';
import { houseShapes } from '../render/houseShapes';
import { crown, plot } from '../render/townHouses';
import { lookOf } from './lands';
import { FAR_TOWNS, NEAR_TOWNS, ROUND, type LiveMap, type TownTile } from './liveMap';
import type { Chunk } from './pack';

/** The real houses round you, put on the ground of this piece of land. */

interface Part {
  meshes: Mesh[];
  x: number;
  z: number;
}
interface Put {
  /** all of it has been on the card: a coarser tile below may go */
  full: boolean;
  tile: TownTile;
  group: Group;
  parts: (Part | null)[];
  /** next chunk to be made */
  next: number;
  /** what is still to be done once all of them stand: 2 who stands where, 1 trees, 0 nothing */
  left: number;
  /** middle, m, and how much its metres are stretched here */
  x: number;
  z: number;
  k: number;
  /** foot and top of each house, and which are where */
  boxes: Float32Array;
  bins: Map<number, number[]>;
  /** trees: which are where, and all of them seen from afar */
  grove: Map<number, [number, number][]>;
  far: { mesh: Mesh; all: number; x: number; z: number }[];
}
const CELL = 22; // as in plants.ts
const BIN = 60;
/** up to here houses have all their small parts, m */
const RICH = 330;

/** At most about this much goes to the graphics card in one picture, bytes. A whole tile at once stops the flight. */
const SEND = 350_000;
/** Shadows are drawn anew at most this often while houses come in, ms. */
const SHADOWS_MS = 500;

export const bytesOf = (g: BufferGeometry): number => {
  let n = 0;
  for (const a of Object.values(g.attributes)) if ((a as InstancedBufferAttribute).isInstancedBufferAttribute) n += a.array.byteLength;
  // a shape of its own; the houses of a kit share theirs
  return n || (g.index?.array.byteLength ?? 0) + Object.values(g.attributes).reduce((sum, a) => sum + a.array.byteLength, 0);
};

/** Is a spot inside an outline, and not in one of its yards? */
export function inside(r: ArrayLike<number>, at: number, x: number, z: number): boolean {
  let odd = false;
  let k = at + 1;
  for (let n = r[at]; n > 0; n--) {
    const end = k + 1 + r[k];
    for (let i = k + 1, j = end - 2; i < end; j = i, i += 2) if (r[i + 1] > z !== r[j + 1] > z && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) odd = !odd;
    k = end;
  }
  return odd;
}

export class LiveTowns {
  readonly group = new Group();
  /** goes up when houses come or go: shadows have to be drawn again */
  version = 0;
  private readonly puts = new Map<string, Put>();
  /** goes up when other trees stand here */
  woods = 0;
  private readonly crown = crown(false);
  private shapes: BufferGeometry[];
  private rich: BufferGeometry[];

  constructor(
    private readonly map: LiveMap, private readonly patch: Patch, land: string, private readonly height: (x: number, z: number) => number,
    private readonly mats: { near: ShaderMaterial; far: ShaderMaterial; wide: ShaderMaterial; shape: ShaderMaterial; shapeFar: ShaderMaterial; trees: ShaderMaterial },
    /** the houses of a real place stand here already */
    private readonly taken: (x: number, z: number) => boolean,
  ) {
    const { style } = lookOf(land);
    this.shapes = houseShapes(style, false);
    this.rich = houseShapes(style, true);
  }

  /** what the card has already; what may still go there in this picture; what was sent for this one, in view or not */
  private readonly sent = new WeakSet<BufferGeometry>();
  private room = 0;
  private readonly fresh: Mesh[] = [];
  /** May this be drawn now? If it is new to the card, only while there is room in this picture. */
  private send(m: Mesh, g: BufferGeometry): boolean {
    if (this.sent.has(g)) return true;
    if (this.room <= 0) return false;
    this.room -= bytesOf(g);
    this.sent.add(g);
    // sent right away even if it is behind you, or turning round would send everything at once
    m.frustumCulled = false;
    this.fresh.push(m);
    return true;
  }
  private changed = false;
  private told = 0;

  /** Everything that is here stands. */
  get settled(): boolean {
    return this.puts.size > 0 && [...this.puts.values()].every((p) => p.next >= p.parts.length && p.left <= 0 && p.full);
  }
  /** Once a frame. */
  update(x: number, z: number, up: number, share: number): void {
    this.grow();
    for (const m of this.fresh.splice(0)) m.frustumCulled = true;
    this.room = SEND;
    const { map } = this;
    const low = up < 2600;
    this.group.visible = low;
    if (!low) return;
    for (const t of map.towns.values()) {
      if (this.puts.has(t.key)) continue;
      const put = this.middle(t);
      if (Math.hypot(Math.max(0, Math.abs(put.x - x) - t.reply.size / 2), Math.max(0, Math.abs(put.z - z) - t.reply.size / 2)) > (t.z === 14 ? NEAR_TOWNS : FAR_TOWNS) * 1.1) continue;
      const made = this.lay(t);
      this.puts.set(t.key, made);
      this.group.add(made.group);
    }
    const until = performance.now() + 2.5;
    const near = (p: Put): number => Math.hypot(p.x - x, p.z - z) + (p.tile.z === 13 ? 400 : 0);
    const todo = [...this.puts.values()].filter((p) => p.next < p.parts.length).sort((a, b) => near(a) - near(b));
    while (todo.length && performance.now() < until) {
      this.raise(todo[0], x, z);
      if (todo[0].next >= todo[0].parts.length) todo.shift();
    }
    // a slower machine gets them only right round you, or not at all
    const detail = up > 420 || share < 0.08 ? -Infinity : RICH * (0.55 + 0.45 * share) - 380 * (1 - Math.min(1, share / 0.45));
    for (const [key, p] of [...this.puts].sort((a, b) => near(a[1]) - near(b[1]))) {
      const { size } = p.tile.reply;
      const out = Math.hypot(Math.max(0, Math.abs(p.x - x) - size / 2), Math.max(0, Math.abs(p.z - z) - size / 2));
      if (out > (p.tile.z === 14 ? NEAR_TOWNS : FAR_TOWNS) * 1.35) {
        this.drop(key, p);
        continue;
      }
      for (const f of p.far) {
        const away = Math.hypot(f.x - x, f.z - z, up);
        (f.mesh.geometry as InstancedBufferGeometry).instanceCount = Math.ceil(f.all * Math.min(1, 800 / away) * (0.45 + 0.55 * share));
      }
      let full = true;
      p.parts.forEach((part, q) => {
        if (!part) return;
        let seen = p.next >= p.parts.length;
        if (seen && p.tile.z === 13) {
          // where the finer tile stands, this one is not needed
          const fine = this.puts.get(`14/${p.tile.x * 2 + (q & 1)}/${p.tile.y * 2 + (q >> 1)}`);
          seen = !fine?.full;
        }
        const away = Math.hypot(part.x - x, part.z - z);
        for (const m of part.meshes) {
          const shown = seen && (m.visible || this.send(m, m.geometry));
          if (seen && !shown) full = false;
          if (m.visible !== shown) {
            m.visible = shown;
            this.changed = true;
          }
          if (!shown || p.tile.z === 13) continue;
          const far = away > 900;
          if (m.userData.own) {
            m.material = far ? this.mats.shapeFar : this.mats.shape;
            continue;
          }
          m.material = far ? this.mats.far : this.mats.near;
          const { plain, rich } = m.userData as { plain: InstancedBufferGeometry; rich: InstancedBufferGeometry };
          const g = away - size * 0.16 < detail ? rich : plain;
          if (m.geometry !== g && this.send(m, g)) {
            m.geometry = g;
            this.changed = true;
          }
        }
      });
      if (!p.full && full && p.next >= p.parts.length) p.full = true;
    }
    if (this.changed && performance.now() - this.told > SHADOWS_MS) {
      this.told = performance.now();
      this.changed = false;
      this.version++;
    }
  }

  private middle(t: TownTile): { x: number; z: number } {
    const { patch: p } = this;
    const s = 2 ** t.z;
    let a = ((t.x + 0.5) / s - 0.5) * ROUND - p.x0;
    if (a > ROUND / 2) a -= ROUND;
    if (a < -ROUND / 2) a += ROUND;
    return { x: a * p.k, z: (((t.y + 0.5) / s - 0.5) * ROUND - p.z0) * p.k };
  }

  private lay(t: TownTile): Put {
    const { patch: p } = this;
    const s = 2 ** t.z;
    const { x, z } = this.middle(t);
    const k = ((ROUND / s) * p.k) / t.reply.size;
    const group = new Group();
    return { tile: t, group, parts: t.reply.chunks.map(() => null), next: 0, left: 2, full: false, x, z, k, boxes: t.reply.boxes.slice(), bins: new Map(), grove: new Map(), far: [] };
  }

  /** Once all its houses stand: one piece of the rest in each picture, or the flight would stop for a moment. */
  private grow(): void {
    for (const p of this.puts.values()) {
      if (p.next < p.parts.length || p.left <= 0) continue;
      if (--p.left) this.sort(p);
      else if (p.tile.reply.trees.length) this.plant(p);
      return;
    }
  }
  /** For shadows houses need only their walls and roofs. Gives a way back. */
  bare(): () => void {
    const rich: Mesh[] = [];
    for (const p of this.puts.values())
      for (const part of p.parts)
        for (const m of part?.meshes ?? []) {
          if (!m.visible || m.userData.own || !m.userData.rich || m.geometry !== m.userData.rich) continue;
          m.geometry = m.userData.plain as BufferGeometry;
          rich.push(m);
        }
    return () => {
      for (const m of rich) m.geometry = m.userData.rich as BufferGeometry;
    };
  }

  /** Puts up the next part of a tile. */
  private raise(p: Put, x: number, z: number): void {
    void x, z;
    const chunk = p.tile.reply.chunks[p.next];
    const meshes: Mesh[] = [];
    const wide = p.tile.z === 13;
    for (const c of chunk.kits) {
      const m = this.kit(p, c, wide);
      if (m) meshes.push(m);
    }
    if (chunk.own && !wide) {
      const m = this.own(p, chunk.own);
      if (m) meshes.push(m);
    }
    let [sx, sz] = [0, 0];
    for (const m of meshes) {
      m.visible = false; // until it is its turn to go to the card
      p.group.add(m);
      const c = (m.geometry.boundingSphere as Sphere).center;
      [sx, sz] = [sx + c.x / meshes.length, sz + c.z / meshes.length];
    }
    p.parts[p.next++] = { meshes, x: meshes.length ? sx : p.x, z: meshes.length ? sz : p.z };
    if (p.next === p.parts.length) this.version++;
  }

  private kit(p: Put, c: Chunk['kits'][number], wide: boolean): Mesh | null {
    const place = new Float32Array(c.place.length);
    const size = new Float32Array(c.size);
    let [x0, x1, y0, y1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity];
    for (let i = 0; i < c.n; i++) {
      const [x, z] = [p.x + c.place[4 * i] * p.k, p.z + c.place[4 * i + 2] * p.k];
      const free = !this.taken(x, z);
      const y = free ? this.height(x, z) : -9000;
      place.set([x, y, z, c.place[4 * i + 3]], 4 * i);
      if (!free) {
        size.fill(0, 4 * i, 4 * i + 4);
        continue;
      }
      [x0, x1, y0, y1, z0, z1] = [Math.min(x0, x), Math.max(x1, x), Math.min(y0, y), Math.max(y1, y + size[4 * i + 1] + 6), Math.min(z0, z), Math.max(z1, z)];
    }
    if (x1 < x0) return null;
    const bounds = new Sphere();
    bounds.center.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    bounds.radius = Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + 30;
    const attributes = { iPlace: new InstancedBufferAttribute(place, 4), iSize: new InstancedBufferAttribute(size, 4), iWall: new InstancedBufferAttribute(c.wall, 4, true), iRoof: new InstancedBufferAttribute(c.roof, 4, true) };
    const geometry = (s: BufferGeometry): InstancedBufferGeometry => {
      const g = new InstancedBufferGeometry();
      g.index = s.index;
      for (const n of Object.keys(s.attributes)) g.setAttribute(n, s.attributes[n]);
      for (const [n, a] of Object.entries(attributes)) g.setAttribute(n, a);
      g.instanceCount = c.n;
      g.boundingSphere = bounds;
      return g;
    };
    const plain = geometry(this.shapes[c.shape]);
    const m = new Mesh(plain, wide ? this.mats.wide : this.mats.far);
    m.userData = { plain, rich: wide ? null : geometry(this.rich[c.shape]) };
    m.matrixAutoUpdate = false;
    m.visible = false;
    return m;
  }

  private own(p: Put, o: NonNullable<Chunk['own']>): Mesh | null {
    const pos = new Float32Array(o.pos.length);
    const n = o.spans.length / 4;
    for (let i = 0; i < n; i++) {
      const [from, lx, lz, r] = o.spans.subarray(4 * i, 4 * i + 4);
      const end = i + 1 < n ? o.spans[4 * i + 4] : o.pos.length / 3;
      const [x, z] = [p.x + lx * p.k, p.z + lz * p.k];
      const free = !this.taken(x, z);
      // on a slope it stands on the middle of its ground
      const y = free ? (this.height(x - r, z) + this.height(x + r, z) + this.height(x, z - r) + this.height(x, z + r)) / 4 : 0;
      for (let c = from * 3; c < end * 3; c += 3) {
        if (!free) {
          pos[c + 1] = -9000;
          continue;
        }
        pos[c] = p.x + o.pos[c] * p.k;
        pos[c + 1] = y + o.pos[c + 1];
        pos[c + 2] = p.z + o.pos[c + 2] * p.k;
      }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('aWall', new BufferAttribute(o.wall, 2));
    g.setAttribute('aFace', new BufferAttribute(o.face, 4));
    g.setAttribute('aPaint', new BufferAttribute(o.paint, 4, true));
    g.setIndex(new BufferAttribute(o.idx, 1));
    g.computeBoundingSphere();
    const m = new Mesh(g, this.mats.shapeFar);
    m.userData.own = true;
    m.matrixAutoUpdate = false;
    m.visible = false;
    return m;
  }

  /** Crowns of all trees, in pieces; near you plants.ts puts real ones in their place. */
  private plant(p: Put): void {
    const t = p.tile.reply.trees;
    const cells = new Map<number, number[]>();
    const SIDE = 520;
    for (let i = 0; i < t.length; i += 2) {
      const [x, z] = [p.x + t[i] * p.k, p.z + t[i + 1] * p.k];
      if (this.taken(x, z)) continue;
      const near = Math.floor(x / CELL) * 1048576 + Math.floor(z / CELL);
      const list = p.grove.get(near);
      if (list) list.push([x, z]);
      else p.grove.set(near, [[x, z]]);
      const key = Math.floor(x / SIDE) * 1048576 + Math.floor(z / SIDE);
      const cell = cells.get(key);
      if (cell) cell.push(x, z);
      else cells.set(key, [x, z]);
    }
    for (const c of cells.values()) {
      const n = c.length / 2;
      const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => plot(a, 7, 3) - plot(b, 7, 3));
      const [place, size, wall] = [new Float32Array(n * 4), new Float32Array(n * 4), new Uint8Array(n * 4)];
      let [x0, x1, y0, y1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity];
      order.forEach((o, i) => {
        const [x, z] = [c[2 * o], c[2 * o + 1]];
        const h = this.height(x, z);
        const dry = h > 1.5;
        const [a, b] = [plot(Math.round(x * 8), Math.round(z * 8), 1), plot(Math.round(x * 8), Math.round(z * 8), 2)];
        const w = dry ? 6.5 + 4.5 * a : 0;
        place.set([x, h - 0.4, z, a * 6.28], i * 4);
        size.set([w, w * 1.25, w, 0], i * 4);
        wall.set([30 + 20 * b, 50 + 18 * a, 25 + 9 * a, b * 255], i * 4);
        [x0, x1, y0, y1, z0, z1] = [Math.min(x0, x), Math.max(x1, x), Math.min(y0, h), Math.max(y1, h + 14), Math.min(z0, z), Math.max(z1, z)];
      });
      const g = new InstancedBufferGeometry();
      g.index = this.crown.index;
      for (const k of Object.keys(this.crown.attributes)) g.setAttribute(k, this.crown.attributes[k]);
      g.setAttribute('iPlace', new InstancedBufferAttribute(place, 4));
      g.setAttribute('iSize', new InstancedBufferAttribute(size, 4));
      g.setAttribute('iWall', new InstancedBufferAttribute(wall, 4, true));
      g.setAttribute('iRoof', new InstancedBufferAttribute(wall, 4, true));
      g.instanceCount = n;
      g.boundingSphere = new Sphere();
      g.boundingSphere.center.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
      g.boundingSphere.radius = Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + 20;
      const mesh = new Mesh(g, this.mats.trees);
      mesh.matrixAutoUpdate = false;
      mesh.userData = { plain: g, rich: null };
      p.group.add(mesh);
      p.far.push({ mesh, all: n, x: (x0 + x1) / 2, z: (z0 + z1) / 2 });
    }
    this.woods++;
  }

  /** Trees in a square of 22 m. */
  readonly trees = (cx: number, cz: number): [number, number][] => {
    const key = cx * 1048576 + cz;
    for (const p of this.puts.values()) {
      const list = p.grove.get(key);
      if (list) return list;
    }
    return [];
  };

  /** Who stands where, to land on roofs and to run into walls. */
  private sort(p: Put): void {
    const { boxes: b } = p;
    for (let i = 0; i < b.length; i += 8) {
      b[i] = p.x + b[i] * p.k;
      b[i + 1] = p.z + b[i + 1] * p.k;
      if (this.taken(b[i], b[i + 1])) continue;
      const y = this.height(b[i], b[i + 1]);
      b[i + 5] += y;
      b[i + 6] += y;
      const r = Math.hypot(b[i + 2], b[i + 3]);
      for (let a = Math.floor((b[i] - r) / BIN); a <= Math.floor((b[i] + r) / BIN); a++)
        for (let c = Math.floor((b[i + 1] - r) / BIN); c <= Math.floor((b[i + 1] + r) / BIN); c++) {
          const key = a * 1048576 + c;
          const list = p.bins.get(key);
          if (list) list.push(i);
          else p.bins.set(key, [i]);
        }
    }
  }

  /** Height of the roof over a spot, or -Infinity. */
  top(x: number, z: number): number {
    if (!this.group.visible) return -Infinity;
    let best = -Infinity;
    const key = Math.floor(x / BIN) * 1048576 + Math.floor(z / BIN);
    for (const p of this.puts.values()) {
      if (p.tile.z !== 14) continue;
      for (const i of p.bins.get(key) ?? []) {
        const b = p.boxes;
        if (b[i + 6] <= best) continue;
        const [c, s] = [Math.cos(b[i + 4]), Math.sin(b[i + 4])];
        const [dx, dz] = [x - b[i], z - b[i + 1]];
        if (Math.abs(c * dx - s * dz) < b[i + 2] && Math.abs(s * dx + c * dz) < b[i + 3] && (b[i + 7] < 0 || inside(p.tile.reply.rings, b[i + 7], (x - p.x) / p.k, (z - p.z) / p.k))) best = b[i + 6];
      }
    }
    return best;
  }

  private drop(key: string, p: Put): void {
    this.group.remove(p.group);
    for (const m of [...p.parts.flatMap((part) => part?.meshes ?? []), ...p.far.map((f) => f.mesh)]) {
      if (m.userData.own) m.geometry.dispose();
      else {
        for (const g of [m.userData.plain, m.userData.rich] as (InstancedBufferGeometry | null)[]) {
          if (!g) continue;
          // the corners belong to all houses of this shape
          for (const n of Object.keys(g.attributes)) if (n[0] !== 'i') g.deleteAttribute(n);
          g.index = null;
          g.dispose();
        }
      }
    }
    this.puts.delete(key);
    this.version++;
  }

  /** The ground changed here: what stands on it is put up again. */
  again(x0: number, z0: number, x1: number, z1: number): void {
    for (const [key, p] of this.puts) {
      const r = p.tile.reply.size / 2;
      if (p.x + r > x0 && p.x - r < x1 && p.z + r > z0 && p.z - r < z1) this.drop(key, p);
    }
  }

  dispose(): void {
    for (const [key, p] of this.puts) this.drop(key, p);
    for (const s of [...this.shapes, ...this.rich, this.crown]) s.dispose();
  }
}
