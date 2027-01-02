/** Heights of the real Earth round you, from Terrain Tiles, in a few finenesses. Each is a square of tiles that moves along with you. */

const FADE = 0.16; // of a tile: how softly it goes over where the next tile isn't there
const clamp = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

export class Mosaic {
  private readonly h: Float32Array;
  private readonly have: Uint8Array;
  /** for each tile: which of its eight neighbours are missing */
  private readonly gaps: Uint8Array;
  private ox = NaN;
  private oy = NaN;
  private readonly kept = new Map<string, Float32Array>();
  /** how much of the last answer was known, 0..1 */
  sure = 0;

  constructor(readonly z: number, /** tiles along the side, odd */ readonly tiles: number, /** heights along the side of a tile */ readonly n: number) {
    this.h = new Float32Array((tiles * n) ** 2);
    this.have = new Uint8Array(tiles * tiles);
    this.gaps = new Uint8Array(tiles * tiles).fill(255);
  }

  /** Lay the square round a place (0..1 over the whole map). True when it moved. */
  centre(u: number, v: number): boolean {
    const s = 2 ** this.z;
    const half = (this.tiles - 1) / 2;
    const [x, y] = [Math.floor(u * s) - half, Math.floor(v * s) - half];
    // it only moves when you are well over the edge, so that it doesn't go back and forth
    if (Math.abs(x - this.ox) < 1 && Math.abs(y - this.oy) < 1) return false;
    if (Math.abs(x - this.ox) === 1 || Math.abs(y - this.oy) === 1) {
      const [fx, fy] = [u * s - Math.floor(u * s), v * s - Math.floor(v * s)];
      const shy = (d: number, f: number): boolean => d === 0 || (d === 1 && f < 0.15) || (d === -1 && f > 0.85);
      if (shy(x - this.ox, fx) && shy(y - this.oy, fy)) return false;
    }
    [this.ox, this.oy] = [x, y];
    this.have.fill(0);
    for (const [key, h] of this.kept) this.lay(key, h);
    this.look();
    return true;
  }

  private cell(key: string): number {
    const [x, y] = key.split('/').map(Number);
    const s = 2 ** this.z;
    const i = (((x - this.ox) % s) + s) % s;
    const j = y - this.oy;
    return i < this.tiles && j >= 0 && j < this.tiles ? j * this.tiles + i : -1;
  }
  private lay(key: string, h: Float32Array): boolean {
    const at = this.cell(key);
    if (at < 0) return false;
    const { n, tiles } = this;
    const [i, j] = [at % tiles, Math.floor(at / tiles)];
    for (let r = 0; r < n; r++) this.h.set(h.subarray(r * n, (r + 1) * n), (j * n + r) * tiles * n + i * n);
    this.have[at] = 1;
    return true;
  }
  private look(): void {
    const { tiles } = this;
    for (let j = 0; j < tiles; j++)
      for (let i = 0; i < tiles; i++) {
        let g = 0;
        [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([a, b], k) => {
          const [x, y] = [i + a, j + b];
          if (x < 0 || y < 0 || x >= tiles || y >= tiles || !this.have[y * tiles + x]) g |= 1 << k;
        });
        this.gaps[j * tiles + i] = g;
      }
  }

  /** Tiles that are still missing, the ones near you first. */
  missing(u: number, v: number): { x: number; y: number; far: number }[] {
    const s = 2 ** this.z;
    const out: { x: number; y: number; far: number }[] = [];
    for (let j = 0; j < this.tiles; j++)
      for (let i = 0; i < this.tiles; i++) {
        const [x, y] = [this.ox + i, this.oy + j];
        if (this.have[j * this.tiles + i] || y < 0 || y >= s) continue;
        out.push({ x: ((x % s) + s) % s, y, far: Math.hypot(x + 0.5 - u * s, y + 0.5 - v * s) });
      }
    return out.sort((a, b) => a.far - b.far);
  }

  /** A tile has come. True when it lies in the square. */
  add(x: number, y: number, h: Float32Array): boolean {
    const key = `${x}/${y}`;
    this.kept.set(key, h);
    if (this.kept.size > this.tiles ** 2 * 2) this.kept.delete(this.kept.keys().next().value!);
    const there = this.lay(key, h);
    if (there) this.look();
    return there;
  }

