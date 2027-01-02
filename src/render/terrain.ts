import { BatchedMesh, BufferAttribute, BufferGeometry, Group, Matrix4, Sphere, Vector3, type Material } from 'three';
import type { Terrain } from '../data/ground';
import { mulberry32 } from '../gen/rng';
import { reach, Skyline, type Sight } from './sight';

const sstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** how wide craters are, m */
const CRATERS = [2300, 900, 330, 110, 36, 11];
const BIG_CRATERS = [26000, 8000];

/** Height of the ground (m) anywhere on the plain, the same every visit. */
export class HeightField {
  private readonly perm = new Uint8Array(512);
  private readonly dirX = new Float32Array(256);
  private readonly dirZ = new Float32Array(256);
  private readonly dune: [number, number];
  private readonly home: number;

  constructor(
    readonly t: Terrain,
    seed: number,
  ) {
    const r = mulberry32(seed ^ 0x6d2b79f5);
    for (let i = 0; i < 256; i++) {
      this.perm[i] = i;
      const a = r() * Math.PI * 2;
      this.dirX[i] = Math.cos(a);
      this.dirZ[i] = Math.sin(a);
    }
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [this.perm[i], this.perm[j]] = [this.perm[j], this.perm[i]];
    }
    this.perm.copyWithin(256, 0, 256);
    const a = r() * Math.PI * 2;
    this.dune = [Math.cos(a), Math.sin(a)];
    this.home = this.fbm(1.7, -2.9, 3);
  }

  /** Gradient noise, about -0.7..0.7. */
  noise(x: number, z: number): number {
    const xi = Math.floor(x);
    const zi = Math.floor(z);
    const fx = x - xi;
    const fz = z - zi;
    const X = xi & 255;
    const Z = zi & 255;
    const p = this.perm;
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
    const v = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
    const a = p[p[X] + Z];
    const b = p[p[X + 1] + Z];
    const c = p[p[X] + Z + 1];
    const d = p[p[X + 1] + Z + 1];
    const na = this.dirX[a] * fx + this.dirZ[a] * fz;
    const nb = this.dirX[b] * (fx - 1) + this.dirZ[b] * fz;
    const nc = this.dirX[c] * fx + this.dirZ[c] * (fz - 1);
    const nd = this.dirX[d] * (fx - 1) + this.dirZ[d] * (fz - 1);
    const top = na + (nb - na) * u;
    return top + (nc + (nd - nc) * u - top) * v;
  }

  protected fbm(x: number, z: number, oct: number): number {
    let s = 0;
    let a = 0.5;
    for (let i = 0; i < oct; i++) {
      s += a * this.noise(x, z);
      [x, z] = [x * 1.62 - z * 1.18 + 17.3, x * 1.18 + z * 1.62 - 9.1]; // turned, so that no grid shows
      a *= 0.5;
    }
    return s * 1.4;
  }

  protected ridges(x: number, z: number, oct: number): number {
    let s = 0;
    let a = 0.55;
    let w = 1;
    for (let i = 0; i < oct; i++) {
      let r = 1 - Math.abs(this.noise(x, z)) * 1.9;
      r = Math.max(0, r) ** 2;
      s += a * r * w;
      w = Math.min(1, r * 1.6);
      [x, z] = [x * 1.62 - z * 1.18 + 5.7, x * 1.18 + z * 1.62 + 3.3];
      a *= 0.5;
    }
    return s;
  }

  private hash(x: number, z: number, k: number): number {
    let h = Math.imul(x, 374761393) ^ Math.imul(z, 668265263) ^ Math.imul(k + this.perm[k & 255], 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1103515245);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  protected craters(x: number, z: number, sizes: readonly number[], first = 0): number {
    let h = 0;
    for (let k = 0; k < sizes.length; k++) {
      const cell = sizes[k] * 3;
      const n = (k + first) * 7;
      const cx = Math.floor(x / cell);
      const cz = Math.floor(z / cell);
      for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++) {
          const q = this.hash(cx + i, cz + j, n);
          if (q > this.t.craters * (k + first < 3 ? 0.45 : 0.6)) continue;
          const r = sizes[k] * (0.45 + 0.75 * this.hash(cx + i, cz + j, n + 1));
          const dx = x - (cx + i + 0.15 + 0.7 * this.hash(cx + i, cz + j, n + 2)) * cell;
          const dz = z - (cz + j + 0.15 + 0.7 * this.hash(cx + i, cz + j, n + 3)) * cell;
          const d2 = (dx * dx + dz * dz) / (r * r);
          if (d2 > 3.2) continue;
          const d = Math.sqrt(d2);
          const worn = 0.35 + 0.65 * this.hash(cx + i, cz + j, n + 4);
          const depth = Math.min(r * 0.22, 95 + r * 0.05, 800 + r * 0.02) * worn * (first < 0 ? 1.6 : 1);
          // a bowl with a raised rim that dies away outside
          let c = d < 1 ? -1 + 1.28 * d2 * (1.5 - 0.5 * d2) - 0.02 : 0.26 * ((1.79 - d) / 0.79) ** 2;
          if (r > 420 && d < 1) {
            // big ones have a flat floor, a wall that slumped in steps and a mountain in the middle
            const wall = sstep(0.55, 1, d);
            const steps = wall + 0.05 * Math.sin(wall * 18 + 2 * this.noise(x / 190, z / 190)) * (1 - wall) * Math.min(1, wall * 6);
            c = -1 + 1.26 * steps + 0.62 * Math.exp(-d2 * 55) * (0.75 + 0.7 * this.noise(x / 120, z / 120));
          }
          h += depth * c;
        }
    }
    return h;
  }

  /** What makes you feel small: mountain chains some kilometres high, canyons, and craters as wide as a city. Never close to the landing place. */
  private grand(x: number, z: number): number {
    const t = this.t;
    const away = sstep(3500, 15000, Math.hypot(x, z));
    if (away <= 0) return 0;
    let h = 0;
    const high = Math.min(4200, t.mountains * 5 + t.hills * 4);
    const chain = sstep(0.02, 0.3, this.fbm(x / 29000 + 41.3, z / 29000 - 17.9, 2));
    if (chain > 0) h += high * chain * this.ridges(x / 12500 - 3.7, z / 12500 + 6.1, 5);
    const c = Math.abs(this.fbm(x / 42000 - 23.1, z / 42000 + 37.7, 4));
    if (c < 0.06 && chain < 1) {
      // walls that drop in two steps to a flat floor
      const wall = 0.55 * sstep(0.014, 0.027, c) + 0.45 * sstep(0.033, 0.055, c);
      h -= Math.min(1500, t.hills * 9) * (1 - wall) * (1 - chain);
    }
    if (t.craters > 0) h += this.craters(x, z, BIG_CRATERS, -2);
    return h * away;
  }

  height(x: number, z: number): number {
    const t = this.t;
    let h = t.hills * this.fbm(x / 850 + 3.1, z / 850 - 7.7, 5);
    // large lands and seas, for looking down on; nothing changes near the landing place
    if (t.sea !== null) h += t.hills * 2.2 * (this.fbm(x / 26000 + 1.7, z / 26000 - 2.9, 3) - this.home);
    if (t.mountains > 0) {
      const mask = sstep(-0.02, 0.32, this.fbm(x / 7000 - 11.3, z / 7000 + 4.9, 2));
      if (mask > 0) h += t.mountains * mask * this.ridges(x / 2900 + 1.3, z / 2900 + 8.1, 6);
    }
    if (t.terraces > 0) {
      const step = 26;
      const s = h / step + 0.35 * this.noise(x / 160, z / 160);
      const f = s - Math.floor(s);
      const flat = (Math.floor(s) + sstep(0.55, 0.95, f)) * step;
      h += (flat - h) * t.terraces * sstep(4, 40, h);
    }
    if (t.craters > 0) h += this.craters(x, z, CRATERS);
    h += this.grand(x, z);
    if (t.cracks > 0) {
      const c = Math.abs(this.fbm(x / 1100 + 20, z / 1100 + 20, 3));
      const w = 0.018;
      // a crack between two low ridges, as on Europa
      h += t.cracks * (0.42 * Math.exp(-(((c - 2.1 * w) / (1.1 * w)) ** 2)) - 0.75 * Math.exp(-((c / w) ** 2)));
      const c2 = Math.abs(this.fbm(x / 310 - 9, z / 310 + 31, 2));
      h += t.cracks * 0.22 * (0.5 * Math.exp(-(((c2 - 0.05) / 0.03) ** 2)) - 0.8 * Math.exp(-((c2 / 0.025) ** 2)));
    }
    if (t.dunes > 0) {
      const mask = sstep(-0.12, 0.22, this.fbm(x / 1300 + 50, z / 1300, 2)) * (1 - sstep(60, 160, h));
      if (mask > 0) {
        const wl = 34 + t.dunes * 5;
        const s = (x * this.dune[0] + z * this.dune[1]) / wl + 1.7 * this.noise(x / (wl * 4), z / (wl * 4)) + 0.4 * this.noise(x / wl, z / wl);
        const f = s - Math.floor(s);
        // gentle windward side, steep lee side
        const prof = f < 0.72 ? sstep(-0.1, 0.8, f) / 0.968 : 1 - sstep(0.72, 1.02, f) * 0.985;
        h += t.dunes * mask * prof * (0.65 + 0.5 * this.noise(x / 210, z / 210));
      }
    }
    h += t.rough * (this.fbm(x / 30, z / 30, 3) + 0.22 * this.noise(x / 4.3, z / 4.3));
    return h;
  }

  /** Steepness (0 flat) around a point. */
  slope(x: number, z: number, d = 3): number {
    return Math.hypot(this.height(x + d, z) - this.height(x - d, z), this.height(x, z + d) - this.height(x, z - d)) / (2 * d);
  }

  /** A flat, dry place near the origin with some relief around it. */
  landingSpot(): [number, number] {
    let best: [number, number] = [0, 0];
    let bestScore = -Infinity;
    for (let i = 0; i < 260; i++) {
      const a = i * 2.39996;
      const r = 95 * Math.sqrt(i) * (1 + i / 130);
      const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
      const h = this.height(x, z);
      if (this.t.sea !== null && h < this.t.sea + 1.5) continue;
      let far = -Infinity;
      for (let k = 0; k < 8; k++) far = Math.max(far, this.height(x + Math.cos(k * 0.785) * 1500, z + Math.sin(k * 0.785) * 1500) - h);
      const shore = this.t.sea === null ? 0 : Math.exp(-(h - this.t.sea) / 12) * 1.2;
      const score = -6 * this.slope(x, z, 6) + Math.min(1.4, far / 250) + shore - i * 0.002;
      if (score > bestScore) [best, bestScore] = [[x, z], score];
    }
    return best;
  }
}

