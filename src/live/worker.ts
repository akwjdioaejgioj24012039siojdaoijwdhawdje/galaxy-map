import { calmSea, despike } from './spikes';
import type { Ring } from '../data/places';
import { Bricks, raise } from '../render/cityMesh';
import { Archive } from './pmtiles';
import { lookOf, type Look } from './lands';
import { GROUND_FACTS, homes, mask, seaMask, paint, sheetOf, type Sheet, type Window } from './paint';
import { HOUSE_FACTS, townOf, type Kit } from './houses';
import { rowsOf } from './rows';
import { readTile, type Feature } from './mvt';

/** Fetches the map, draws the ground and builds the houses, beside the page so that flying stays smooth. */

const MAPS = 'https://overturemaps-extras-us-west-2.s3.amazonaws.com';
const HEIGHTS = 'https://elevation-tiles-prod.s3.amazonaws.com/terrarium';
/** metres round the equator */
const ROUND = 2 * Math.PI * 6371000;

export type Ask =
  | { id: number; kind: 'ground'; level: number; window: Window; px: number; zooms: GroundZooms; land: string }
  | { id: number; kind: 'town'; z: number; x: number; y: number; land: string }
  | { id: number; kind: 'relief'; z: number; x: number; y: number; n: number };
export interface GroundZooms { streets: number; land: number; houses: number }

/** Houses of a quarter of a tile. Metres from the middle of the tile; heights from the ground under each. */
export interface Chunk {
  /** for each shape of the kit its number, and 4 numbers each for place, size, wall and roof */
  kits: { shape: number; n: number; place: Float32Array; size: Float32Array; wall: Uint8Array; roof: Uint8Array }[];
  /** shapes of their own: corners, and for each house its first corner, x, z, half its width */
  own: { pos: Float32Array; wall: Float32Array; face: Int8Array; paint: Uint8Array; idx: Uint32Array; spans: Float32Array } | null;
}
export interface TownReply {
  kind: 'town';
  size: number;
  chunks: Chunk[];
  /** to land on and bump into: x, z, half width, half depth, turn, foot, top, where its outline starts in `rings` or -1 */
  boxes: Float32Array;
  /** outlines: how many rings, then for each how many numbers and its corners */
  rings: Float32Array;
  /** x, z by turns */
  trees: Float32Array;
}
export type Reply =
  | TownReply
  | { kind: 'ground'; pixels: Uint8Array; px: number; mask: Uint8Array | null; maskPx: number }
  | { kind: 'relief'; heights: Float32Array };

let release: Promise<string> | null = null;
/** The newest map; older ones are taken down after a while. */
async function newest(): Promise<string> {
  const list = await (await fetch(`${MAPS}/?list-type=2&prefix=tiles/&delimiter=/`)).text();
  const all = [...list.matchAll(/<Prefix>tiles\/(\d{4}-\d\d-\d\d\.\d+)\/<\/Prefix>/g)].map((m) => m[1]).sort();
  if (!all.length) throw new Error('map: no release');
  return all[all.length - 1];
}
const archives = new Map<string, Archive>();
async function archive(theme: string): Promise<Archive> {
  release ??= newest().catch((e) => ((release = null), Promise.reject(e)));
  const url = `${MAPS}/tiles/${await release}/${theme}.pmtiles`;
  let a = archives.get(theme);
  if (!a) archives.set(theme, (a = new Archive(url)));
  return a;
}

/** Things that were made a moment ago, the oldest thrown out first. */
function keep<T>(most: number, make: (key: string) => Promise<T>): (key: string) => Promise<T> {
  const all = new Map<string, Promise<T>>();
  return (key) => {
    let v = all.get(key);
    if (v) all.delete(key);
    else {
      v = make(key);
      v.catch(() => all.delete(key));
    }
    all.set(key, v);
    if (all.size > most) all.delete(all.keys().next().value!);
    return v;
  };
}
const layers = keep(26, async (key) => {
  const [theme, z, x, y] = key.split('/');
  const b = await (await archive(theme)).tile(+z, +x, +y);
  return b ? readTile(b, theme === 'buildings' ? { building: HOUSE_FACTS, building_part: HOUSE_FACTS } : GROUND_FACTS) : ({} as Record<string, Feature[]>);
});
const metresOf = (z: number, y: number): number => ROUND / 2 ** z / Math.cosh(Math.PI * (1 - (2 * (y + 0.5)) / 2 ** z));
const sheets = keep(30, async (key) => {
  const [theme, zs, xs, ys] = key.split('/');
  const [z, x, y] = [+zs, +xs, +ys];
  return sheetOf([await layers(key)], z, x, y, metresOf(z, y)) as Sheet & { theme: typeof theme };
});