  /** Height at a place, 0..1 over the whole map; `sure` says how far it is known. */
  at(u: number, v: number): number {
    const { tiles, n } = this;
    const s = 2 ** this.z;
    let x = u * s - this.ox;
    if (x < 0) x += s;
    else if (x >= s) x -= s;
    const y = v * s - this.oy;
    this.sure = 0;
    if (!(x >= 0 && y >= 0 && x < tiles && y < tiles)) return 0;
    const [i, j] = [Math.floor(x), Math.floor(y)];
    const t = j * tiles + i;
    if (!this.have[t]) return 0;
    const gap = this.gaps[t];
    let w = 1;
    if (gap) {
      const [fx, fy] = [x - i, y - j];
      if (gap & 1) w = Math.min(w, fx / FADE);
      if (gap & 2) w = Math.min(w, (1 - fx) / FADE);
      if (gap & 4) w = Math.min(w, fy / FADE);
      if (gap & 8) w = Math.min(w, (1 - fy) / FADE);
      if (gap & 16) w = Math.min(w, Math.max(fx, fy) / FADE);
      if (gap & 32) w = Math.min(w, Math.max(1 - fx, fy) / FADE);
      if (gap & 64) w = Math.min(w, Math.max(fx, 1 - fy) / FADE);
      if (gap & 128) w = Math.min(w, Math.max(1 - fx, 1 - fy) / FADE);
      w = clamp(w);
      w = w * w * (3 - 2 * w);
    }
    this.sure = w;
    // round curves through the points, not corners
    const row = tiles * n;
    const [a, b] = [x * n - 0.5, y * n - 0.5];
    const [p, q] = [Math.round(a), Math.round(b)];
    const [c, d] = [a - p, b - q];
    const [wx0, wx1, wx2] = [0.5 * (0.5 - c) ** 2, 0.75 - c * c, 0.5 * (0.5 + c) ** 2];
    const [wy0, wy1, wy2] = [0.5 * (0.5 - d) ** 2, 0.75 - d * d, 0.5 * (0.5 + d) ** 2];
    // beyond a tile that isn't there, its own edge goes on
    const lox = gap & 1 ? i * n : 0;
    const hix = gap & 2 ? i * n + n - 1 : row - 1;
    const loy = gap & 4 ? j * n : 0;
    const hiy = gap & 8 ? j * n + n - 1 : row - 1;
    const cx = (k: number): number => (k < lox ? lox : k > hix ? hix : k);
    const [x0, x1, x2] = [cx(p - 1), cx(p), cx(p + 1)];
    const { h } = this;
    const line = (k: number): number => {
      const o = (k < loy ? loy : k > hiy ? hiy : k) * row;
      return h[o + x0] * wx0 + h[o + x1] * wx1 + h[o + x2] * wx2;
    };
    return line(q - 1) * wy0 + line(q) * wy1 + line(q + 1) * wy2;
  }

  /** The square of a tile, 0..1 over the whole map: west, north, side. */
  square(x: number, y: number): [number, number, number] {
    const s = 2 ** this.z;
    return [x / s, y / s, 1 / s];
  }
}

/** All finenesses together. */
export class Relief {
  /** `sea`: the coarsest heights don't say where the coast runs, the map of the whole world does. */
  constructor(readonly levels: readonly Mosaic[] = [new Mosaic(8, 3, 256), new Mosaic(10, 3, 256), new Mosaic(12, 3, 512)], private readonly sea = true) {}

  /** Is the land fully known here in something finer than this level? Then the level doesn't show. */
  better(level: number, u: number, v: number): boolean {
    for (let k = level + 1; k < this.levels.length; k++) {
      this.levels[k].at(u, v);
      if (this.levels[k].sure >= 1) return true;
    }
    return false;
  }

  /** Height where it is known, mixed into `rough`, which is asked only where needed. `land`: the coarse map says that this is land. */
  height(u: number, v: number, rough: () => number, land: () => boolean): number {
    let left = 1;
    let sum = 0;
    for (let k = this.levels.length - 1; k >= 0 && left > 1e-3; k--) {
      const m = this.levels[k];
      let h = m.at(u, v);
      if (!m.sure) continue;
      if (k === 0 && this.sea) h = h < 1.4 ? (land() ? 1.4 : Math.min(h, -2)) : h;
      sum += left * m.sure * h;
      left *= 1 - m.sure;
    }
    return left > 1e-3 ? sum + left * rough() : sum;
  }
}