const N = 32; // squares along the side of a tile
const EDGE = 3; // squares of land around a tile that are looked at for the light in its hollows
const ROW = N + 3; // corners along the side: with one ring outside, the skirt that hides gaps between tiles of different size
export const LEAF = 40; // m
export const LEVELS = 13; // the coarsest tile is 160 km wide: the ship can see that far
/** Tiles this fine lie at your feet. The rest is far enough away for a simpler, quicker way to sort out what is in front. */
const NEAR_LEVELS = 2;
/** Places for tiles in each of the two batches; when they run out, the tile that was out of use longest makes room. */
const SLOTS = 320;

interface Tile {
  key: number;
  level: number;
  /** corner, in tiles of this level */
  ix: number;
  iz: number;
  /** where it lies in its batch */
  batch: BatchedMesh;
  slot: number;
  lo: number;
  hi: number;
  /** heights as drawn */
  h: Float32Array;
  used: number;
  /** the land has changed since it was made */
  old: boolean;
}

const keyOf = (level: number, ix: number, iz: number): number => (level * 4194304 + (ix + 2097152)) * 4194304 + (iz + 2097152);

/** Two triangles for each square, split along the diagonal on which the ground around it bends less: so ridges and gullies follow the edges of triangles
 *  instead of zigzagging across them. */
