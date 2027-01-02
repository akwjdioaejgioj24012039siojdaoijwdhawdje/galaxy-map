import { stored } from './store';

/** Reads pieces of the huge pictures (GeoTIFF with tiles and smaller copies inside, "COG") that the space agencies keep on public servers. */

/** One size of the picture: points across and down, and where its lists of places and lengths of tiles start in the file. */
export interface Size { w: number; h: number; at: number; len: number }
export interface Sheet {
  url: string;
  /** packed with deflate or LZW */
  pack: 'deflate' | 'lzw';
  /** heights as 32-bit numbers, or a grey picture */
  kind: 'f32' | 'u8';
  /** how the points of a row were written: 1 as they are, 2 as steps from one to the next, 3 the same for the bytes of 32-bit numbers */
  steps: 1 | 2 | 3;
  /** the largest first, each about half as wide as the one before */
  sizes: readonly Size[];
  /** points without data have this value or less */
  none: number;
}

export const TILE = 512;
const PAGE = 128; // entries of a list fetched at a time

export function piece(url: string, from: number, n: number): Promise<Uint8Array<ArrayBuffer>> {
  return stored(`${url}?${from}-${n}`, async () => {
    const r = await fetch(url, { headers: { Range: `bytes=${from}-${from + n - 1}` }, signal: AbortSignal.timeout(40000) });
    if (r.status !== 206) throw new Error(`${url}: HTTP ${r.status}`);
    return new Uint8Array(await r.arrayBuffer());
  });
}

/** The LZW of TIFF files: codes of 9 to 12 bits, the highest bit first. */
export function unlzw(b: Uint8Array, size: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(size);
  // the string of a code, as a piece of what has been written: each new one is the last string and the letter after it
  const from = new Int32Array(4097);
  const long = new Int32Array(4097);
  let [at, bits, buf, held, next, last, size_] = [0, 9, 0, 0, 258, -1, 0];
  let p = 0;
  while (at < size) {
    while (held < bits) {
      if (p >= b.length) return out;
      buf = ((buf << 8) | b[p++]) & 0xffffff;
      held += 8;
    }
    const code = (buf >> (held - bits)) & ((1 << bits) - 1);
    held -= bits;
    if (code === 257) break;
    if (code === 256) {
      [bits, next, last] = [9, 258, -1];
      continue;
    }
    if (last >= 0 && next < 4096) {
      from[next] = last;
      long[next++] = size_ + 1;
    }
    const start = at;
    if (code < 256) out[at++] = code;
    else if (code < next) for (let i = from[code], end = i + long[code]; i < end && at < size; i++) out[at++] = out[i];
    else throw new Error('LZW: broken');
    [last, size_] = [start, at - start];
    if (next + 1 >= 1 << bits && bits < 12) bits++;
  }
  return out;
}

/** Undo the steps along the rows of a tile. */
export function unstep(b: Uint8Array<ArrayBuffer>, steps: 1 | 2 | 3, kind: 'f32' | 'u8'): Float32Array | Uint8Array {
  const row = kind === 'f32' ? TILE * 4 : TILE;
  if (steps > 1) for (let y = 0; y < TILE; y++) for (let i = y * row + 1, end = (y + 1) * row; i < end; i++) b[i] = b[i] + b[i - 1];
  if (kind === 'u8') return b;
  if (steps < 3) return new Float32Array(b.buffer, b.byteOffset, TILE * TILE);
  // the four bytes of each number lie a row apart, the highest first
  const o = new Uint8Array(b.length);
  for (let y = 0; y < TILE; y++)
    for (let x = 0, r = y * row; x < TILE; x++) for (let k = 0; k < 4; k++) o[r + 4 * x + 3 - k] = b[r + k * TILE + x];
  return new Float32Array(o.buffer);
}

const inflate = async (b: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());

export class Cog {
  private readonly lists = new Map<string, Promise<DataView>>();
  private readonly tiles = new Map<string, Promise<Float32Array | Uint8Array | null>>();

  constructor(readonly sheet: Sheet, private readonly kept = 30) {}

  private page(at: number, bytes: number, i: number): Promise<DataView> {
    const from = at + Math.floor(i / PAGE) * PAGE * bytes;
    const key = `${from}`;
    let p = this.lists.get(key);
    if (!p) {
      this.lists.set(key, (p = piece(this.sheet.url, from, PAGE * bytes).then((b) => new DataView(b.buffer))));
      p.catch(() => this.lists.delete(key));
    }
    return p;
  }

