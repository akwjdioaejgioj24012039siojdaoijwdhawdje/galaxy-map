import type { Solid } from '../data/places';
import { frontOf } from '../render/fronts';
import { areasOf, type Feature } from './mvt';
import type { Look } from './lands';

/** Turns outlines from the map into houses: either one of the kit (houseShapes.ts), when the outline is nearly a rectangle, or a shape of its own.
 *  All of it in metres from the middle of the tile, x to the east and z to the south; heights from the ground under the house. */

export const HOUSE_FACTS = ['height', 'num_floors', 'class', 'subtype', 'roof_shape', 'roof_height', 'facade_color', 'roof_color', 'min_height', 'min_floor', 'has_parts', 'is_underground'] as const;

/** the same instance numbers as in cityShaders.ts: x, z, turn; width, height, depth, roof; wall and seed; roof and kind */
export interface Kit {
  shape: number;
  x: number; z: number; turn: number;
  w: number; h: number; d: number; top: number;
  wall: readonly number[]; seed: number;
  roof: readonly number[]; kind: number;
}
export interface Town {
  kits: Kit[];
  own: { solid: Solid; roof: readonly number[] }[];
}

export const own = (x: number, z: number, k = 0): number => Math.abs(Math.sin(Math.round(x * 2) * 12.9898 + Math.round(z * 2) * 78.233 + k * 37.719) * 43758.5453) % 1;

/** The smallest box around an outline: middle, half sizes along u and v, direction of u. */
export function boxAround(r: ArrayLike<number>): { x: number; z: number; w: number; d: number; turn: number } {
  let best = { x: 0, z: 0, w: 0, d: 0, turn: 0 };
  let least = Infinity;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const [ex, ez] = [r[i] - r[j], r[i + 1] - r[j + 1]];
    const long = Math.sqrt(ex * ex + ez * ez); // not hypot, which rounds differently from Rust
    if (long < 0.4) continue;
    const [c, s] = [ex / long, ez / long];
    let [u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let k = 0; k < r.length; k += 2) {
      const u = c * r[k] + s * r[k + 1];
      const v = -s * r[k] + c * r[k + 1];
      if (u < u0) u0 = u;
      if (u > u1) u1 = u;
      if (v < v0) v0 = v;
      if (v > v1) v1 = v;
    }
    const a = (u1 - u0) * (v1 - v0);
    if (a >= least * 0.999) continue;
    least = a;
    const [u, v] = [(u0 + u1) / 2, (v0 + v1) / 2];
    // u points along (cos turn, -sin turn), as the shader turns houses
    best = { x: c * u - s * v, z: s * u + c * v, w: u1 - u0, d: v1 - v0, turn: Math.atan2(-s, c) };
  }
  return best;
}

const WORDS: Record<string, readonly number[]> = { white: [226, 224, 218], grey: [150, 150, 148], gray: [150, 150, 148], lightgrey: [188, 188, 184], darkgrey: [92, 92, 94], black: [52, 52, 56], red: [158, 74, 58], brown: [126, 90, 68], beige: [214, 198, 168], yellow: [214, 188, 122], orange: [196, 128, 80], green: [104, 130, 100], blue: [104, 130, 160], silver: [176, 180, 184], tan: [196, 170, 136], cream: [228, 216, 188], maroon: [112, 54, 50], pink: [214, 168, 158] };
export function colourOf(v: unknown): readonly number[] | null {
  if (typeof v !== 'string') return null;
  const hex = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(v)?.[1];
  if (!hex) return WORDS[v.toLowerCase().replace(/[ _-]/g, '')] ?? null;
  const long = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex;
  const c = [0, 2, 4].map((i) => parseInt(long.slice(i, i + 2), 16));
  // as written, poster paint; as seen, paint on a wall
  const mid = (c[0] + c[1] + c[2]) / 3;
  const loud = Math.max(...c) - Math.min(...c);
  // brick and tiles may glow; hardly any house is violet or bright green
  const warm = c[0] >= c[1] - 4 && c[1] >= c[2] - 30;
  const calm = Math.min(0.52, (warm ? 74 : (c[0] > c[1] && c[2] > c[1] ? 14 : Math.min(34, 0.2 * mid))) / Math.max(1, loud));
  return c.map((k) => Math.min(226, Math.max(44, mid + (k - mid) * calm)));
}

