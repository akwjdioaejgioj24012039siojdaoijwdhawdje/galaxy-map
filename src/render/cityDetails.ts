import { Vector2, Vector3 } from 'three';
import { mulberry32 } from '../gen/rng';
import { Bricks, rim, type House } from './cityMesh';
import type { CityStyle } from './cityStyle';

/** Everything that sticks out of a building, all of it made up, after the style of the city. What shows against the sky or from above (`crest`)
 *  is made for a wide circle round you; balconies, dormers, pipes, signs and the small parts on roofs (`dress`) only for buildings near you. */

type RGB = readonly number[];
/** Is there open air at this place and height? */
export type Open = (x: number, z: number, y: number) => boolean;

const IRON: RGB = [38, 38, 42];
const GLASS: RGB = [44, 52, 60];
const ZINC: RGB = [126, 131, 138];
const NEON: readonly RGB[] = [[255, 70, 60], [255, 190, 40], [60, 190, 255], [90, 235, 140], [255, 90, 190], [245, 245, 235]];
const CLOTH: readonly RGB[] = [[150, 40, 36], [36, 78, 62], [40, 58, 100], [196, 178, 140], [90, 34, 46], [60, 60, 64]];

const tone = (c: RGB, k: number, add = 0): RGB => c.map((v) => Math.min(250, v * k + add));

/** A wall to hang things on: along it, up it and away from it, in metres. */
class Face {
  readonly n: Vector2;
  constructor(readonly b: Bricks, readonly p: Vector2, readonly t: Vector2, readonly long: number, readonly y: number) {
    this.n = new Vector2(t.y, -t.x);
  }
  at(along: number, up: number, out: number): Vector3 {
    return new Vector3(this.p.x + this.t.x * along + this.n.x * out, this.y + up, this.p.y + this.t.y * along + this.n.y * out);
  }
  /** A box, open to the wall. */
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, sides = 5): void {
    const { b } = this;
    const v = (x: number, y: number, z: number): Vector3 => this.at(x, y, z);
    const [w, h, d] = [x1 - x0, y1 - y0, z1 - z0];
    b.fan([v(x1, y0, z1), v(x0, y0, z1), v(x0, y1, z1), v(x1, y1, z1)], [[w, 0], [0, 0], [0, h], [w, h]]);
    b.fan([v(x0, y0, z1), v(x0, y0, z0), v(x0, y1, z0), v(x0, y1, z1)], [[d, 0], [0, 0], [0, h], [d, h]]);
    b.fan([v(x1, y0, z0), v(x1, y0, z1), v(x1, y1, z1), v(x1, y1, z0)], [[d, 0], [0, 0], [0, h], [d, h]]);
    if (sides > 3) b.fan([v(x1, y1, z1), v(x0, y1, z1), v(x0, y1, z0), v(x1, y1, z0)], [[w, 0], [0, 0], [0, d], [w, d]]);
    if (sides > 4) b.fan([v(x1, y0, z0), v(x0, y0, z0), v(x0, y0, z1), v(x1, y0, z1)], [[w, 0], [0, 0], [0, d], [w, d]]);
  }
  /** Railings on three sides. */
  rail(x0: number, x1: number, y: number, h: number, z: number, ends = true): void {
    const { b } = this;
    const side = (a: Vector3, c: Vector3): void => {
      const w = a.distanceTo(c);
      b.sheet([c, a, a.clone().setY(a.y + h), c.clone().setY(c.y + h)], [[w, 0], [0, 0], [0, 1], [w, 1]]);
    };
    side(this.at(x0, y, z), this.at(x1, y, z));
    if (ends) {
      side(this.at(x0, y, 0), this.at(x0, y, z));
      side(this.at(x1, y, z), this.at(x1, y, 0));
    }
  }
}

