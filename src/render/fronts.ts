import type { Ring, Solid } from '../data/places';
import type { CityStyle } from './cityStyle';

/** Fronts for the high buildings of a place: the map knows their outlines and heights, but not what they look like. Parts of one building match. */

const TALL = 34;
type Box = [number, number, number, number];
const boxOf = (r: Ring): Box => {
  const b: Box = [Infinity, -Infinity, Infinity, -Infinity];
  for (let i = 0; i < r.length; i += 2) [b[0], b[1], b[2], b[3]] = [Math.min(b[0], r[i]), Math.max(b[1], r[i]), Math.min(b[2], r[i + 1]), Math.max(b[3], r[i + 1])];
  return b;
};
const within = (r: Ring, x: number, z: number): boolean => {
  let odd = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if (r[i + 1] > z !== r[j + 1] > z && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) odd = !odd;
  return odd;
};
const area = (r: Ring): number => {
  let sum = 0;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) sum += r[j] * r[i + 1] - r[i] * r[j + 1];
  return Math.abs(sum) / 2;
};
const own = (x: number, z: number, k = 0): number => Math.abs(Math.sin(Math.round(x) * 12.9898 + Math.round(z) * 78.233 + k * 37.7) * 43758.5453) % 1;

/** front, m from pier to pier, and the colours it comes in */
export type Front = readonly [face: number, bay: number, inks: readonly (readonly number[])[]];
const STONE = [[196, 184, 160], [178, 164, 142], [206, 198, 182], [162, 148, 130], [188, 170, 146]];
const PALE = [[214, 212, 204], [190, 190, 186], [204, 196, 180], [168, 170, 170]];
const STEEL = [[176, 188, 198], [140, 156, 168], [206, 212, 214], [164, 152, 132], [126, 150, 160]];
const DARK = [[104, 136, 164], [86, 100, 116], [122, 156, 170], [96, 134, 130], [136, 126, 110]];
const OFFICES: readonly Front[] = [[5, 1.7, DARK], [1, 1.5, STEEL], [2, 3, PALE], [5, 3.2, STEEL], [4, 4.2, PALE], [0, 3, STONE], [1, 1.5, DARK]];
const OLD: readonly Front[] = [[0, 2.9, STONE], [0, 2.4, STONE], [3, 2.6, STONE], [4, 3.6, PALE]];
const HOMES: readonly Front[] = [[6, 3.6, PALE], [3, 2.8, PALE], [4, 3.4, PALE], [6, 4.4, STONE]];
/** A front for a high building. `n`, `m`: numbers of its own, 0..1. */
export function frontOf(glass: boolean, old: number, n: number, m: number, houses: readonly (readonly number[])[]): { face: number; bay: number; ink: readonly number[] } {
  const list = n < old ? OLD : glass ? OFFICES : HOMES;
  const k = n < old ? n / old : (n - old) / (1 - old);
  const [face, bay, inks] = list[Math.min(list.length - 1, Math.floor(k * list.length))];
  const all = list === HOMES ? [...inks, ...houses] : inks;
  return { face, bay, ink: all[Math.min(all.length - 1, Math.floor(m * all.length))] };
}

