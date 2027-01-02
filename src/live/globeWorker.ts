import { Cog, piece } from './cog';
import { GLOBES, MOON_HEIGHTS, type GlobeName } from './globes';
import TILES from './moon-tiles.bin?url';
import { gunzip } from './pmtiles';
import type { Ask, Reply } from './worker';

/** Fetches the real heights and photos of the Moon and Mars, and lays them on the same kind of map as the Earth's. */

let globe = GLOBES.Mars;
let photo: Cog;
let heights: Cog | null;
function world(name: GlobeName): void {
  globe = GLOBES[name];
  photo = new Cog(globe.photo, 90);
  heights = globe.heights && new Cog(globe.heights, 24);
}

/** Turns from the west edge, and parts from the north pole, of the points of a square on a Mercator map. */
function lines(x: number, y: number, side: number, n: number): [Float64Array, Float64Array] {
  const lon = Float64Array.from({ length: n }, (_, i) => x + (side * (i + 0.5)) / n);
  const lat = Float64Array.from({ length: n }, (_, j) => 0.5 - Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + (side * (j + 0.5)) / n)))) / Math.PI);
  return [lon, lat];
}

// The Moon's heights are squares of 65 x 65 numbers in one long archive. Where each one lies is worked out from a list of their sizes: every
// column of squares has them in the same order, one behind the other.
const SIDE = 65;
interface Plan { level: number; columns: number; rows: number; place: Int32Array; start: Uint32Array; blocks: Uint8Array }
const plans = (async (): Promise<Plan[]> => {
  const b = await gunzip(new Uint8Array(await (await fetch(TILES)).arrayBuffer()));
  let at = 0;
  return [6, 8, 10].map((level) => {
    const [columns, rows] = [2 ** (level + 1) + 1, 2 ** level + 1];
    const order = new Uint16Array(b.slice(at, (at += rows * 2)).buffer);
    const start = new Uint32Array(b.slice(at, (at += columns * 4)).buffer);
    const blocks = b.subarray(at, (at += columns * rows));
    const place = new Int32Array(rows);
    order.forEach((y, i) => (place[y] = i));
    return { level, columns, rows, place, start, blocks };
  });
})();

const kept = new Map<string, Promise<Float32Array>>();
/** Square x, y (from the south) of a plan, in metres. */
function square(p: Plan, x: number, y: number): Promise<Float32Array> {
  const key = `${p.level}/${x}/${y}`;
  let t = kept.get(key);
  if (t) kept.delete(key);
  else {
    t = (async () => {
      const [first, i] = [x * p.rows, p.place[y]];
      let from = p.start[x];
      for (let k = 0; k < i; k++) from += 1 + p.blocks[first + k];
      const b = await piece(MOON_HEIGHTS, from * 512, 512 * (1 + p.blocks[first + i]));
      const size = parseInt(new TextDecoder().decode(b.subarray(124, 135)), 8);
      if (!(size > 0 && size <= b.length - 512)) throw new Error('the Moon: not a square of heights');
      const raw = new Int16Array((await gunzip(b.slice(512, 512 + size))).buffer, 0, SIDE * SIDE);
      return Float32Array.from(raw, (v) => v - 5000);
    })();
    t.catch(() => kept.delete(key));
  }
  kept.set(key, t);
  if (kept.size > 220) kept.delete(kept.keys().next().value!);
  return t;
}

async function moon(z: number, lon: Float64Array, lat: Float64Array): Promise<Float32Array> {
  const p = (await plans).find((q) => q.level === z + 1)!;
  const n = 2 ** p.level; // squares from pole to pole
  const need = new Map<number, Float32Array>();
  const [xs, ys] = [lon.map((u) => (u - Math.floor(u)) * 2 * n), lat.map((v) => Math.min(n - 1e-6, Math.max(0, (1 - v) * n)))];
  const [cols, rows] = [new Set(xs.map(Math.floor)), new Set(ys.map(Math.floor))];
  await Promise.all([...cols].flatMap((x) => [...rows].map(async (y) => need.set(x * 4096 + y, await square(p, x, y)))));
  const out = new Float32Array(lon.length * lat.length);
  for (let j = 0; j < lat.length; j++)
    for (let i = 0; i < lon.length; i++) {
      const [x, y] = [Math.floor(xs[i]), Math.floor(ys[j])];
      const h = need.get(x * 4096 + y)!;
      const [a, b] = [(xs[i] - x) * (SIDE - 1), (1 - (ys[j] - y)) * (SIDE - 1)];
      const [c, d] = [Math.min(SIDE - 2, Math.floor(a)), Math.min(SIDE - 2, Math.floor(b))];
      const [f, g] = [a - c, b - d];
      const k = d * SIDE + c;
      out[j * lon.length + i] = (h[k] * (1 - f) + h[k + 1] * f) * (1 - g) + (h[k + SIDE] * (1 - f) + h[k + SIDE + 1] * f) * g;
    }
  return calm(out, lon.length);
}

/** The Moon's heights come in steps of 5 m. Where the land is gentler than that, the steps are smoothed away. */
function calm(h: Float32Array, n: number): Float32Array {
  const pass = (from: Float32Array, step: number): Float32Array => {
    const to = new Float32Array(from.length);
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const at = (d: number): number => (step === 1 ? j * n + Math.min(n - 1, Math.max(0, i + d)) : Math.min(n - 1, Math.max(0, j + d)) * n + i);
        to[j * n + i] = (from[at(-2)] + 4 * from[at(-1)] + 6 * from[at(0)] + 4 * from[at(1)] + from[at(2)]) / 16;
      }
    return to;
  };
  const soft = pass(pass(h, 1), n);
  return h.map((v, i) => {
    const d = Math.min(1, Math.max(0, (Math.abs(v - soft[i]) - 4) / 8));
    return soft[i] + (v - soft[i]) * d;
  });
}