/** A round thing standing upright: [radius, height] from the bottom up. */
export function turned(b: Bricks, x: number, y: number, z: number, profile: readonly (readonly [number, number])[], sides = 10): void {
  b.skin(Array.from({ length: sides + 1 }, (_, i) => {
    const a = (-i / sides) * Math.PI * 2;
    return profile.map(([r, h]) => new Vector3(x + Math.cos(a) * r, y + h, z + Math.sin(a) * r));
  }));
}
/** A box standing on a roof, turned by `a`. */
export function crate(b: Bricks, x: number, y: number, z: number, w: number, h: number, d: number, a: number): void {
  const t = new Vector2(Math.cos(a), Math.sin(a));
  const f = new Face(b, new Vector2(x - (t.x * w) / 2 + (t.y * d) / 2, z - (t.y * w) / 2 - (t.x * d) / 2), t, w, y);
  f.box(0, w, 0, h, -d, 0, 4);
  b.fan([f.at(0, 0, -d), f.at(w, 0, -d), f.at(w, h, -d), f.at(0, h, -d)], [[w, 0], [0, 0], [0, h], [w, h]]);
}

const inside = (ps: Vector2[], x: number, z: number): boolean => {
  let on = false;
  for (let i = 0, j = ps.length - 1; i < ps.length; j = i++) if (ps[i].y > z !== ps[j].y > z && x < ((ps[j].x - ps[i].x) * (z - ps[i].y)) / (ps[j].y - ps[i].y) + ps[i].x) on = !on;
  return on;
};

const trimOf = (h: House, style: CityStyle): RGB => {
  const own = h.seed / 255;
  return style.trim && h.kind === 0 ? tone(style.trim, 0.86 + 0.14 * ((own * 5) % 1)) : tone(h.wall, h.mat === 1 ? 0.95 : 1.06, h.mat === 1 ? 40 : 8);
};
const floorArea = (h: House): number => Math.abs(h.out.reduce((a, p, i) => a + h.out[(i + h.out.length - 1) % h.out.length].cross(p), 0)) / 2;
const lottery = (h: House, k: number): (() => number) => mulberry32(((h.out[0].x * 73.1) | 0) ^ ((h.out[0].y * 179.3) | 0) ^ h.seed ^ k);
const small = (h: House, area: number): boolean => h.eaves - h.ground < 2.6 || area < 14;
/** how far a cornice comes out, 0 for none */
const cornice = (h: House, style: CityStyle): number => {
  const high = h.eaves - h.ground;
  return ((h.seed / 255) * 43) % 1 < style.cornice && high > 5 ? Math.min(1.25, 0.6 + Math.max(1, Math.round(high / h.floor)) * 0.1) : 0;
};

/** What makes the outline of a town: low walls round the roofs, cornices, chimneys, the heads of stairs, coolers and tanks. */
export function crest(b: Bricks, h: House, style: CityStyle): void {
  const area = floorArea(h);
  if (small(h, area)) return;
  const high = h.eaves - h.ground;
  const trim = trimOf(h, style);
  const e = h.eaves;
  if (!h.faced && !h.roof && h.kind !== 1 && h.kind !== 4) {
    if (h.kind === 2) rim(b.small(0, h.wall), h.out, [[0.18, e - 0.3], [0.18, e + 1.08], [-0.26, e + 1.08], [-0.26, e]], tone(h.wall, 0.8, 40));
    else {
      const k = cornice(h, style);
      if (k) rim(b.small(0, trim), h.out, [[0, e - 0.6 * k], [0.36 * k, e + 0.01], [0.04, e + 0.03]], trim);
      // duller than the cornice: such a thin bright line would break up into dashes from afar
      if (!h.mansard) rim(b.small(0, trim), h.out, [[0.04, e], [0.04, e + 0.85], [-0.28, e + 0.85], [-0.28, e]], tone(h.wall, 0.8));
    }
  }
  if (h.kind === 0 && !h.faced) chimneys(b, h, style, area, trim, false);
  if (!h.roof && !h.mansard && (h.kind === 0 || h.kind === 2 || h.faced) && !h.raised) roofTop(b, h, style, area, high, false);
}

/** The rest of it, for when you are near. */
export function dress(b: Bricks, h: House, style: CityStyle, open: Open): void {
  const own = h.seed / 255;
  const lot = (k: number): number => (own * k) % 1;
  const r = lottery(h, 0);
  const area = floorArea(h);
  const high = h.eaves - h.ground;
  if (small(h, area)) return;
  const trim = trimOf(h, style);
  if (!h.faced) {
    if (h.kind === 0) {
      house(b, h, style, open, r, trim, high, lot);
      chimneys(b, h, style, area, trim, true);
    } else if (h.kind === 2) glassTower(b, h, open, r, lot);
    else if (h.kind === 1 && !h.roof) stoneHouse(b, h, style, high);
  }
  if (!h.roof && !h.mansard && (h.kind === 0 || h.kind === 2 || h.faced) && !h.raised) roofTop(b, h, style, area, high, true);
}