const BIG = /^(industrial|warehouse|hangar|factory|manufacture|supermarket|retail|stadium|sports_hall|sports_centre|train_station|transportation|barn|farm_auxiliary|cowshed|storage_tank|parking)$/;
const SMALL = /^(garage|garages|shed|carport|hut|roof|kiosk|guardhouse|bungalow|static_caravan|cabin|stable|toilets|boathouse)$/;
const FLATS = /^(apartments|dormitory|hotel|office|hospital|public|government|university|college|commercial)$/;

/** Height of the eaves or flat roof, m, and whether the map knew it. */
export function heightOf(f: Record<string, unknown>, area: number, crowd: number, look: Look, n: number): number {
  const h = Number(f.height);
  if (h > 1.5) return Math.min(h, 840);
  const floors = Number(f.num_floors);
  if (floors >= 1) return Math.min(floors, 180) * 3.2 + (floors > 6 ? 3 : 0.6);
  const what = String(f.class ?? '');
  if (what === 'greenhouse') return 3.6;
  if (SMALL.test(what)) return 2.9 + 0.5 * n;
  if (BIG.test(what)) return 5 + 5 * n + Math.min(4, area / 2500);
  if (/^(church|cathedral|mosque|temple)$/.test(what)) return 9 + Math.min(12, area / 90);
  if (what === 'school' || what === 'kindergarten') return 3.5 * (area > 500 ? 3 : 1.4);
  const [lo, hi] = look.floors;
  if (FLATS.test(what)) return 3.2 * Math.round(Math.max(2, hi) + 1 + n * 3 + 4 * look.style.tall * n);
  if (area < 26) return 2.7;
  // the closer houses stand, the higher they are
  let storeys = lo + (hi - lo) * (0.35 * n + 0.75 * crowd * crowd);
  if (area > 260 && crowd > 0.3) storeys += 1 + n * crowd * 2.5;
  if (area > 900) storeys = crowd > 0.35 ? storeys + 1 : 2;
  return 3.1 * Math.max(1, Math.round(storeys)) + 0.4;
}