/** Gives every high building a front, and what a flat top needs: a smaller storey for the machines, which also makes the skyline less like a row of boxes. */
export function fronts(solids: readonly Solid[], style: CityStyle, colours: readonly (readonly number[])[]): Solid[] {
  // halls the size of a street don't end in one point: the map only says "not flat"
  for (const s of solids) if ((s.roof === 1 || s.roof === 4) && !s.ghost && s.rings[0].length > 8 && area(s.rings[0]) > 1500) [s.top, s.roof, s.roofHeight] = [s.top - 0.6 * s.roofHeight, 0, 0];
  const free = (s: Solid): boolean => !s.ghost && s.face === undefined && s.gloss === undefined && !s.ink && (s.kind === 0 || s.kind === 2);
  const high = solids.filter((s) => free(s) && s.top >= 20);
  const info = high.map((s) => ({ s, b: boxOf(s.rings[0]), a: area(s.rings[0]), to: -1, top: s.top }));
  // who stands where, so that neighbours are found without asking everyone
  const SIDE = 80;
  const grid = new Map<number, number[]>();
  const cells = (b: Box, each: (k: number) => void): void => {
    for (let i = Math.floor(b[0] / SIDE); i <= Math.floor(b[1] / SIDE); i++) for (let j = Math.floor(b[2] / SIDE); j <= Math.floor(b[3] / SIDE); j++) each(i * 4096 + j);
  };
  info.forEach((p, k) => cells(p.b, (c) => void (grid.get(c)?.push(k) ?? grid.set(c, [k]))));
  info.forEach((p) => {
    const [x, z] = [(p.b[0] + p.b[1]) / 2, (p.b[2] + p.b[3]) / 2];
    let best = p.a * 1.05;
    for (const k of grid.get(Math.floor(x / SIDE) * 4096 + Math.floor(z / SIDE)) ?? []) {
      const o = info[k];
      if (o.a > best && x > o.b[0] && x < o.b[1] && z > o.b[2] && z < o.b[3] && within(o.s.rings[0], x, z)) [best, p.to] = [o.a, k];
    }
  });
  const root = (i: number): number => {
    for (let n = 0; info[i].to >= 0 && n < 20; n++) i = info[i].to;
    return i;
  };
  info.forEach((p, i) => {
    const r = info[root(i)];
    r.top = Math.max(r.top, p.top);
  });
  const more: Solid[] = [];
  info.forEach((p, i) => {
    const r = info[root(i)];
    if (r.top < TALL) return;
    const [x, z] = [(r.b[0] + r.b[1]) / 2, (r.b[2] + r.b[3]) / 2];
    const [n, m] = [own(x, z), own(x, z, 1)];
    const f = frontOf(r.s.kind === 2 || r.top > 110, style.stone * 0.5 + style.brick * 0.4, n, m, style.houses);
    const painted = colours[r.s.wall];
    const mild = painted && r.s.wall ? painted.map((v) => 40 + v * 0.72) : null;
    Object.assign(p.s, { face: f.face, bay: f.bay * (0.9 + 0.2 * own(x, z, 2)), ink: mild && f.face !== 5 ? mild : f.ink, kin: n } satisfies Partial<Solid>);
    // the machines on top, where nothing else stands yet
    const { s, b, a } = p;
    const [w, d] = [b[1] - b[0], b[3] - b[2]];
    if (s.roof || s.top < 45 || a < 260 || Math.min(w, d) < 14 || s.rings.length > 1) return;
    const [cx, cz] = [(b[0] + b[1]) / 2, (b[2] + b[3]) / 2];
    const near = new Set<number>();
    cells(b, (c) => grid.get(c)?.forEach((k) => near.add(k)));
    if (!within(s.rings[0], cx, cz) || [...near].map((k) => info[k]).some((o) => o.s !== s && o.s.top > s.top - 1 && o.b[0] < b[1] && o.b[1] > b[0] && o.b[2] < b[3] && o.b[3] > b[2])) return;
    const ring = (k: number): Ring => s.rings[0].map((v, j) => (j % 2 ? cz : cx) + (v - (j % 2 ? cz : cx)) * k) as Ring;
    const fits = (k: number): boolean => {
      const q = ring(k);
      for (let j = 0; j < q.length; j += 2) if (!within(s.rings[0], q[j], q[j + 1])) return false;
      return true;
    };
    const k1 = 0.62 + 0.16 * own(x, z, 3);
    if (!fits(k1)) return;
    const part = (k: number, low: number, top: number, face: number): Solid => ({ rings: [ring(k)], low, top, kind: s.kind, roof: 0, roofHeight: 0, wall: 0, cover: s.cover, face, bay: p.s.bay, ink: p.s.ink, kin: n });
    const rise = 4 + 3 * own(x, z, 4);
    s.crown = ring(k1);
    more.push(part(k1, s.top, s.top + rise, own(x, z, 5) < 0.5 ? 7 : p.s.face!));
    if (s.top > 120 && own(x, z, 6) < 0.55 && fits(k1 * 0.6)) more.push(part(k1 * 0.55, s.top + rise, s.top + rise + 4 + 5 * own(x, z, 7), 7));
  });
  return more;
}