function house(b: Bricks, h: House, style: CityStyle, open: Open, r: () => number, trim: RGB, high: number, lot: (k: number) => number): void {
  const { ground, eaves, floor: H } = h;
  const floors = Math.max(1, Math.round(high / H));
  // foot, a band over the shops, and the edge of the roof
  if (!h.raised) {
    rim(b.small(0, trim), h.out, [[0.07, h.foot], [0.07, ground + 0.45], [0, ground + 0.5]], tone(h.wall, 0.72));
    if (floors > 2) rim(b, h.out, [[0, ground + H - 0.02], [0.14, ground + H + 0.04], [0.16, ground + H + 0.2], [0, ground + H + 0.26]], trim);
  }
  const k = cornice(h, style);
  if (h.roof === 3 || h.roof === 4 || h.roof === 1) rim(b.small(0, trim), h.out, [[0, eaves - 0.35], [0.34, eaves - 0.12], [0.38, eaves + 0.02], [0, eaves + 0.16]], tone(trim, 0.8));
  else if (k) rim(b.small(0, trim), h.out, [[0, eaves - 0.75 * k], [0.1 * k, eaves - 0.7 * k], [0.13 * k, eaves - 0.42 * k], [0.38 * k, eaves - 0.3 * k], [0.42 * k, eaves - 0.14 * k], [0.52 * k, eaves - 0.1 * k], [0.52 * k, eaves + 0.03], [0.04, eaves + 0.06]], trim);
  const balconies = lot(47) < style.balconies && floors > 1;
  const cooled = lot(53) < style.coolers;
  const solid = style.long && style.panels > 0.3;
  const shops = lot(11) > 0.45 && !h.raised;
  let stairs = lot(59) < style.escapes && floors > 2 && floors < 14;
  const lamp = NEON[Math.floor(r() * NEON.length)];
  h.out.forEach((p, i) => {
    const q = h.out[(i + 1) % h.out.length];
    const w = p.distanceTo(q);
    if (w < 2.4) return;
    const f = new Face(b, p, q.clone().sub(p).divideScalar(w), w, ground);
    const n = Math.max(1, Math.round(w / h.cell));
    const c = w / n;
    const mid = f.at(w / 2, 2, 2.2);
    if (!open(mid.x, mid.z, ground + 1.5) || !open(mid.x, mid.z, ground + high * 0.6)) return;
    const half = c * (style.window[0] + style.window[1] * lot(3));
    const sill = style.window[2] * H;
    if (balconies && floors < 26) {
      const paint = solid ? tone(h.wall, 0.97, 4) : IRON;
      const one = (x0: number, x1: number, k: number, out: number): void => {
        const y = k * H + (sill < 0.4 * H * 0.5 ? sill - 0.12 : 0);
        b.small(0, trim);
        f.box(x0, x1, y - 0.16, y, 0, out);
        if (solid) {
          b.small(0, paint);
          f.box(x0, x1, y, y + 1.05, out - 0.08, out);
          b.fan([f.at(x0, y, out - 0.08), f.at(x1, y, out - 0.08), f.at(x1, y + 1.05, out - 0.08), f.at(x0, y + 1.05, out - 0.08)], [[0, 0], [w, 0], [w, 1], [0, 1]]);
        } else {
          b.small(4, paint, lot(61) < 0.6 ? 255 : 0);
          f.rail(x0 + 0.04, x1 - 0.04, y, 0.98, out - 0.05);
        }
      };
      if (style.long && solid) for (let k = 1; k < floors; k++) one(0.25, w - 0.25, k, 1.15);
      else if (style.long) {
        // the second floor and the one under the roof, as Baron Haussmann had it
        for (const k of new Set([2, floors - 1])) if (k > 0 && k < floors) one(0.2, w - 0.2, k, 0.75);
        for (let k = 1; k < floors; k++) if (k !== 2 && k !== floors - 1) for (let x = 0; x < n; x++) {
          b.small(4, IRON, 255);
          f.rail((x + 0.5) * c - half, (x + 0.5) * c + half, k * H + sill, 0.8, 0.12, false);
        }
      } else {
        // the same ones as the shader paints on houses farther off
        const every = lot(37) < 0.4 ? 1 : 2;
        const from = Math.floor(lot(89) * every);
        for (let k = 1; k < floors; k++) for (let x = from; x < n; x += every) one((x + 0.5) * c - half - 0.35, (x + 0.5) * c + half + 0.35, k, 0.85);
        // boxes with flowers on some of them
        for (let k = 1; k < Math.min(floors, 5); k++) for (let x = from; x < n; x += every) if (r() < 0.22) {
          const y = k * H + (sill < 0.2 * H ? sill - 0.12 : 0);
          b.small(6, r() < 0.4 ? [170, 60, 70] : [70, 104, 46]);
          f.box((x + 0.5) * c - half, (x + 0.5) * c + half, y + 0.7, y + 1.12, 0.78, 1);
        }
      }
    }
    if (stairs && w > 7) {
      // iron stairs from floor to floor
      stairs = false;
      const x0 = Math.max(0.3, (Math.floor(n / 2) - 0.5) * c - 0.6);
      const wide = Math.min(5.4, w - x0 - 0.3);
      for (let k = 1; k < floors; k++) {
        const y = k * H + 0.35;
        b.small(1, IRON);
        f.box(x0, x0 + wide, y - 0.07, y, 0, 1.05);
        b.small(4, IRON, 0);
        f.rail(x0, x0 + wide, y, 0.95, 1.05);
        if (k + 1 < floors) {
          const [a, e] = k % 2 ? [x0 + 0.7, x0 + wide - 0.7] : [x0 + wide - 0.7, x0 + 0.7];
          for (const z of [0.35, 0.85]) b.sheet([f.at(a, y, z), f.at(e, y + H, z), f.at(e, y + H + 0.85, z), f.at(a, y + 0.85, z)], [[0, 0], [wide, 0], [wide, 1], [0, 1]]);
          b.small(1, IRON);
          b.sheet([f.at(a, y, 0.35), f.at(a, y, 0.85), f.at(e, y + H, 0.85), f.at(e, y + H, 0.35)], [[0, 0], [0.5, 0], [0.5, wide], [0, wide]]);
        }
      }
    }
    if (cooled && floors < 40) {
      b.small(1, [206, 206, 200]);
      for (let k = 1; k < floors; k++) for (let x = 0; x < n; x++) if (r() < 0.2) {
        const at = (x + 0.5) * c + (r() < 0.5 ? -half - 0.5 : half + 0.5);
        if (at < 0.5 || at > w - 0.5) continue;
        const y = k * H + sill - (balconies ? 0 : 0.2);
        f.box(at - 0.4, at + 0.4, y, y + 0.55, 0.03, 0.36);
        b.small(0, [60, 62, 64]);
        b.fan([f.at(at + 0.2, y + 0.08, 0.37), f.at(at - 0.28, y + 0.08, 0.37), f.at(at - 0.28, y + 0.47, 0.37), f.at(at + 0.2, y + 0.47, 0.37)], [[0, 0], [1, 0], [1, 1], [0, 1]]);
        b.small(1, [206, 206, 200]);
      }
    }
    if (shops && floors > 1) {
      // the shops of the shader: one in every 4.6 m of a wall whose windows were made to fit
      const k = w / (n * h.cell);
      const roll = CLOTH[Math.floor(r() * CLOTH.length)];
      for (let x = 0; (x + 1) * 4.6 * k <= w + 0.3; x++) {
        const [x0, x1] = [(x * 4.6 + 0.2) * k, Math.min(w, (x * 4.6 + 4.4) * k)];
        if (r() < style.awnings) {
          const y = 2.95;
          b.small(0, r() < 0.7 ? roll : CLOTH[Math.floor(r() * CLOTH.length)]);
          b.sheet([f.at(x1, y - 0.55, 1.35), f.at(x0, y - 0.55, 1.35), f.at(x0, y, 0.02), f.at(x1, y, 0.02)], [[4, 0], [0, 0], [0, 1.4], [4, 1.4]]);
          b.sheet([f.at(x1, y - 0.8, 1.35), f.at(x0, y - 0.8, 1.35), f.at(x0, y - 0.55, 1.35), f.at(x1, y - 0.55, 1.35)], [[4, 0], [0, 0], [0, 0.2], [4, 0.2]]);
        } else {
          b.small(0, tone(roll, 0.8, 10));
          f.box(x0, x1, 2.86, 3.02, 0, 0.12);
          if (r() < 0.5) {
            b.small(3, r() < 0.4 ? [236, 228, 208] : NEON[Math.floor(r() * NEON.length)], 40 + Math.floor(r() * 45));
            const m = (x0 + x1) / 2;
            f.box(m - 1, m + 1, 2.9, 2.98, 0.12, 0.16);
          }
        }
        if (r() < style.signs) {
          const [tall, y] = [1.2 + 3.4 * r(), 3.4 + 3 * r()];
          if (y + tall < high) {
            b.small(3, r() < 0.5 ? lamp : NEON[Math.floor(r() * NEON.length)], 40 + Math.floor(r() * 45));
            f.box(x0 + 0.1, x0 + 0.34, y, y + tall, 0.35, 1.25);
            b.small(1, IRON);
            f.box(x0 + 0.02, x0 + 0.42, y - 0.06, y, 0, 1.3);
            f.box(x0 + 0.02, x0 + 0.42, y + tall, y + tall + 0.06, 0, 1.3);
          }
        }
      }
    }
    // rain pipes
    if (high < 40 && w > 6) {
      b.small(1, tone(h.wall, 0.6));
      f.box(0.18, 0.3, 0.1, high - 0.7, 0.03, 0.15, 3);
    }
    if (h.mansard && n > 1) {
      const top = h.top - h.eaves;
      const m = Math.max(1, Math.floor((w - 2.4) / 3.1));
      for (let x = 0; x < m; x++) {
        const at = w / 2 + (x - (m - 1) / 2) * 3.1;
        const y = high + 0.35;
        b.small(0, trim);
        f.box(at - 0.72, at - 0.5, y, y + 1.75, -1, 0.02);
        f.box(at + 0.5, at + 0.72, y, y + 1.75, -1, 0.02);
        f.box(at - 0.82, at + 0.82, y + 1.75, y + 1.92, -1.2, 0.12);
        b.small(2, GLASS);
        b.fan([f.at(at + 0.5, y, -0.12), f.at(at - 0.5, y, -0.12), f.at(at - 0.5, y + 1.75, -0.12), f.at(at + 0.5, y + 1.75, -0.12)], [[1, 0], [0, 0], [0, 1.7], [1, 1.7]]);
        b.small(0, [222, 220, 212]);
        f.box(at - 0.03, at + 0.03, y, y + 1.75, -0.12, -0.08, 3);
        b.small(7, ZINC);
        b.fan([f.at(at + 0.82, y + 1.92, 0.12), f.at(at, y + 2.3, 0.08), f.at(at - 0.82, y + 1.92, 0.12)], [[1, 0], [0.5, 0.4], [0, 0]]);
        b.fan([f.at(at - 0.82, y + 1.92, 0.12), f.at(at, y + 2.3, 0.08), f.at(at, Math.min(high + top, y + 2.3), -1.2), f.at(at - 0.82, y + 1.92, -1.2)], [[0, 0], [1, 0], [1, 1], [0, 1]]);
        b.fan([f.at(at, y + 2.3, 0.08), f.at(at + 0.82, y + 1.92, 0.12), f.at(at + 0.82, y + 1.92, -1.2), f.at(at, Math.min(high + top, y + 2.3), -1.2)], [[0, 0], [1, 0], [1, 1], [0, 1]]);
      }
    }
  });
}