/** Everything that stands in a tile, but for `skip` (stones.ts builds those: numbers of houses, then on from there those of parts). `size`: metres along its side; `plain`: seen from afar, all of it is made of boxes. */
export function townOf(list: readonly Feature[], parts: readonly Feature[], size: number, look: Look, plain = false, skip?: ReadonlySet<number>): Town {
  const town: Town = { kits: [], own: [] };
  const k = size / 4096;
  const metres = (r: Int32Array): Float32Array => Float32Array.from(r, (v) => v * k - size / 2);
  // how much of each square of about 120 m is built on
  const N = Math.max(4, Math.round(size / 120));
  const crowd = new Float32Array(N * N);
  const all: { f: Feature; rings: Float32Array[]; area: number; b: ReturnType<typeof boxAround>; at: number }[] = [];
  const read = (f: Feature, part: boolean, i: number): void => {
    if (skip?.has(i) || f.facts.is_underground || (!part && !plain && f.facts.has_parts && parts.length)) return;
    for (const rings of areasOf(f)) {
      // twice on the edge of two tiles: it belongs to the one with its middle
      let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
      for (let i = 0; i < rings[0].length; i += 2) {
        [x0, x1] = [Math.min(x0, rings[0][i]), Math.max(x1, rings[0][i])];
        [y0, y1] = [Math.min(y0, rings[0][i + 1]), Math.max(y1, rings[0][i + 1])];
      }
      const [mx, my] = [(x0 + x1) / 2, (y0 + y1) / 2];
      if (mx < 0 || my < 0 || mx >= 4096 || my >= 4096) continue;
      const m = rings.map(metres);
      let area = 0;
      m.forEach((r, i) => {
        let a = 0;
        for (let q = 0, j = r.length - 2; q < r.length; j = q, q += 2) a += r[j] * r[q + 1] - r[q] * r[j + 1];
        area += (i ? -1 : 1) * Math.abs(a) / 2;
      });
      if (area < 5) continue;
      const at = Math.floor((my / 4096) * N) * N + Math.floor((mx / 4096) * N);
      if (!part) crowd[at] += area;
      all.push({ f, rings: m, area, b: boxAround(m[0]), at });
    }
  };
  list.forEach((f, i) => read(f, false, i));
  const whole = all.length;
  if (!plain) parts.forEach((f, i) => read(f, true, list.length + i));
  const cell = (size / N) ** 2;
  all.forEach(({ f, rings, area, b, at }, i) => {
    const part = i >= whole;
    const { facts } = f;
    const n = own(b.x, b.z);
    const style = look.style;
    const full = heightOf(facts, area, Math.min(1, (crowd[at] / cell) * 1.9), look, own(b.x, b.z, 3));
    const low = Number(facts.min_height) || (Number(facts.min_floor) || 0) * 3.2;
    if (low >= full - 0.3) return;
    const box = b.w * b.d;
    const shape = String(facts.roof_shape ?? '');
    const small = area < 420 && full < 13;
    const what = String(facts.class ?? '');
    const flat = shape === 'flat' || what === 'greenhouse' || SMALL.test(what) && area < 40;
    const pitched = !flat && (/gabled|hipped|half|gambrel|mansard|saltbox/.test(shape) || (!shape && small && own(b.x, b.z, 1) < style.pitched));
    const tint = own(b.x, b.z, 5);
    // larger houses, and those with wings, under slopes on all sides
    const hipped = !flat && !plain && !part && !low && rings.length === 1 && full < 27 && area > 60 && area < 4200 && !BIG.test(what) && !(pitched && area / box > (small ? 0.72 : 0.88)) && (pitched || (!shape && own(b.x, b.z, 1) < style.pitched * 0.92));
    const roofPaint = colourOf(facts.roof_color) ?? (pitched || hipped ? look.tiles[Math.floor(tint * look.tiles.length)] : TOPS[Math.floor(tint * TOPS.length)]);
    const paint = colourOf(facts.facade_color) ?? style.houses[Math.floor(own(b.x, b.z, 2) * style.houses.length)];
    const fill = area / Math.max(1, box);
    const glass = full > 40 && own(b.x, b.z, 6) < 0.3 + 0.6 * style.tall;
    const m = own(b.x, b.z, 4);
    const stuff = m < style.brick ? 1 : m < style.brick + style.stone ? 2 : m < style.brick + style.stone + style.panels ? 3 : 0;
    const front = full > 26 ? frontOf(glass, glass ? 0.1 : 0.16, own(b.x, b.z, 7), own(b.x, b.z, 8), style.houses) : null;
    const ink = facts.facade_color ? paint : front?.ink ?? paint;
    if (plain || (!hipped && !part && !low && rings.length === 1 && fill > (small ? 0.72 : 0.88) && b.d > 1.5 && b.w > 1.5)) {
      // the same ground as on the map, under the box of the kit
      const s = Math.sqrt(fill);
      let [w, d, turn] = [b.w * s, b.d * s, b.turn];
      // the ridge runs along the longer side, and the door is now on this side, now on that
      if (w < d) [w, d, turn] = [d, w, turn + Math.PI / 2];
      if (own(b.x, b.z, 9) < 0.5) turn += Math.PI;
      const ridge = pitched ? Math.min(6.5, Math.max(1, Number(facts.roof_height) || look.steep * d)) : 0;
      const h = pitched ? Math.max(2.3, full - (Number(facts.height) > 1.5 ? ridge : 0)) : full;
      const r = own(b.x, b.z, 10);
      const kind = pitched ? (/hipped/.test(shape) || (!shape && r > 0.68) ? 2 : r < 0.5 || area < 60 ? 0 : 1) : front && w > 9 && d > 9 ? (r < 0.55 ? 5 : 6) : r < 0.74 || area < 70 || full < 6 ? 3 : 4;
      town.kits.push({ shape: plain ? [0, 0, 2, 3, 3, 5, 5][kind] : kind, x: b.x, z: b.z, turn, w, h, d, top: pitched ? ridge : kind > 4 ? 3.2 : 1, wall: ink, seed: n, roof: roofPaint, kind: kind > 4 && front ? 6 + 16 * front.face : stuff * 16 });
      return;
    }
    const roof = /pyramid/.test(shape) ? 1 : /dome|onion|round/.test(shape) ? 2 : pitched && rings[0].length === 8 && !hipped ? (/hipped/.test(shape) ? 4 : 3) : hipped ? 5 : 0;
    const roofHeight = roof ? Math.min(full - low - 0.5, roof === 5 ? Math.min(0.42 * full, 5.5, look.steep * 0.8 * Math.min(b.w, b.d)) : Number(facts.roof_height) || (roof === 2 ? Math.min(b.w, b.d) / 2 : look.steep * Math.min(b.w, b.d))) : 0;
    town.own.push({ solid: { rings, top: full, low, kind: glass ? 2 : 0, roof, roofHeight, wall: 0, cover: 1, ink, kin: n, pitch: 2 * look.steep, ...(front && !roof ? { face: front.face, bay: front.bay } : {}) }, roof: roofPaint });
  });
  return town;
}
const TOPS = [[142, 140, 136], [122, 122, 122], [104, 105, 108], [164, 158, 148], [176, 174, 168], [138, 128, 116], [116, 124, 118], [132, 124, 114]] as const;
