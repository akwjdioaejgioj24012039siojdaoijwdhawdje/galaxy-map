import { BufferAttribute, BufferGeometry, Vector3 } from 'three';
import type { RGB } from '../data/ground';
import { LEAF } from './leaves';

type Rand = () => number;
const UP = new Vector3(0, 1, 0);

/** Collects triangles. The fourth colour value is how much a part glows at night. */
class Shape {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly col: number[] = [];
  private readonly idx: number[] = [];
  /** place on the sheet of leaves, and 1 where that counts */
  private readonly twig: number[] = [];

  private point(p: Vector3, n: Vector3, c: RGB, glow: number, leaf?: [number, number]): number {
    this.twig.push(leaf?.[0] ?? 0, leaf?.[1] ?? 0, leaf ? 1 : 0, 1);
    this.pos.push(p.x, p.y, p.z);
    this.nor.push(n.x, n.y, n.z);
    this.col.push(...c, glow);
    return this.pos.length / 3 - 1;
  }

  /** A stem along `path`, `width(t)` thick. */
  stem(path: Vector3[], width: (t: number) => number, c: RGB, sides = 7): void {
    const start = this.pos.length / 3;
    const side = new Vector3();
    path.forEach((p, i) => {
      const dir = (path[i + 1] ?? p).clone().sub(path[i - 1] ?? p).normalize();
      side.set(1, 0, 0).addScaledVector(dir, -dir.x).normalize();
      const other = dir.clone().cross(side);
      const t = i / (path.length - 1);
      for (let k = 0; k <= sides; k++) {
        const a = (k / sides) * Math.PI * 2;
        const n = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(other, Math.sin(a));
        this.point(p.clone().addScaledVector(n, width(t)), n, c.map((v) => v * (0.7 + 0.4 * t)) as RGB, 0);
      }
    });
    const w = sides + 1;
    for (let i = 0; i < path.length - 1; i++)
      for (let k = 0; k < sides; k++) {
        const a = start + i * w + k;
        this.idx.push(a, a + 1, a + w, a + 1, a + w + 1, a + w);
      }
  }

  /** A leaf along `path`: folded down the middle, `width(t)` wide. */
  leaf(path: Vector3[], width: (t: number) => number, c: RGB, tip: RGB, glow = 0): void {
    const start = this.pos.length / 3;
    path.forEach((p, i) => {
      const dir = (path[i + 1] ?? p).clone().sub(path[i - 1] ?? p).normalize();
      const side = dir.clone().cross(UP);
      if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
      side.normalize();
      const n = side.clone().cross(dir).normalize();
      const t = i / (path.length - 1);
      const w = width(t);
      const col = c.map((v, k) => v + (tip[k] - v) * t) as RGB;
      for (const s of [-1, 0, 1]) this.point(p.clone().addScaledVector(side, s * w).addScaledVector(n, s ? w * 0.35 : 0), n.clone().addScaledVector(side, s * -0.45).normalize(), (s ? col : col.map((v) => v * 0.72)) as RGB, glow * t);
    });
    for (let i = 0; i < path.length - 1; i++)
      for (let k = 0; k < 2; k++) {
        const a = start + i * 3 + k;
        this.idx.push(a, a + 1, a + 3, a + 1, a + 4, a + 3);
      }
  }

  /** A part of a long leaf from p to q: the piece of quarter `k` between a and b, folded down the middle. */
  frond(p: Vector3, q: Vector3, side: Vector3, a: number, b: number, k: number, c: RGB): void {
    const [u, v] = [(k % 2) * 0.5, Math.floor(k / 2) * 0.5];
    const n = q.clone().sub(p).cross(side).normalize();
    if (n.y < 0) n.negate();
    const at: number[] = [];
    for (const [o, t] of [[p, a], [q, b]] as [Vector3, number][]) for (const s of [-1, 0, 1]) at.push(this.point(o.clone().addScaledVector(side, s).add(new Vector3(0, s ? -side.length() * 0.35 : 0, 0)), n.clone().addScaledVector(side, s * 0.5).normalize(), c, 0, [u + 0.008 + t * 0.484, v + 0.25 + s * 0.24]));
    for (const o of [0, 1]) this.idx.push(at[o], at[o + 3], at[o + 1], at[o + 1], at[o + 3], at[o + 4]);
  }