/** Chimneys stand on the walls between houses. `fine`: only their pots. */
function chimneys(b: Bricks, h: House, style: CityStyle, area: number, trim: RGB, fine: boolean): void {
  if (((h.seed / 255) * 67) % 1 >= style.chimneys || area <= 30 || h.roof === 2) return;
  const r = lottery(h, 977);
  const n = 1 + Math.floor(area / 160);
  for (let i = 0; i < Math.min(n, 5); i++) {
    const k = Math.floor(r() * h.out.length);
    const [p, q] = [h.out[k], h.out[(k + 1) % h.out.length]];
    const w = p.distanceTo(q);
    if (w < 3) continue;
    const t = q.clone().sub(p).divideScalar(w);
    const a = 0.8 + r() * (w - 1.6);
    const [x, z] = [p.x + t.x * a - t.y * 0.75, p.y + t.y * a + t.x * 0.75];
    const long = Math.min(w * 0.5, 0.9 + 1.8 * r());
    const base = h.mansard ? h.top - 1.4 : h.eaves - 0.1;
    const top = h.top + 1.1 + 0.7 * r();
    const red = r() < 0.5;
    if (!fine) {
      b.small(0, red ? [146, 92, 72] : tone(h.wall, 0.86));
      crate(b, x, base, z, long, top - base, 0.62, Math.atan2(t.y, t.x));
      b.small(0, tone(trim, 0.9));
      crate(b, x, top, z, long + 0.16, 0.14, 0.78, Math.atan2(t.y, t.x));
      continue;
    }
    b.small(0, [176, 98, 66]);
    for (let j = 0; j < Math.floor(long / 0.42); j++) turned(b, x + t.x * (j * 0.42 - long / 2 + 0.3), top + 0.14, z + t.y * (j * 0.42 - long / 2 + 0.3), [[0.13, 0], [0.1, 0.45], [0.13, 0.5], [0.07, 0.5]], 7);
  }
}