export function squares(h: Float32Array, idx = new Uint16Array((N + 2) ** 2 * 6)): Uint16Array<ArrayBuffer> {
  const row = ROW;
  let k = 0;
  // how much the line from i to j turns, with the corners before and after it
  const bend = (i: number, j: number): number => Math.abs(h[i - (j - i)] - h[i] - h[j] + h[j + (j - i)]);
  for (let z = 0; z < N + 2; z++)
    for (let x = 0; x < N + 2; x++) {
      const i = z * row + x;
      const [a, b, c, d] = [i, i + 1, i + row, i + row + 1];
      const inner = x > 0 && z > 0 && x < N + 1 && z < N + 1;
      const turn = inner ? bend(b, c) <= bend(a, d) : Math.abs(h[b] - h[c]) <= Math.abs(h[a] - h[d]);
      idx[k++] = a;
      idx[k++] = c;
      idx[k++] = turn ? b : d;
      idx[k++] = turn ? b : a;
      idx[k++] = turn ? c : d;
      idx[k++] = turn ? d : b;
    }
  return idx;
}

/** The ground around you: tiles that get finer toward your feet, made as they are needed. All of them lie in two batches, each drawn at one go;
 *  a tile that is no longer needed gives its place to a new one. Corners are kept as whole numbers of 16 bits, spread over the height of the tile. */