  /** A card with a twig on it (quarter `k` of the sheet), `along` and `across` from its middle; bent a little, so that it isn't flat. Light falls on it as on
   *  the crown as a whole: `out` is away from the middle of that. */
  card(at: Vector3, along: Vector3, across: Vector3, k: number, out: Vector3, c: RGB, bend = 0.25): void {
    const [u, v] = [(k % 2) * 0.5, Math.floor(k / 2) * 0.5];
    const n = along.clone().cross(across).normalize();
    const a: number[] = [];
    for (const i of [-1, 0, 1]) for (const j of [-1, 1]) {
      const p = at.clone().addScaledVector(along, i).addScaledVector(across, j).addScaledVector(n, (i ? -bend : bend) * along.length());
      a.push(this.point(p, out.clone().addScaledVector(p.clone().sub(at).normalize(), 0.35).normalize(), c, 0, [u + 0.25 + i * 0.245, v + 0.25 + j * 0.245]));
    }
    for (const o of [0, 2]) this.idx.push(a[o], a[o + 2], a[o + 1], a[o + 1], a[o + 2], a[o + 3]);
  }

  /** A lumpy ball of leaves or a fruit. */
  blob(at: Vector3, size: Vector3, c: RGB, r: Rand, lumps = 0.22, glow = 0, detail = 9): void {
    const start = this.pos.length / 3;
    const [w, h] = [detail + 3, detail];
    const wave = Array.from({ length: 5 }, () => ({ d: new Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(), f: 3 + 5 * r(), p: r() * 6 }));
    for (let j = 0; j <= h; j++)
      for (let i = 0; i <= w; i++) {
        const [a, b] = [(i / w) * Math.PI * 2, (j / h) * Math.PI];
        const n = new Vector3(Math.sin(b) * Math.cos(a), Math.cos(b), Math.sin(b) * Math.sin(a));
        let k = 1;
        for (const v of wave) k += (lumps / 2.2) * Math.sin(n.dot(v.d) * v.f + v.p);
        const p = n.clone().multiply(size).multiplyScalar(k).add(at);
        this.point(p, n.clone().divide(size).normalize(), c.map((v) => v * (0.62 + 0.3 * (n.y * 0.5 + 0.5) + 0.5 * (k - 1) + 0.08)) as RGB, glow);
      }
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const a = start + j * (w + 1) + i;
        this.idx.push(a, a + 1, a + w + 1, a + 1, a + w + 2, a + w + 1);
      }
  }

  /** A shape turned about an upright axis: `profile` gives [radius, height] from the bottom rim over the top. */
  turned(at: Vector3, profile: [number, number][], colour: (t: number) => RGB, glow: (t: number) => number, sides = 14, wavy = 0, r: Rand = () => 0.5): void {
    const start = this.pos.length / 3;
    const [k1, k2] = [r() * 6, 3 + Math.floor(r() * 3)];
    profile.forEach(([rad, y], j) => {
      const [a, b] = [profile[Math.max(0, j - 1)], profile[Math.min(profile.length - 1, j + 1)]];
      const [dr, dy] = [b[0] - a[0], b[1] - a[1]];
      const t = j / (profile.length - 1);
      for (let i = 0; i <= sides; i++) {
        const q = (i / sides) * Math.PI * 2;
        const wob = 1 + wavy * Math.sin(q * k2 + k1);
        const n = new Vector3(Math.cos(q) * dy, -dr, Math.sin(q) * dy).normalize();
        this.point(new Vector3(Math.cos(q) * rad * wob, y + wavy * rad * 0.5 * Math.sin(q * k2 + k1), Math.sin(q) * rad * wob).add(at), n, colour(t), glow(t));
      }
    });
    const w = sides + 1;
    for (let j = 0; j < profile.length - 1; j++)
      for (let i = 0; i < sides; i++) {
        const a = start + j * w + i;
        this.idx.push(a, a + 1, a + w, a + 1, a + w + 1, a + w);
      }
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute('aColor', new BufferAttribute(new Float32Array(this.col), 4));
    g.setAttribute('aLeaf', new BufferAttribute(new Uint8Array(this.twig.map((v) => Math.round(v * 255))), 4, true));
    g.setIndex(this.idx);
    return g;
  }
}