/** Ribs, floors and a crown for towers of glass. */
function glassTower(b: Bricks, h: House, open: Open, r: () => number, lot: (k: number) => number): void {
  const high = h.eaves - h.ground;
  const kind = lot(13);
  const metal = kind < 0.34 ? tone(h.wall, 0.9, 22) : tone(h.wall, 0.75, 60);
  const floors = Math.max(1, Math.round(high / h.floor));
  if (!h.roof) rim(b.small(kind < 0.34 ? 0 : 1, metal), h.out, [[0, h.eaves - 0.5], [0.22, h.eaves - 0.4], [0.22, h.eaves + 1.1], [-0.3, h.eaves + 1.1], [-0.3, h.eaves]], metal);
  if (!h.raised) rim(b.small(0, metal), h.out, [[0.12, h.foot], [0.12, h.ground + 0.35], [0, h.ground + 0.4]], [70, 70, 72]);
  const ribs = kind < 0.34 || lot(71) < 0.5;
  if (!ribs || kind < 0.34) for (let k = 1; k <= Math.min(floors - 1, 70); k++) {
    const y = h.ground + k * h.floor;
    if (kind < 0.34 && k % 6) continue;
    rim(b.small(1, metal), h.out, [[0, y - 0.12], [0.16, y - 0.1], [0.16, y + 0.1], [0, y + 0.12]], metal);
  }
  h.out.forEach((p, i) => {
    const q = h.out[(i + 1) % h.out.length];
    const w = p.distanceTo(q);
    if (w < 2.4) return;
    const f = new Face(b, p, q.clone().sub(p).divideScalar(w), w, h.ground);
    const m = f.at(w / 2, 2, 1.2);
    if (!open(m.x, m.z, h.ground + high * 0.8)) return;
    const n = Math.max(1, Math.round(w / h.cell));
    const step = kind < 0.34 ? 1 : lot(73) < 0.5 ? 1 : 2;
    const from = h.foot - h.ground;
    if (ribs && n < 70) {
      b.small(kind < 0.34 ? 0 : 1, metal);
      const [wide, out] = kind < 0.34 ? [0.24, 0.32] : [0.05, 0.24];
      for (let x = 0; x <= n; x += step) f.box((x * w) / n - wide, (x * w) / n + wide, Math.max(from, 0), high, 0, out, 3);
    }
    // a roof over the way in
    if (!h.raised && w > 9 && r() < 0.6) {
      b.small(1, tone(metal, 0.7));
      f.box(w / 2 - 3.2, w / 2 + 3.2, 3.9, 4.15, 0, 2.4);
      b.small(3, [255, 236, 200], 128);
      f.box(w / 2 - 2.6, w / 2 + 2.6, 3.86, 3.9, 0.5, 1.9);
    }
  });
}