const boards = new Map<string, OffscreenCanvasRenderingContext2D>();
/** `read`: its points are read back, so it is kept in ordinary memory. */
const board = (name: string, px: number): OffscreenCanvasRenderingContext2D => {
  let g = boards.get(name);
  if (!g || g.canvas.width !== px) boards.set(name, (g = new OffscreenCanvas(px, px).getContext('2d', { willReadFrequently: true })!));
  return g;
};

async function sheetsFor(w: Window, zooms: GroundZooms): Promise<Sheet[]> {
  const keys: string[] = [];
  for (const [theme, z] of [['base', zooms.land], ['transportation', zooms.streets], ['buildings', zooms.houses]] as const) {
    if (!z) continue;
    const n = 2 ** z;
    for (let y = Math.max(0, Math.floor(w.y * n)); y <= Math.min(n - 1, Math.floor((w.y + w.side) * n)); y++)
      for (let x = Math.floor(w.x * n); x <= Math.floor((w.x + w.side) * n); x++) keys.push(`${theme}/${z}/${((x % n) + n) % n}/${y}`);
  }
  return Promise.all(keys.map(sheets));
}

async function ground(a: Extract<Ask, { kind: 'ground' }>): Promise<Reply> {
  const list = await sheetsFor(a.window, a.zooms);
  const g = board('ground', a.px);
  paint(g, a.px, a.window, list, lookOf(a.land));
  const pixels = new Uint8Array(g.getImageData(0, 0, a.px, a.px).data.buffer);
  // colours times how much of them there is: so they blend without dark seams
  for (let i = 0; i < pixels.length; i += 4) {
    const k = pixels[i + 3];
    if (k === 255) continue;
    pixels[i] = (pixels[i] * k) / 255;
    pixels[i + 1] = (pixels[i + 1] * k) / 255;
    pixels[i + 2] = (pixels[i + 2] * k) / 255;
  }
  let small: Uint8Array | null = null;
  const maskPx = 512;
  if (a.zooms.houses === 14) {
    const m = board('mask', maskPx);
    mask(m, maskPx, a.window, list);
    small = new Uint8Array(m.getImageData(0, 0, maskPx, maskPx).data.buffer);
  }
  return { kind: 'ground', pixels, px: a.px, mask: small, maskPx };
}

async function relief(a: Extract<Ask, { kind: 'relief' }>): Promise<Reply> {
  const { z, x, y, n } = a;
  const r = await fetch(`${HEIGHTS}/${z}/${x}/${y}.png`);
  if (!r.ok) throw new Error(`heights: HTTP ${r.status}`);
  const [picture, sheet] = await Promise.all([r.blob().then((b) => createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })), z > 9 ? sheets(`base/${z}/${x}/${y}`) : null]);
  const g = board('heights', 256);
  g.clearRect(0, 0, 256, 256);
  g.drawImage(picture, 0, 0);
  picture.close();
  const d = g.getImageData(0, 0, 256, 256).data;
  const raw = new Float32Array(256 * 256);
  for (let i = 0; i < raw.length; i++) raw[i] = d[4 * i] * 256 + d[4 * i + 1] + d[4 * i + 2] / 256 - 32768;
  despike(raw, 256, metresOf(z, y) / 256);
  let water: Uint8ClampedArray | null = null;
  if (sheet) {
    const m = board('water', n);
    const t = 1 / 2 ** z;
    const square = { x: x * t, y: y * t, side: t, metres: metresOf(z, y) };
    if (sheet.fills.has('sea')) {
      const s = board('sea', 256);
      seaMask(s, 256, square, [sheet]);
      const q = s.getImageData(0, 0, 256, 256).data;
      calmSea(raw, Uint8Array.from({ length: 256 * 256 }, (_, i) => (q[4 * i] > 127 ? 1 : 0)), 256, metresOf(z, y) / 256);
    }
    mask(m, n, square, [sheet]);
    water = m.getImageData(0, 0, n, n).data;
  }
  const heights = new Float32Array(n * n);
  const at = (i: number, j: number): number => raw[Math.min(255, Math.max(0, j)) * 256 + Math.min(255, Math.max(0, i))];
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const [u, v] = [((i + 0.5) * 256) / n - 0.5, ((j + 0.5) * 256) / n - 0.5];
      const [iu, iv] = [Math.floor(u), Math.floor(v)];
      const [fu, fv] = [u - iu, v - iv];
      let h = (at(iu, iv) * (1 - fu) + at(iu + 1, iv) * fu) * (1 - fv) + (at(iu, iv + 1) * (1 - fu) + at(iu + 1, iv + 1) * fu) * fv;
      if (water) {
        // where the sea is, only the map knows: heights from space are a few metres out, and some land lies below the sea behind dykes
        if (water[4 * (j * n + i) + 2] > 127) h = h < 5 ? Math.min(h, -3) : h;
        else h = Math.max(h, 1.4);
      }
      heights[j * n + i] = h;
    }
  return { kind: 'relief', heights };
}