export class TileField {
  readonly group = new Group();
  private readonly tiles = new Map<number, Tile>();
  private readonly batches: { mesh: BatchedMesh; free: number[] }[];
  private wanted: { level: number; ix: number; iz: number; d: number }[] = [];
  private clock = 0;
  /** goes up whenever other tiles are shown */
  version = 0;
  /** the tiles that cover the land now, in view or not */
  private cover: Tile[] = [];
  private spare: Tile[] = [];
  private readonly skyline: Skyline;
  /** one tile's worth of numbers, used again for every tile that is made */
  private readonly raw = new Float32Array((N + 1 + 2 * EDGE) ** 2);
  private readonly draft: BufferGeometry;
  private readonly place = new Matrix4();

  constructor(
    private readonly field: HeightField,
    materials: { near: Material; far: Material },
    /** drop of the far ground on small round worlds: metres = distance² × this */
    private readonly bend: number,
    /** sizes of tile; each is twice as wide as the one before */
    private readonly levels = LEVELS,
  ) {
    this.skyline = new Skyline(bend);
    this.draft = new BufferGeometry();
    this.draft.setIndex(new BufferAttribute(new Uint16Array((N + 2) ** 2 * 6), 1));
    this.draft.setAttribute('position', new BufferAttribute(new Int16Array(ROW * ROW * 4), 4, true));
    this.draft.setAttribute('aSlope', new BufferAttribute(new Int16Array(ROW * ROW * 4), 4, true));
    this.draft.boundingSphere = new Sphere(new Vector3(0.5, 0, 0.5), 0.8);
    this.batches = [materials.near, materials.far].map((m) => {
      const mesh = new BatchedMesh(SLOTS, SLOTS * ROW * ROW, SLOTS * (N + 2) ** 2 * 6, m);
      mesh.frustumCulled = mesh.perObjectFrustumCulled = false; // see look()
      mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
      return { mesh, free: [] };
    });
  }

  /** An empty place, or the one of the tile that has been out of use longest. */
  private slot(b: { mesh: BatchedMesh; free: number[] }): number {
    if (b.free.length) return b.free.pop()!;
    if (b.mesh.instanceCount < SLOTS) {
      const id = b.mesh.addInstance(b.mesh.addGeometry(this.draft));
      b.mesh.setVisibleAt(id, false);
      return id;
    }
    let old: Tile | null = null;
    for (const t of this.tiles.values()) if (t.batch === b.mesh && t.used < this.clock && (!old || t.used < old.used)) old = t;
    if (!old) return -1;
    this.drop(old);
    return b.free.pop()!;
  }

  private drop(t: Tile): void {
    t.batch.setVisibleAt(t.slot, false);
    this.batches.find((b) => b.mesh === t.batch)!.free.push(t.slot);
    this.tiles.delete(t.key);
    this.spare.push(t);
  }