/** Bent line from `from`, leaving at `out` (sideways) and `rise`, drooping by `sag`. */
function arc(from: Vector3, angle: number, out: number, rise: number, sag: number, n = 7): Vector3[] {
  return Array.from({ length: n }, (_, i) => {
    const t = i / (n - 1);
    return new Vector3(from.x + Math.cos(angle) * out * t, from.y + rise * t - sag * t * t, from.z + Math.sin(angle) * out * t);
  });
}

export type PlantKind = 'leafy' | 'fir' | 'pine' | 'cypress' | 'date' | 'crown' | 'umbrella' | 'palm' | 'spire' | 'fern' | 'bulbs' | 'cups' | 'coil';
export const TALL: PlantKind[] = ['crown', 'umbrella', 'palm', 'spire', 'coil'];
export const LOW: PlantKind[] = ['fern', 'bulbs', 'cups'];

export interface PlantColours {
  leaf: RGB;
  /** new growth, caps and fruit */
  accent: RGB;
  bark: RGB;
  /** do parts of it light up at night? */
  glow: number;
}

/** One kind of plant, standing at the origin; sizes in metres. The same random numbers give the same plant. */
export function plantShape(kind: PlantKind, c: PlantColours, r: Rand): BufferGeometry {
  const s = new Shape();
  const lerp = (a: RGB, b: RGB, t: number): RGB => a.map((v, i) => v + (b[i] - v) * t) as RGB;
  const lean = r() * 6.3;
  const trunk = (h: number, bend: number, n = 7): Vector3[] =>
    Array.from({ length: n }, (_, i) => {
      const t = i / (n - 1);
      return new Vector3(Math.cos(lean) * bend * t * t, h * t - 0.3 * (1 - t), Math.sin(lean) * bend * t * t);
    });
  const dirs = (): Vector3 => new Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize();
  if (kind === 'leafy' || kind === 'pine' || kind === 'cypress') {
    // branches that fork, and twigs of leaves all over the outside of the crown
    const h = kind === 'pine' ? 11 + 3 * r() : 9 + 3 * r();
    const path = trunk(h * (kind === 'pine' ? 0.85 : 0.72), 0.5 * r());
    const fat = h * 0.02 * (0.9 + 0.4 * r());
    s.stem(path, (t) => fat * (1.5 - 1.05 * t) * (t < 0.05 ? 1.5 : 1), c.bark, 8);
    const lobes: { at: Vector3; size: Vector3 }[] = [];
    if (kind === 'cypress') for (let i = 0; i < 5; i++) lobes.push({ at: new Vector3(0, h * (0.2 + 0.16 * i), 0), size: new Vector3(1, 1.5, 1).multiplyScalar(h * (0.115 - 0.017 * i)) });
    else {
      const n = kind === 'pine' ? 6 : 7;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 6.283 + r() * 0.8;
        const from = path[kind === 'pine' ? 5 : 2 + (i % 4)];
        const out = h * (0.2 + 0.1 * r());
        const branch = arc(from, a, out, kind === 'pine' ? h * 0.12 : h * (0.14 + 0.1 * r()), 0, 5);
        s.stem(branch, (t) => fat * 0.55 * (1 - 0.7 * t), c.bark, 5);
        for (const side of [-0.7, 0.7]) s.stem(arc(branch[2], a + side, out * 0.5, h * 0.08, 0, 3), (t) => fat * 0.25 * (1 - 0.6 * t), c.bark, 4);
        const size = h * (0.15 + 0.05 * r());
        lobes.push({ at: branch[4], size: new Vector3(size, size * (kind === 'pine' ? 0.42 : 0.8), size) });
      }
      const top = h * 0.2;
      lobes.push({ at: path[6].clone().add(new Vector3(0, kind === 'pine' ? h * 0.08 : top * 0.35, 0)), size: new Vector3(top, top * (kind === 'pine' ? 0.4 : 0.95), top) });
    }
    const mid = lobes.reduce((a, l) => a.addScaledVector(l.at, 1 / lobes.length), new Vector3());
    const [low, high] = [Math.min(...lobes.map((l) => l.at.y - l.size.y)), Math.max(...lobes.map((l) => l.at.y + l.size.y))];
    const cards = kind === 'cypress' ? 26 : 23;
    for (const l of lobes) for (let i = 0; i < cards; i++) {
      const d = dirs();
      if (d.y < -0.45) d.y *= -0.6;
      const inner = i < 5 ? 0.45 : 0.86 + 0.16 * r();
      const p = l.at.clone().add(d.clone().multiply(l.size).multiplyScalar(inner));
      const out = p.clone().sub(mid).normalize().multiplyScalar(0.8).add(d).add(new Vector3(0, 0.35, 0)).normalize();
      // lie more or less on the crown, turned any way
      const flat = d.clone().addScaledVector(dirs(), 0.75).normalize();
      const along = dirs().cross(flat).normalize();
      const size = l.size.x * (0.5 + 0.2 * r()) * (kind === 'cypress' ? 1.05 : 1);
      const k = 0.5 + 0.55 * ((p.y - low) / (high - low)) - (i < 5 ? 0.22 : 0) + 0.18 * (r() - 0.5);
      s.card(p, along.clone().multiplyScalar(size), flat.cross(along).normalize().multiplyScalar(size), kind === 'leafy' ? LEAF.broad[r() < 0.5 ? 0 : 1] : LEAF.fir, out, lerp(c.leaf, c.accent, 0.3 * r()).map((v) => v * k * 1.5) as RGB);
    }
  } else if (kind === 'fir') {
    const h = 10 + 5 * r();
    s.stem(trunk(h, 0, 6), (t) => h * 0.018 * (1.3 - 1.2 * t), c.bark, 7);
    const rings = 13;
    for (let i = 0; i < rings; i++) {
      const t = i / rings;
      const [y, long] = [h * (0.13 + 0.85 * t), h * 0.25 * (1 - t) ** 0.8 + 0.25];
      const n = 7 - Math.floor(t * 3);
      for (let j = 0; j < n; j++) {
        const a = ((j + r() * 0.5) / n) * 6.283 + i;
        const out = new Vector3(Math.cos(a), -0.28 - 0.2 * r(), Math.sin(a)).normalize();
        const side = new Vector3(-Math.sin(a), 0.1 * (r() - 0.5), Math.cos(a));
        const k = 0.75 + 0.6 * t + 0.2 * (r() - 0.5);
        s.card(new Vector3(0, y, 0).addScaledVector(out, long * 0.5), out.clone().multiplyScalar(long * 0.56), side.multiplyScalar(long * 0.42), LEAF.fir, new Vector3(out.x, 0.7, out.z).normalize(), c.leaf.map((v) => v * k) as RGB, 0.1);
      }
    }
  } else if (kind === 'date') {
    const h = 7 + 4 * r();
    const path = trunk(h, h * 0.1 * r(), 14);
    // the stubs of old leaves make its trunk rough
    s.stem(path, (t) => h * 0.021 * (1.25 - 0.35 * t) * (Math.round(t * 13) % 2 ? 1.12 : 0.94), c.bark, 9);
    const n = 24;
    for (let i = 0; i < n; i++) {
      const a = i * 2.39996 + r() * 0.3;
      const up = 1.05 - 1.5 * (i / n) + 0.15 * r();
      const long = 3 + 0.8 * r();
      const leafs = arc(path[13], a, long * Math.cos(up * 0.8), long * Math.sin(up) * 0.9 + 0.5, long * 0.62, 4);
      const side = new Vector3(-Math.sin(a), 0, Math.cos(a));
      // three cards make one long frond that bends down
      for (let k = 0; k < 3; k++) {
        const [p, q] = [leafs[k], leafs[k + 1]];
        const wide = 0.62 * (1 - 0.18 * k);
        s.frond(p, q, side.clone().multiplyScalar(wide), k / 3, (k + 1) / 3, LEAF.frond, lerp(c.leaf, c.accent, 0.4 * (i / n)).map((v) => v * (1.15 - 0.4 * (i / n))) as RGB);
      }
    }
  } else if (kind === 'crown') {
    const h = 5 + 4 * r();
    const path = trunk(h, 0.8 * r());
    const fat = h * (0.03 + 0.02 * r());
    s.stem(path, (t) => fat * (1.7 - 1.1 * t) * (t < 0.08 ? 1.35 : 1), c.bark);
    const n = 4 + Math.floor(r() * 3);
    const flat = 0.45 + 0.4 * r();
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.283 + r();
      const from = path[3 + (i % 3)];
      const out = h * (0.18 + 0.2 * r());
      const branch = arc(from, a, out, h * (0.2 + 0.12 * r()), -h * 0.05, 5);
      s.stem(branch, (t) => fat * 0.6 * (1 - 0.6 * t), c.bark, 5);
      const size = h * (0.15 + 0.08 * r());
      s.blob(branch[4], new Vector3(size, size * flat, size), lerp(c.leaf, c.accent, 0.35 * r()), r);
    }
    const top = h * 0.24;
    s.blob(path[6].clone().add(new Vector3(0, top * 0.3, 0)), new Vector3(top, top * flat, top), c.leaf, r);
  } else if (kind === 'umbrella') {
    const h = 4 + 5 * r();
    const path = trunk(h, 0.6 * r());
    const fat = h * 0.03;
    s.stem(path, (t) => fat * (1.8 - 1.2 * t + 0.6 * t ** 6), lerp(c.bark, c.accent, 0.15));
    const caps = 1 + Math.floor(r() * 2.5);
    for (let i = 0; i < caps; i++) {
      const rad = h * (0.42 - 0.12 * i) * (0.8 + 0.4 * r());
      const at = path[6 - i].clone().add(new Vector3(0, -i * h * 0.08, 0));
      const tall = rad * (0.25 + 0.3 * r());
      s.turned(
        at,
        [[fat, 0], [rad * 0.55, -tall * 0.12], [rad, -tall * 0.35], [rad * 1.01, -tall * 0.25], [rad * 0.82, tall * 0.25], [rad * 0.45, tall * 0.55], [0.01, tall * 0.68]],
        (t) => (t < 0.4 ? lerp(c.accent, [0, 0, 0], 0.35) : lerp(c.leaf, c.accent, (t - 0.4) * 0.8)),
        (t) => (t < 0.4 ? c.glow * 0.7 : 0),
        18, 0.05, r,
      );
    }
  } else if (kind === 'palm') {
    const h = 4 + 4 * r();
    const path = trunk(h, h * 0.3 * r(), 9);
    const fat = h * 0.028;
    s.stem(path, (t) => fat * (1.6 - 0.8 * t), c.bark);
    const n = 9 + Math.floor(r() * 5);
    const wide = 0.05 + 0.05 * r();
    for (let i = 0; i < n; i++) {
      const long = h * (0.42 + 0.14 * r());
      const leaf = arc(path[8], (i / n) * 6.283 + r() * 0.4, long, long * (0.3 + 0.5 * r()), long * (0.7 + 0.5 * r()), 8);
      s.leaf(leaf, (t) => long * wide * Math.sin(Math.PI * Math.min(1, 0.12 + 0.88 * t)) ** 0.7 + 0.004, c.leaf, lerp(c.leaf, c.accent, 0.5));
    }
    for (let i = 0; i < 4; i++) s.blob(path[8].clone().add(new Vector3((r() - 0.5) * 0.5, -0.2 * r() - 0.1, (r() - 0.5) * 0.5)), new Vector3(0.17, 0.2, 0.17), c.accent, r, 0.05, c.glow, 6);
  } else if (kind === 'spire') {
    const h = 6 + 6 * r();
    s.stem(trunk(h * 0.5, 0, 4), (t) => h * 0.022 * (1.4 - 0.6 * t), c.bark);
    const n = 5 + Math.floor(r() * 3);
    const wide = h * (0.17 + 0.07 * r());
    for (let i = 0; i < n; i++) {
      const t = i / n;
      const rad = wide * (1 - t) ** 0.85 + 0.12;
      const tall = (h / n) * 1.55;
      s.turned(new Vector3(0, h * (0.14 + 0.82 * t), 0), [[0.05, tall * 0.12], [rad, 0], [rad * 0.62, tall * 0.3], [rad * 0.28, tall * 0.65], [0.01, tall]], (k) => lerp(lerp(c.leaf, [0, 0, 0], 0.4), lerp(c.leaf, c.accent, t * 0.5), Math.min(1, k * 2)), () => 0, 11, 0.09, r);
    }
  } else if (kind === 'coil') {
    // a tall stem that curls over at the tip, with leaves on the way up
    const h = 4 + 4 * r();
    const curl = h * (0.14 + 0.07 * r());
    const path: Vector3[] = [];
    const [cx, sx] = [Math.cos(lean), Math.sin(lean)];
    for (let i = 0; i < 9; i++) path.push(new Vector3(cx * curl * 0.4 * (i / 8) ** 2, h * (i / 8) - 0.3 * (1 - i / 8), sx * curl * 0.4 * (i / 8) ** 2));
    const top = path[8];
    for (let i = 1; i < 20; i++) {
      const a = Math.PI - i * 0.42;
      const q = curl * (1 - i / 24);
      const u = curl + Math.cos(a) * q;
      path.push(new Vector3(top.x + cx * u, top.y + Math.sin(a) * q, top.z + sx * u));
    }
    s.stem(path, (t) => h * 0.035 * (1 - 0.82 * t), lerp(c.leaf, c.bark, 0.5));
    for (let i = 1; i < 8; i++)
      for (const a of [0, 2.1, 4.2]) {
        const long = h * 0.14 * (1.3 - i / 9);
        s.leaf(arc(path[i], a + i * 0.7, long, long * 0.6, long * 0.5, 5), (t) => long * 0.22 * Math.sin(Math.PI * (0.1 + 0.9 * t)) + 0.004, c.leaf, c.accent);
      }
    s.blob(path[path.length - 1], new Vector3(1, 1, 1).multiplyScalar(curl * 0.3), c.accent, r, 0.08, c.glow, 8);
  } else if (kind === 'fern') {
    const n = 8 + Math.floor(r() * 6);
    const long = 0.7 + 0.6 * r();
    const wide = 0.05 + 0.08 * r();
    for (let i = 0; i < n; i++) {
      const l = long * (0.7 + 0.5 * r());
      s.leaf(arc(new Vector3(0, -0.05, 0), (i / n) * 6.283 + r() * 0.5, l, l * (0.8 + 0.6 * r()), l * (0.7 + 0.6 * r()), 6), (t) => l * wide * Math.sin(Math.PI * (0.12 + 0.88 * t)) + 0.003, lerp(c.leaf, [0, 0, 0], 0.25), lerp(c.leaf, c.accent, 0.4), c.glow * 0.25);
    }
  } else if (kind === 'bulbs') {
    const n = 5 + Math.floor(r() * 5);
    for (let i = 0; i < n; i++) {
      const h = 0.35 + 0.8 * r();
      const path = arc(new Vector3((r() - 0.5) * 0.3, -0.05, (r() - 0.5) * 0.3), r() * 6.3, 0.35 * r() + 0.05, h, h * 0.12, 5);
      s.stem(path, (t) => 0.02 * (1.4 - 0.7 * t), lerp(c.leaf, c.bark, 0.3), 5);
      const q = 0.06 + 0.07 * r();
      s.blob(path[4], new Vector3(q, q * 1.35, q), c.accent, r, 0.05, c.glow, 7);
    }
  } else {
    const n = 4 + Math.floor(r() * 4);
    for (let i = 0; i < n; i++) {
      const h = 0.25 + 0.5 * r();
      const w = 0.12 + 0.16 * r();
      const at = new Vector3((r() - 0.5) * 0.9, -0.05, (r() - 0.5) * 0.9);
      s.turned(at, [[w * 0.25, 0], [w * 0.3, h * 0.4], [w * 0.7, h * 0.8], [w, h], [w * 0.9, h * 0.97], [w * 0.5, h * 0.72], [0.01, h * 0.6]], (t) => lerp(lerp(c.leaf, [0, 0, 0], 0.2), c.accent, t), (t) => c.glow * Math.max(0, t - 0.5) * 1.6, 10, 0.07, r);
    }
  }
  return s.build();
}