  private async load(s: Size, x: number, y: number): Promise<Float32Array | Uint8Array | null> {
    const i = y * Math.ceil(s.w / TILE) + x;
    const [a, l] = await Promise.all([this.page(s.at, 8, i), this.page(s.len, 4, i)]);
    const k = i % PAGE;
    const [from, n] = [Number(a.getBigUint64(k * 8, true)), l.getUint32(k * 4, true)];
    if (!n) return null;
    const b = await piece(this.sheet.url, from, n);
    const { pack, kind, steps } = this.sheet;
    return unstep(pack === 'lzw' ? unlzw(b, TILE * TILE * (kind === 'f32' ? 4 : 1)) : await inflate(b), steps, kind);
  }

  /** A tile of one size, or null where there is none. */
  tile(size: number, x: number, y: number): Promise<Float32Array | Uint8Array | null> {
    const key = `${size}/${x}/${y}`;
    let t = this.tiles.get(key);
    if (t) this.tiles.delete(key);
    else {
      t = this.load(this.sheet.sizes[size], x, y);
      t.catch(() => this.tiles.delete(key));
    }
    this.tiles.set(key, t);
    if (this.tiles.size > this.kept) this.tiles.delete(this.tiles.keys().next().value!);
    return t;
  }

  /** The size whose points lie about `points` to a turn round the globe. */
  best(points: number): number {
    const { sizes } = this.sheet;
    let k = 0;
    while (k + 1 < sizes.length && sizes[k + 1].w >= points * 0.8) k++;
    return k;
  }

  /** Values on a grid: `lon` in turns from the west edge, `lat` in parts from the north edge. NaN where there is no data. */
  async grid(size: number, lon: Float64Array, lat: Float64Array): Promise<Float32Array> {
    const s = this.sheet.sizes[size];
    const [nx, ny] = [lon.length, lat.length];
    const xs = Float64Array.from(lon, (u) => (u - Math.floor(u)) * s.w - 0.5);
    const ys = Float64Array.from(lat, (v) => Math.min(s.h - 1, Math.max(0, v * s.h - 0.5)));
    const need = new Map<number, Float32Array | Uint8Array | null>();
    const col = (x: number): number => (x < 0 ? x + s.w : x >= s.w ? x - s.w : x);
    const [cols, rows] = [new Set<number>(), new Set<number>()];
    for (const x of xs) cols.add(Math.floor(col(Math.floor(x)) / TILE)).add(Math.floor(col(Math.floor(x) + 1) / TILE));
    for (const y of ys) rows.add(Math.floor(Math.floor(y) / TILE)).add(Math.floor(Math.min(s.h - 1, Math.floor(y) + 1) / TILE));
    await Promise.all([...rows].flatMap((r) => [...cols].map(async (c) => need.set(r * 65536 + c, await this.tile(size, c, r)))));
    const { none } = this.sheet;
    const at = (x: number, y: number): number => {
      const t = need.get((y >> 9) * 65536 + (x >> 9));
      const v = t ? t[(y & 511) * TILE + (x & 511)] : none;
      return v <= none ? NaN : v;
    };
    const out = new Float32Array(nx * ny);
    for (let j = 0; j < ny; j++) {
      const y0 = Math.floor(ys[j]);
      const y1 = Math.min(s.h - 1, y0 + 1);
      const f = ys[j] - y0;
      for (let i = 0; i < nx; i++) {
        const x = Math.floor(xs[i]);
        const g = xs[i] - x;
        const [x0, x1] = [col(x), col(x + 1)];
        let sum = 0;
        let w = 0;
        const add = (v: number, k: number): void => {
          if (v === v) [sum, w] = [sum + v * k, w + k];
        };
        add(at(x0, y0), (1 - g) * (1 - f) + 1e-9);
        add(at(x1, y0), g * (1 - f) + 1e-9);
        add(at(x0, y1), (1 - g) * f + 1e-9);
        add(at(x1, y1), g * f + 1e-9);
        out[j * nx + i] = w ? sum / w : NaN;
      }
    }
    return out;
  }
}