/** Churches and palaces: a stepped foot, a cornice, and buttresses between the windows. */
function stoneHouse(b: Bricks, h: House, style: CityStyle, high: number): void {
  const pale = tone(h.wall, 1.05, 4);
  const k = Math.min(1.6, high / 14);
  b.small(0, pale);
  if (!h.raised) rim(b, h.out, [[0.3 * k, h.foot], [0.3 * k, h.ground + 0.5 * k], [0.14 * k, h.ground + 0.62 * k], [0.14 * k, h.ground + 1.1 * k], [0, h.ground + 1.2 * k]], tone(pale, 0.9));
  rim(b, h.out, [[0, h.eaves - 0.9 * k], [0.12 * k, h.eaves - 0.8 * k], [0.12 * k, h.eaves - 0.5 * k], [0.42 * k, h.eaves - 0.3 * k], [0.45 * k, h.eaves], [0.1, h.eaves + 0.06], [0.1, h.eaves + 0.9 * k], [-0.3, h.eaves + 0.9 * k], [-0.3, h.eaves]], pale);
  if (!style.arches || high < 11 || h.raised) return;
  h.out.forEach((p, i) => {
    const q = h.out[(i + 1) % h.out.length];
    const w = p.distanceTo(q);
    if (w < 3.4) return;
    const f = new Face(b, p, q.clone().sub(p).divideScalar(w), w, h.ground);
    const n = Math.max(1, Math.round(w / 4.6));
    const from = h.foot - h.ground;
    for (let x = 0; x <= n; x++) {
      const at = (x * w) / n;
      b.small(0, pale);
      if (style.arches === 1) {
        // thinner in steps, with a little spire on top
        f.box(at - 0.42, at + 0.42, from, high * 0.45, 0, 0.85, 4);
        f.box(at - 0.34, at + 0.34, high * 0.45, high * 0.8, 0, 0.5, 4);
        f.box(at - 0.26, at + 0.26, high - 0.4, high + 1.9 * k, -0.1, 0.42, 4);
        const tip = f.at(at, high + 4 * k, 0.16);
        const y = high + 1.9 * k;
        const c = [f.at(at - 0.3, y, 0.46), f.at(at + 0.3, y, 0.46), f.at(at + 0.3, y, -0.14), f.at(at - 0.3, y, -0.14)];
        for (let j = 0; j < 4; j++) b.fan([c[(j + 1) % 4], c[j], tip], [[0.6, 0], [0, 0], [0.3, 2]]);
      } else f.box(at - 0.4, at + 0.4, from, high - 0.9 * k, 0, 0.3, 3);
    }
  });
}