  private build(level: number, ix: number, iz: number): boolean {
    const batch = this.batches[level < NEAR_LEVELS ? 0 : 1];
    const key = keyOf(level, ix, iz);
    const again = this.tiles.get(key);
    const slot = again?.slot ?? this.slot(batch);
    if (slot < 0) return false;
    const size = LEAF * 2 ** level;
    const step = size / N;
    const x0 = ix * size;
    const z0 = iz * size;
    const w = N + 1 + 2 * EDGE;
    const { raw } = this;
    for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) raw[j * w + i] = this.field.height(x0 + (i - EDGE) * step, z0 + (j - EDGE) * step);
    const h = again?.h ?? this.spare.pop()?.h ?? new Float32Array(ROW * ROW);
    let lo = Infinity;
    let hi = -Infinity;
    for (let j = 0; j < ROW; j++)
      for (let i = 0; i < ROW; i++) {
        const v = raw[(j + EDGE - 1) * w + i + EDGE - 1];
        h[j * ROW + i] = v;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    const skirt = step * 1.5 + 0.2;
    lo -= skirt;
    const [mid, half] = [(lo + hi) / 2, Math.max(1e-3, (hi - lo) / 2)];
    const pos = this.draft.getAttribute('position').array as Int16Array;
    const slope = this.draft.getAttribute('aSlope').array as Int16Array;
    const q = (v: number): number => Math.round(Math.min(1, Math.max(-1, v)) * 32767);
    for (let j = 0; j < ROW; j++)
      for (let i = 0; i < ROW; i++) {
        const k = (j * ROW + i) * 4;
        const ci = Math.min(N + 1, Math.max(1, i));
        const cj = Math.min(N + 1, Math.max(1, j));
        const c = (cj + EDGE - 1) * w + ci + EDGE - 1;
        const edge = ci !== i || cj !== j;
        pos[k] = q((ci - 1) / N);
        pos[k + 1] = q((raw[c] - (edge ? skirt : 0) - mid) / half);
        pos[k + 2] = q((cj - 1) / N);
        const nx = raw[c - 1] - raw[c + 1];
        const nz = raw[c - w] - raw[c + w];
        const len = Math.hypot(nx, 2 * step, nz);
        slope[k] = q(nx / len);
        slope[k + 1] = q(nz / len);
        // light baked into the ground: how far the land round about rises over this place
        const rise = (r: number): number => (raw[c - r] + raw[c + r] + raw[c - r * w] + raw[c + r * w] - 4 * raw[c]) / (4 * r * step);
        slope[k + 2] = q(rise(1) * 0.8 + rise(3) * 1.6);
      }
    squares(h, this.draft.getIndex()!.array as Uint16Array<ArrayBuffer>);
    batch.mesh.setGeometryAt(batch.mesh.getGeometryIdAt(slot), this.draft);
    batch.mesh.setMatrixAt(slot, this.place.makeScale(size, half, size).setPosition(x0, mid, z0));
    if (again) {
      Object.assign(again, { lo, hi, old: false });
      this.version++;
    } else this.tiles.set(key, { key, level, ix, iz, batch: batch.mesh, slot, lo, hi, h, used: this.clock, old: false });
    return true;
  }

  private visit(level: number, ix: number, iz: number, x: number, z: number, up: number, out: Tile[]): void {
    const tile = this.tiles.get(keyOf(level, ix, iz))!;
    tile.used = this.clock;
    const size = LEAF * 2 ** level;
    const d = Math.hypot(x - (ix + 0.5) * size, z - (iz + 0.5) * size, up);
    if (tile.old) this.wanted.push({ level, ix, iz, d: d / size - level - 2 });
    if (level > 0 && d < size * 1.45) {
      let ready = true;
      for (let k = 0; k < 4; k++) {
        const [cx, cz] = [ix * 2 + (k & 1), iz * 2 + (k >> 1)];
        const c = this.tiles.get(keyOf(level - 1, cx, cz));
        if (c) c.used = this.clock;
        else {
          ready = false;
          this.wanted.push({ level: level - 1, ix: cx, iz: cz, d: d / size - level });
        }
      }
      if (ready) {
        for (let k = 0; k < 4; k++) this.visit(level - 1, ix * 2 + (k & 1), iz * 2 + (k >> 1), x, z, up, out);
        return;
      }
    }
    out.push(tile);
  }

  /** The land between these corners has changed: its tiles are made again, and stay as they are until then. */
  stale(x0: number, z0: number, x1: number, z1: number, same: (x: number, z: number) => boolean): void {
    for (const t of this.tiles.values()) {
      const size = LEAF * 2 ** t.level;
      if ((t.ix + 1) * size > x0 && t.ix * size < x1 && (t.iz + 1) * size > z0 && t.iz * size < z1 && !t.old) t.old = ![[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0.5]].every(([i, j]) => same((t.ix + i) * size, (t.iz + j) * size));
    }
  }