async function relief(a: Extract<Ask, { kind: 'relief' }>): Promise<Reply> {
  const s = 1 / 2 ** a.z;
  const [lon, lat] = lines(a.x * s, a.y * s, s, a.n);
  if (!heights) return { kind: 'relief', heights: await moon(a.z, lon, lat) };
  const h = await heights.grid(heights.best(a.n / s), lon, lat);
  // the few holes get the height next to them
  let last = h.find((v) => v === v) ?? 0;
  for (let i = 0; i < h.length; i++) if (h[i] === h[i]) last = h[i]; else h[i] = last;
  return { kind: 'relief', heights: h };
}

/** Brightness of the wider land round a grid of places: what the photo must be compared with, as each strip of it was printed lighter or darker. */
const WIDE = 48;
/** how different (of its own brightness) something may be to count as the same strip */
const alike = (a: number, b: number, same: number): number => 0.002 + 1 / (1 + ((a - b) / (same * Math.max(12, b))) ** 4);
async function wide(x: number, y: number, side: number, metres: number): Promise<(i: number, j: number, v: number) => number> {
  // points about 1.2 km apart, each averaged with those round it that are as bright: so the edge between two strips stays an edge
  const n = Math.max(8, Math.min(WIDE * 6, Math.round((metres * 1.3) / 1200)));
  const [x0, y0, s] = [x - side * 0.15, y - side * 0.15, side * 1.3];
  const [lon, lat] = lines(x0 - globe.west, y0, s, n);
  const g = await photo.grid(photo.best(n / s), lon, lat);
  const soft = new Float32Array(n * n);
  const reach = globe.name === 'Moon' ? 6 : 3;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      let [sum, w] = [0, 0];
      for (let b = Math.max(0, j - reach); b <= Math.min(n - 1, j + reach); b++)
        for (let a = Math.max(0, i - reach); a <= Math.min(n - 1, i + reach); a++) {
          const v = g[b * n + a];
          if (v !== v) continue;
          const own = g[j * n + i];
          const k = (own === own ? alike(v, own, globe.name === 'Moon' ? 0.3 : 0.06) : 1) / (1 + (a - i) ** 2 + (b - j) ** 2);
          [sum, w] = [sum + v * k, w + k];
        }
      soft[j * n + i] = w ? sum / w : NaN;
    }
  return (u, v, c) => {
    const [a, b] = [Math.min(n - 1.001, Math.max(0, ((u * side + 0.15 * side) / s) * n - 0.5)), Math.min(n - 1.001, Math.max(0, ((v * side + 0.15 * side) / s) * n - 0.5))];
    const [i, j] = [Math.floor(a), Math.floor(b)];
    const [f, g_] = [a - i, b - j];
    const k = j * n + i;
    // of the four points round it, those of its own strip count
    let [sum, w] = [0, 0];
    for (const [at, near] of [[k, (1 - f) * (1 - g_)], [k + 1, f * (1 - g_)], [k + n, (1 - f) * g_], [k + n + 1, f * g_]]) {
      const m = soft[at];
      if (m !== m) continue;
      const t = (near + 0.01) * alike(c, m, 0.15);
      [sum, w] = [sum + m * t, w + t];
    }
    return w ? sum / w : NaN;
  };
}

/** One byte to a point: how bright it is compared with the land around it; 128 where it is just as bright, or where there is no photo. */
async function ground(a: Extract<Ask, { kind: 'ground' }>): Promise<Reply> {
  const { x, y, side, metres } = a.window;
  const { px } = a;
  const [lon, lat] = lines(x - globe.west, y, side, px);
  const [g, mean] = await Promise.all([photo.grid(photo.best(px / side), lon, lat), wide(x, y, side, metres)]);
  const pixels = new Uint8Array(px * px).fill(128);
  // photos end in a few dark points
  const edge = (i: number, j: number): boolean => [[-4, 0], [4, 0], [0, -4], [0, 4], [-2, 0], [2, 0], [0, -2], [0, 2]].some(([a, b]) => {
    const q = g[Math.min(px - 1, Math.max(0, j + b)) * px + Math.min(px - 1, Math.max(0, i + a))];
    return q !== q;
  });
  for (let j = 0; j < px; j++)
    for (let i = 0; i < px; i++) {
      const v = g[j * px + i];
      if (v !== v || (globe.name === 'Mars' && edge(i, j))) continue;
      const m = mean((i + 0.5) / px, (j + 0.5) / px, v);
      if (m !== m) continue;
      // the darkest spots are shadows from when the photo was taken: the sun of this map makes its own
      pixels[j * px + i] = Math.min(255, Math.max(globe.name === 'Moon' ? 86 : 60, Math.round(128 * (v / Math.max(12, m)))));
    }
  return { kind: 'ground', pixels, px, mask: null, maskPx: 0 };
}

const post = self.postMessage.bind(self) as (m: unknown, move?: Transferable[]) => void;
self.onmessage = async ({ data }: MessageEvent<Ask | { kind: 'world'; name: GlobeName }>): Promise<void> => {
  if (data.kind === 'world') return world(data.name);
  const t = performance.now();
  try {
    if (data.kind === 'town') throw new Error('nobody lives here');
    const reply = await (data.kind === 'ground' ? ground(data) : relief(data));
    post({ id: data.id, reply, ms: performance.now() - t }, [reply.kind === 'ground' ? reply.pixels.buffer : (reply as { heights: Float32Array }).heights.buffer as ArrayBuffer]);
  } catch (e) {
    post({ id: data.id, error: String(e) });
  }
};