async function town(a: Extract<Ask, { kind: 'town' }>): Promise<Reply> {
  const l = await layers(`buildings/${a.z}/${a.x}/${a.y}`);
  const size = metresOf(a.z, a.y);
  const look = lookOf(a.land);
  const { kits, own } = townOf(l.building ?? [], l.building_part ?? [], size, look, a.z < 14);
  if (a.z === 13) kits.push(...(await rows(a, size, look).catch(() => [])));
  // small pieces near you, so that only what is in view is drawn
  const split = a.z === 14 ? 4 : 2;
  const part = (v: number): number => Math.min(split - 1, Math.max(0, Math.floor((v / size + 0.5) * split)));
  const quarter = (x: number, z: number): number => part(x) + split * part(z);
  const chunks: Chunk[] = [];
  const boxes = new Float32Array((kits.length + own.length) * 8);
  const outlines: number[] = [];
  let nth = 0;
  for (let q = 0; q < split * split; q++) {
    const chunk: Chunk = { kits: [], own: null };
    for (let shape = 0; shape < 7; shape++) {
      const list = kits.filter((k) => k.shape === shape && quarter(k.x, k.z) === q);
      if (!list.length) continue;
      const n = list.length;
      const c = { shape, n, place: new Float32Array(n * 4), size: new Float32Array(n * 4), wall: new Uint8Array(n * 4), roof: new Uint8Array(n * 4) };
      list.forEach((k, i) => {
        c.place.set([k.x, 0, k.z, k.turn], i * 4);
        c.size.set([k.w, k.h, k.d, k.top], i * 4);
        c.wall.set([k.wall[0] * 0.88, k.wall[1] * 0.88, k.wall[2] * 0.88, k.seed * 255], i * 4);
        c.roof.set([k.roof[0], k.roof[1], k.roof[2], k.kind], i * 4);
        boxes.set([k.x, k.z, k.w / 2, k.d / 2, k.turn, 0, k.h + (shape < 3 ? k.top * 0.5 : 0), -1], nth++ * 8);
      });
      chunk.kits.push(c);
    }
    const b = new Bricks();
    const spans: number[] = [];
    for (const { solid, roof } of own) {
      const r: Ring = solid.rings[0];
      let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
      for (let i = 0; i < r.length; i += 2) [x0, x1, z0, z1] = [Math.min(x0, r[i]), Math.max(x1, r[i]), Math.min(z0, r[i + 1]), Math.max(z1, r[i + 1])];
      const [x, z] = [(x0 + x1) / 2, (z0 + z1) / 2];
      if (quarter(x, z) !== q) continue;
      spans.push(b.corners, x, z, Math.min(x1 - x0, z1 - z0) / 2);
      raise(b, solid, 0, solid.low ? 0 : -3, [roof, roof], () => roof, look.style);
      boxes.set([x, z, (x1 - x0) / 2, (z1 - z0) / 2, 0, solid.low, solid.top, outlines.length], nth++ * 8);
      outlines.push(solid.rings.length);
      for (const ring of solid.rings) outlines.push(ring.length, ...ring);
    }
    if (b.size) chunk.own = { ...b.arrays(), spans: Float32Array.from(spans) };
    chunks.push(chunk);
  }
  return { kind: 'town', size, chunks, boxes, rings: Float32Array.from(outlines), trees: a.z === 14 ? await trees(a, size, look.paved) : new Float32Array(0) };
}

