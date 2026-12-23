import { BufferAttribute, BufferGeometry, Group, Mesh, Sphere, Vector3, type Material } from 'three';
import type { Terrain } from '../data/ground';
import { mulberry32 } from '../gen/rng';

const sstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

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

  private fbm(x: number, z: number, oct: number): number {
    let s = 0;
    let a = 0.5;
    for (let i = 0; i < oct; i++) {
      s += a * this.noise(x, z);
      [x, z] = [x * 1.62 - z * 1.18 + 17.3, x * 1.18 + z * 1.62 - 9.1]; // turned, so that no grid shows
      a *= 0.5;
    }
    return s * 1.4;
  }

  private ridges(x: number, z: number, oct: number): number {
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

  private craters(x: number, z: number): number {
    let h = 0;
    const sizes = [2300, 900, 330, 110, 36, 11];
    for (let k = 0; k < sizes.length; k++) {
      const cell = sizes[k] * 3;
      const cx = Math.floor(x / cell);
      const cz = Math.floor(z / cell);
      for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++) {
          const q = this.hash(cx + i, cz + j, k * 7);
          if (q > this.t.craters * (k < 3 ? 0.45 : 0.6)) continue;
          const r = sizes[k] * (0.45 + 0.75 * this.hash(cx + i, cz + j, k * 7 + 1));
          const dx = x - (cx + i + 0.15 + 0.7 * this.hash(cx + i, cz + j, k * 7 + 2)) * cell;
          const dz = z - (cz + j + 0.15 + 0.7 * this.hash(cx + i, cz + j, k * 7 + 3)) * cell;
          const d2 = (dx * dx + dz * dz) / (r * r);
          if (d2 > 3.2) continue;
          const d = Math.sqrt(d2);
          const worn = 0.35 + 0.65 * this.hash(cx + i, cz + j, k * 7 + 4);
          const depth = Math.min(r * 0.22, 95 + r * 0.05) * worn;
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
    if (t.craters > 0) h += this.craters(x, z);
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
export const LEAF = 40; // m
export const LEVELS = 13; // the coarsest tile is 160 km wide: the ship can see that far

interface Tile {
  key: string;
  level: number;
  /** corner, in tiles of this level */
  ix: number;
  iz: number;
  mesh: Mesh;
  used: number;
}

/** Two triangles for each square, split along the diagonal on which the ground around it bends less: so ridges and gullies follow the edges of triangles
 *  instead of zigzagging across them. */
export function squares(h: Float32Array): Uint16Array {
  const row = N + 3; // one ring outside: the skirt that hides gaps between tiles of different size
  const idx = new Uint16Array((N + 2) ** 2 * 6);
  let k = 0;
  // how much the line from i to j turns, with the corners before and after it
  const bend = (i: number, j: number): number => Math.abs(h[i - (j - i)] - h[i] - h[j] + h[j + (j - i)]);
  for (let z = 0; z < N + 2; z++)
    for (let x = 0; x < N + 2; x++) {
      const i = z * row + x;
      const [a, b, c, d] = [i, i + 1, i + row, i + row + 1];
      const inner = x > 0 && z > 0 && x < N + 1 && z < N + 1;
      idx.set((inner ? bend(b, c) <= bend(a, d) : Math.abs(h[b] - h[c]) <= Math.abs(h[a] - h[d])) ? [a, c, b, b, c, d] : [a, c, d, a, d, b], k);
      k += 6;
    }
  return idx;
}

/** The ground around you: tiles that get finer toward your feet, made as they are needed. */
export class TileField {
  readonly group = new Group();
  private readonly tiles = new Map<string, Tile>();
  private wanted: { level: number; ix: number; iz: number; d: number }[] = [];
  private clock = 0;
  /** goes up whenever other tiles are shown */
  version = 0;
  private shown = '';

  constructor(
    private readonly field: HeightField,
    private readonly material: Material,
    /** drop of the far ground on small round worlds: metres = distance² × this */
    private readonly bend: number,
  ) {}

  private build(level: number, ix: number, iz: number): Tile {
    const size = LEAF * 2 ** level;
    const step = size / N;
    const x0 = ix * size;
    const z0 = iz * size;
    // heights with a border of 1, for smooth normals across tiles
    const w = N + 3;
    const h = new Float32Array(w * w);
    let lo = Infinity;
    let hi = -Infinity;
    for (let j = 0; j < w; j++)
      for (let i = 0; i < w; i++) {
        const v = this.field.height(x0 + (i - 1) * step, z0 + (j - 1) * step);
        h[j * w + i] = v;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    const pos = new Float32Array(w * w * 3);
    const nor = new Float32Array(w * w * 3);
    const skirt = step * 1.5 + 0.2;
    for (let j = 0; j < w; j++)
      for (let i = 0; i < w; i++) {
        const k = (j * w + i) * 3;
        const ci = Math.min(N + 1, Math.max(1, i));
        const cj = Math.min(N + 1, Math.max(1, j));
        const c = cj * w + ci;
        const edge = ci !== i || cj !== j;
        pos[k] = (ci - 1) * step;
        pos[k + 1] = h[c] - (edge ? skirt : 0);
        pos[k + 2] = (cj - 1) * step;
        const nx = h[c - 1] - h[c + 1];
        const nz = h[c - w] - h[c + w];
        const len = Math.hypot(nx, 2 * step, nz);
        nor[k] = nx / len;
        nor[k + 1] = (2 * step) / len;
        nor[k + 2] = nz / len;
      }
    const g = new BufferGeometry();
    g.setIndex(new BufferAttribute(squares(h), 1));
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('normal', new BufferAttribute(nor, 3));
    const drop = this.bend * (size * 2) ** 2;
    g.boundingSphere = new Sphere(new Vector3(size / 2, (lo + hi - drop) / 2, size / 2), Math.hypot(size * 0.71, (hi - lo + drop) / 2 + skirt));
    const mesh = new Mesh(g, this.material);
    mesh.position.set(x0, 0, z0);
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    mesh.frustumCulled = this.bend < 1e-6; // the bend moves far tiles more than their bounds allow for
    mesh.visible = false;
    this.group.add(mesh);
    const tile = { key: `${level},${ix},${iz}`, level, ix, iz, mesh, used: this.clock };
    this.tiles.set(tile.key, tile);
    return tile;
  }

  private visit(level: number, ix: number, iz: number, x: number, z: number, up: number, out: Tile[]): void {
    const tile = this.tiles.get(`${level},${ix},${iz}`)!;
    tile.used = this.clock;
    const size = LEAF * 2 ** level;
    const d = Math.hypot(x - (ix + 0.5) * size, z - (iz + 0.5) * size, up);
    if (level > 0 && d < size * 1.45) {
      let ready = true;
      for (let k = 0; k < 4; k++) {
        const [cx, cz] = [ix * 2 + (k & 1), iz * 2 + (k >> 1)];
        const c = this.tiles.get(`${level - 1},${cx},${cz}`);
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

  /** Bring the tiles up to date for someone at x, z, `up` metres above the ground; spends at most about `ms` making new ones. True when nothing is missing. */
  update(x: number, z: number, ms: number, up = 0): boolean {
    this.clock++;
    const until = performance.now() + ms;
    const top = LEVELS - 1;
    const size = LEAF * 2 ** top;
    const [cx, cz] = [Math.floor(x / size), Math.floor(z / size)];
    const out: Tile[] = [];
    this.wanted = [];
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        if (!this.tiles.has(`${top},${cx + i},${cz + j}`)) this.build(top, cx + i, cz + j);
        this.visit(top, cx + i, cz + j, x, z, up, out);
      }
    const key = out.map((t) => t.key).join(';');
    if (key !== this.shown) {
      this.shown = key;
      this.version++;
      for (const t of this.tiles.values()) t.mesh.visible = false;
      for (const t of out) t.mesh.visible = true;
    }
    this.wanted.sort((a, b) => a.d - b.d);
    let made = 0;
    for (const w of this.wanted) {
      if (made > 0 && performance.now() > until) break;
      this.build(w.level, w.ix, w.iz);
      made++;
    }
    if (this.clock % 120 === 0)
      for (const [k, t] of this.tiles)
        if (this.clock - t.used > 600) {
          this.group.remove(t.mesh);
          t.mesh.geometry.dispose();
          this.tiles.delete(k);
        }
    return this.wanted.length === 0;
  }

  dispose(): void {
    for (const t of this.tiles.values()) t.mesh.geometry.dispose();
    this.tiles.clear();
    this.group.clear();
  }
}