  /** Bring the tiles up to date for someone at x, z, `up` metres above the ground; spends at most about `ms` making new ones. True when nothing is missing. */
  update(x: number, z: number, ms: number, up = 0): boolean {
    this.clock++;
    const until = performance.now() + ms;
    const top = this.levels - 1;
    const size = LEAF * 2 ** top;
    const [cx, cz] = [Math.floor(x / size), Math.floor(z / size)];
    const out: Tile[] = [];
    this.wanted = [];
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        if (!this.tiles.has(keyOf(top, cx + i, cz + j))) this.build(top, cx + i, cz + j);
        this.visit(top, cx + i, cz + j, x, z, up, out);
      }
    if (out.length !== this.cover.length || out.some((t, i) => t !== this.cover[i])) {
      this.version++;
      for (const t of this.cover) t.batch.setVisibleAt(t.slot, false);
      for (const t of out) t.batch.setVisibleAt(t.slot, true);
      this.cover = out;
    }
    this.wanted.sort((a, b) => a.d - b.d);
    let made = 0;
    for (const w of this.wanted) {
      if (made > 0 && performance.now() > until) break;
      if (!this.build(w.level, w.ix, w.iz)) break;
      made++;
    }
    return this.wanted.length === 0;
  }

  /** tiles that are still to be made for this view */
  get missing(): number {
    return this.wanted.length;
  }

  /** The tiles that cover the land now. */
  get squares(): { x: number; z: number; size: number }[] {
    return this.cover.map((t) => ({ x: t.ix * LEAF * 2 ** t.level, z: t.iz * LEAF * 2 ** t.level, size: LEAF * 2 ** t.level }));
  }

  /** Lowest corner of the drawn square at x, z; `d`: how far away that is. */
  private readonly low = (x: number, z: number, d: number): number => {
    let level = Math.max(0, Math.min(LEVELS - 1, Math.floor(Math.log2(d / LEAF / 4))));
    for (; level < LEVELS; level++) {
      const size = LEAF * 2 ** level;
      const [ix, iz] = [Math.floor(x / size), Math.floor(z / size)];
      const t = this.tiles.get(keyOf(level, ix, iz));
      if (!t || t.used !== this.clock) continue;
      const k = (1 + Math.floor((z / size - iz) * N)) * ROW + 1 + Math.floor((x / size - ix) * N);
      return Math.min(t.h[k], t.h[k + 1], t.h[k + ROW], t.h[k + ROW + 1]);
    }
    return -Infinity;
  };

  /** Look at the skyline from here. True when it was measured anew. */
  survey(eye: Vector3): boolean {
    return this.skyline.update(eye, this.version, this.low);
  }
  /** Is something `wide` m across, reaching up to `top`, behind a hill, seen from where the skyline was measured? */
  readonly hidden = (m: { x: number; z: number; top: number; wide: number }): boolean => this.skyline.hides(m.x - m.wide, m.z - m.wide, 2 * m.wide, m.top);

  /** Show only the tiles that this view can see. `hills`: also leave out what is wholly behind them. */
  look(sight: Sight, hills: boolean): void {
    for (const t of this.cover) {
      const size = LEAF * 2 ** t.level;
      const [x, z] = [t.ix * size, t.iz * size];
      const seen = sight.square(x, z, size, t.lo, t.hi) && !(hills && this.skyline.hides(x, z, size, t.hi));
      if (seen !== t.batch.getVisibleAt(t.slot)) t.batch.setVisibleAt(t.slot, seen);
    }
  }

  /** Show the tiles within `r` metres of a place, whichever way you look: what throws shadows on what you see may stand behind you. */
  lookAround(x: number, z: number, r: number): void {
    for (const t of this.cover) {
      const size = LEAF * 2 ** t.level;
      const seen = reach(x, z, t.ix * size, t.iz * size, size)[0] < r;
      if (seen !== t.batch.getVisibleAt(t.slot)) t.batch.setVisibleAt(t.slot, seen);
    }
  }

  dispose(): void {
    for (const b of this.batches) b.mesh.dispose();
    this.draft.dispose();
    this.tiles.clear();
    this.cover = [];
    this.group.clear();
  }
}