/** What stands on flat roofs: stairs, coolers, tanks, masts. Once for the big parts, and once with `fine` for the small ones on them. */
function roofTop(b: Bricks, h: House, style: CityStyle, area: number, high: number, fine: boolean): void {
  if (area < 60) return;
  const r = lottery(h, 4421);
  let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const p of h.out) [x0, x1, z0, z1] = [Math.min(x0, p.x), Math.max(x1, p.x), Math.min(z0, p.y), Math.max(z1, p.y)];
  const long = h.out.reduce((best, p, i) => {
    const d = h.out[(i + 1) % h.out.length].clone().sub(p);
    return d.lengthSq() > best.lengthSq() ? d : best;
  }, new Vector2());
  const turn = Math.atan2(long.y, long.x);
  const taken: [number, number, number][] = [];
  const place = (room: number): [number, number] | null => {
    for (let i = 0; i < 24; i++) {
      const [x, z] = [x0 + r() * (x1 - x0), z0 + r() * (z1 - z0)];
      if (![[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]].every(([a, c]) => inside(h.out, x + a * room, z + c * room) && !h.holes.some((o) => inside(o, x + a * room, z + c * room)))) continue;
      if (h.crown && [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]].some(([a, c]) => inside(h.crown!, x + a * room, z + c * room))) continue;
      if (taken.some(([a, c, s]) => Math.hypot(a - x, c - z) < s + room * 1.4)) continue;
      taken.push([x, z, room * 1.4]);
      return [x, z];
    }
    return null;
  };
  const y = h.eaves;
  const at = place(2.4);
  if (at && fine) {
    b.small(1, [92, 98, 104]);
    crate(b, at[0] - Math.sin(turn) * 1.3, y, at[1] + Math.cos(turn) * 1.3, 0.95, 2.05, 0.1, turn);
  } else if (at) {
    // the head of the stairs, with a door
    b.small(0, tone(h.wall, 0.92));
    crate(b, at[0], y, at[1], 3.4, 2.7, 2.6, turn);
    b.small(0, [96, 94, 92]);
    crate(b, at[0], y + 2.7, at[1], 3.7, 0.15, 2.9, turn);
  }
  const coolers = Math.min(18, Math.floor(area / 150) + (high > 40 ? 3 : 1));
  for (let i = 0; i < coolers; i++) {
    const big = high > 40 || area > 900;
    const c = place(big ? 2 : 1);
    if (!c) continue;
    const k = big ? 2 : 1;
    if (!fine) {
      b.small(7, [176, 178, 176]);
      crate(b, c[0], y + 0.25, c[1], 1.5 * k, 0.9 * k, 1.1 * k, turn);
      continue;
    }
    b.small(0, [70, 70, 72]);
    crate(b, c[0], y, c[1], 1.2 * k, 0.25, 0.9 * k, turn);
    turned(b, c[0], y + 0.25 + 0.9 * k, c[1], [[0.42 * k, 0], [0.42 * k, 0.16], [0.36 * k, 0.16], [0.34 * k, 0.04], [0.02, 0.06]], 12);
  }
  if (r() < style.tanks && high > 9) {
    const c = place(2.2);
    if (fine) {
      // they are big enough to be there already
    } else if (c && style.escapes > 0) {
      // staves of wood on iron legs, under a pointed lid
      b.small(1, [62, 58, 56]);
      for (const [a, d] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) crate(b, c[0] + a * 1.05, y, c[1] + d * 1.05, 0.16, 2.6, 0.16, 0);
      crate(b, c[0], y + 2.5, c[1], 2.9, 0.18, 2.9, 0);
      b.small(7, [118, 86, 62]);
      turned(b, c[0], y + 2.68, c[1], [[1.5, 0], [1.46, 1.3], [1.42, 2.9]], 16);
      b.small(0, [84, 66, 54]);
      turned(b, c[0], y + 5.58, c[1], [[1.62, -0.05], [0.8, 0.75], [0.02, 1.3]], 16);
    } else if (c) {
      const own = lottery(h, 31);
      const n = 1 + Math.floor(own() * 3);
      for (let i = 0; i < n; i++) {
        b.small(0, own() < 0.6 ? [34, 36, 40] : [210, 212, 208]);
        turned(b, c[0] + (i - 1) * 1.35 * Math.cos(turn), y, c[1] + (i - 1) * 1.35 * Math.sin(turn), [[0.58, 0], [0.6, 0.55], [0.58, 1.05], [0.24, 1.3], [0.02, 1.42]], 9);
      }
    }
  }
  if (r() < 0.45 || high > 60) {
    const c = place(0.6);
    const long = r();
    // thin masts can't be seen from afar, those of towers can
    if (c && fine === high <= 60) {
      const tall = 2.5 + 3 * long + (high > 90 ? 9 : 0);
      b.small(1, [150, 150, 152]);
      // seen from far off on towers: a little thicker there, or it would break up into dashes
      const w = high > 60 ? 0.4 : 0.09;
      crate(b, c[0], y, c[1], w, tall, w, turn);
      for (const k of [0.62, 0.74, 0.86, 0.96]) crate(b, c[0], y + tall * k, c[1], 1.1 * (1.4 - k) + 2 * (w - 0.09), w / 2, w / 2, turn);
      if (high > 60) {
        b.small(3, [255, 40, 30], 128);
        turned(b, c[0], y + tall, c[1], [[0.02, 0], [0.16, 0.12], [0.16, 0.26], [0.02, 0.38]], 7);
      }
    }
  }
  // glass over the stairwell of a big house
  const s = area > 260 && r() < 0.5 ? place(2) : null;
  if (s && !fine) {
    b.small(0, [150, 150, 146]);
    crate(b, s[0], y, s[1], 3.4, 0.5, 1.9, turn);
    b.small(2, [96, 122, 134]);
    crate(b, s[0], y + 0.5, s[1], 3.1, 0.18, 1.6, turn);
  }
}
