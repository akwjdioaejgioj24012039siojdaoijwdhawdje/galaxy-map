import { calmSea, despike } from './spikes';
import { Archive } from './pmtiles';
import { stored } from './store';
import { lookOf, type Look } from './lands';
import { GROUND_FACTS, COVERS, homes, lamps, mask, seaMask, paint, sheetOf, type Sheet, type Window } from './paint';
import { loadCity } from './city';
import CITY from './city.wasm?url';
import { townOf, type Kit } from './houses';
import { packed, type Pack } from './pack';
import { rowsOf } from './rows';
import { both, STONE_FACTS, stonesOf, type Stones } from './stones';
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

export interface TownReply extends Pack {
  kind: 'town';
  size: number;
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
  // asked once a day
  const url = `${MAPS}/?list-type=2&prefix=tiles/&delimiter=/`;
  const b = await stored(`${url}&day=${Math.floor(Date.now() / 864e5)}`, async () => {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`map: HTTP ${r.status}`);
    return new Uint8Array(await r.arrayBuffer());
  });
  const list = new TextDecoder().decode(b);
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
/** the houses as they come, for `town` and for the ground under them */
const raw = keep(12, async (key) => {
  const [z, x, y] = key.split('/');
  return (await (await archive('buildings')).tile(+z, +x, +y)) ?? new Uint8Array(0);
});
const builder = loadCity(CITY);
const layers = keep(26, async (key) => {
  const [theme, z, x, y] = key.split('/');
  if (theme === 'buildings') return layersOf(await raw(`${z}/${x}/${y}`));
  const b = await (await archive(theme)).tile(+z, +x, +y);
  return b ? readTile(b, GROUND_FACTS) : ({} as Record<string, Feature[]>);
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
  const l = board('lamps', a.px);
  lamps(l, a.px, a.window, list);
  const shine = l.getImageData(0, 0, a.px, a.px).data;
  // colours times how much of them there is: so they blend without dark seams
  for (let i = 0; i < pixels.length; i += 4) {
    const k = pixels[i + 3];
    const lamp = Math.max((shine[i] / 255) * (0.16 + 0.84 * (shine[i + 1] / 255)), shine[i + 2] / 255);
    pixels[i + 3] = Math.round(COVERS * k + (k > 215 ? (1 - COVERS) * 255 * lamp : 0));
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

const heightsOf = (z: number, x: number, y: number): Promise<Uint8Array<ArrayBuffer>> => {
  const url = `${HEIGHTS}/${z}/${x}/${y}.png`;
  return stored(url, async () => {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`heights: HTTP ${r.status}`);
    return new Uint8Array(await r.arrayBuffer());
  });
};

/** Land you are about to reach: only put on the device, so that it is there when it is asked for. */
let queue: string[] = [];
const had = new Set<string>();
let hands = 0;
async function ahead(): Promise<void> {
  if (hands >= 4) return;
  hands++;
  for (let key = queue.shift(); key; key = queue.shift()) {
    if (had.has(key)) continue;
    had.add(key);
    const [theme, z, x, y] = key.split('/');
    await (theme === 'heights' ? heightsOf(+z, +x, +y) : archive(theme).then((a) => a.tile(+z, +x, +y))).catch(() => had.delete(key));
  }
  hands--;
}

async function relief(a: Extract<Ask, { kind: 'relief' }>): Promise<Reply> {
  const { z, x, y, n } = a;
  const file = heightsOf(z, x, y);
  const [picture, sheet] = await Promise.all([file.then((b) => createImageBitmap(new Blob([b]), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })), z > 9 ? sheets(`base/${z}/${x}/${y}`) : null]);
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

const layersOf = (b: Uint8Array): Record<string, Feature[]> => readTile(b, { building: STONE_FACTS, building_part: STONE_FACTS });
async function town(a: Extract<Ask, { kind: 'town' }>): Promise<Reply> {
  const key = `${a.z}/${a.x}/${a.y}`;
  const size = metresOf(a.z, a.y);
  const look = lookOf(a.land);
  const near = a.z === 14;
  const [tile, build, more] = await Promise.all([raw(key), builder, near ? [] : rows(a, size, look).catch(() => [])]);
  // small pieces near you, so that only what is in view is drawn
  const split = near ? 4 : 2;
  // from afar all of them are boxes
  const read = near || !build ? await layers(`buildings/${key}`) : {};
  const [houses, parts] = [read.building ?? [], read.building_part ?? []];
  const { skip, pack }: Stones = near ? stonesOf(houses, parts, a, size, look, a.land, split) : { skip: new Set(), pack: null };
  const rest = build?.(tile, size, look, !near, split, more, skip) ?? packed(townOf(houses, parts, size, look, !near, skip), size, look, split, more);
  const made = pack ? both(rest, pack) : rest;
  return { kind: 'town', size, ...made, trees: near ? await trees(a, size, look.paved) : new Float32Array(0) };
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
self.onmessage = async ({ data }: MessageEvent<Ask | { kind: 'ahead'; keys: string[] }>): Promise<void> => {
  if (data.kind === 'ahead') {
    queue = data.keys;
    for (let i = 0; i < 4; i++) void ahead();
    return;
  }
  const t = performance.now();
  try {
    const reply = await (data.kind === 'ground' ? ground(data) : data.kind === 'relief' ? relief(data) : town(data));
    post({ id: data.id, reply, ms: performance.now() - t }, buffers(reply));
  } catch (e) {
    post({ id: data.id, error: String(e) });
  }
};