/** The small houses that the map leaves out from afar. */
async function rows(a: { x: number; y: number }, size: number, look: Look): Promise<Kit[]> {
  const [x, y] = [a.x, a.y];
  const streets = await layers(`transportation/13/${x}/${y}`);
  const t = 1 / 8192;
  const px = 1024;
  const g = board('homes', px);
  const list = await Promise.all(['base', 'transportation', 'buildings'].map((k) => sheets(`${k}/13/${x}/${y}`)));
  homes(g, px, { x: x * t, y: y * t, side: t, metres: size }, list);
  const d = g.getImageData(0, 0, px, px).data;
  return rowsOf(streets.segment ?? [], size, look, (u, v) => d[4 * (Math.floor((v / size + 0.5) * px) * px + Math.floor((u / size + 0.5) * px))] > 127);
}

const SPACING = 9; // m between trees in a wood
const MOST_TREES = 13000;
/** Trees in the woods of the map, a few in parks and yards, and none on streets or roofs. They stay where they are on every visit. */
async function trees(a: { z: number; x: number; y: number }, size: number, paved: number): Promise<Float32Array> {
  const t = 1 / 2 ** a.z;
  const w: Window = { x: a.x * t, y: a.y * t, side: t, metres: size };
  const px = 512;
  const g = board('trees', px);
  mask(g, px, w, [await sheets(`base/13/${a.x >> 1}/${a.y >> 1}`), await sheets(`transportation/14/${a.x}/${a.y}`), await sheets(`buildings/14/${a.x}/${a.y}`)]);
  const d = g.getImageData(0, 0, px, px).data;
  const n = Math.floor(size / SPACING);
  const out: number[] = [];
  const own = (i: number, j: number, k: number): number => {
    let h = Math.imul(i + a.x * n, 0x27d4eb2d) ^ Math.imul(j + a.y * n, 0x165667b1) ^ Math.imul(k, 0x9e3779b1);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
  };
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const [x, y] = [(i + own(i, j, 1)) / n, (j + own(i, j, 2)) / n];
      const k = 4 * (Math.floor(y * px) * px + Math.floor(x * px));
      if (d[k] > 90) continue;
      const wood = d[k + 1] / 255;
      if (own(i, j, 3) < (wood > 0.2 ? 0.25 + 0.6 * wood : d[k + 2] / 255 * 0.55 * (1 - paved))) out.push((x - 0.5) * size, (y - 0.5) * size);
    }
  const keepEach = Math.min(1, MOST_TREES / (out.length / 2 || 1));
  return Float32Array.from(keepEach < 1 ? out.filter((_, i) => own(i >> 1, 7, 9) < keepEach) : out);
}

const buffers = (r: Reply): Transferable[] => {
  if (r.kind === 'ground') return [r.pixels.buffer, ...(r.mask ? [r.mask.buffer] : [])];
  if (r.kind === 'relief') return [r.heights.buffer];
  return [r.boxes.buffer, r.rings.buffer, r.trees.buffer, ...r.chunks.flatMap((c) => [...c.kits.flatMap((k) => [k.place.buffer, k.size.buffer, k.wall.buffer, k.roof.buffer]), ...(c.own ? Object.values(c.own).map((v) => v.buffer) : [])])];
};
const post = self.postMessage.bind(self) as (m: unknown, move?: Transferable[]) => void;
self.onmessage = async ({ data }: MessageEvent<Ask>): Promise<void> => {
  const t = performance.now();
  try {
    const reply = await (data.kind === 'ground' ? ground(data) : data.kind === 'relief' ? relief(data) : town(data));
    post({ id: data.id, reply, ms: performance.now() - t }, buffers(reply));
  } catch (e) {
    post({ id: data.id, error: String(e) });
  }
};
