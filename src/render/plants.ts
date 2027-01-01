import { BufferAttribute, BufferGeometry, Color, DoubleSide, Euler, InstancedBufferAttribute, InstancedBufferGeometry, Matrix4, Mesh, Quaternion, Vector3, type IUniform, type Scene, type ShaderMaterial, type Texture, type WebGLRenderer } from 'three';
import type { RGB } from '../data/ground';
import { mulberry32 } from '../gen/rng';
import { compact, Herd, type Member } from './herd';
import { Impostors, SIDES } from './impostors';
import { LOW, plantShape, TALL, type PlantColours, type PlantKind } from './plantShapes';
import type { Sight } from './sight';
import { CARD_V, GRASS_V, PLANT_F, PLANT_V } from './surfaceShaders';
import type { HeightField } from './terrain';

/** What grows where. */
export interface Garden {
  seed: number;
  /** the ground of this place */
  field: HeightField;
  sea: number | null;
  /** height above which snow lies, m */
  snow: number;
  /** 0..1 how much grows */
  life: number;
  green: RGB;
  /** plants that look like Earth's */
  homely: boolean;
  /** where the trees of a real place stand, by squares of 22 m; nothing else grows there then */
  trees?: (cx: number, cz: number) => [number, number][];
  /** the trees stand on open land */
  wild?: boolean;
  /** may ferns and bushes stand here; anywhere if left out */
  bush?: (x: number, z: number) => boolean;
  /** which two kinds those are, and the share of the second */
  kinds?: [PlantKind, PlantKind, number];
  /** the map of a real place: grass grows where that is green */
  plan?: Texture;
  /** 0..1: how much of it grows at this spot */
  grow?: (x: number, z: number) => number;
  /** may something stand here: not on streets, in houses or in water */
  free?: (x: number, z: number) => boolean;
}

interface Plant extends Member {
  v: number;
  /** left out when less than this grows */
  keep: number;
  y: number;
  r: number;
}

interface Layer {
  cell: number;
  reach: number;
  max: number;
  perCell: number;
  tall: boolean;
  herds: Herd[];
  cells: Map<string, Plant[]>;
  at: string;
}

const GRASS = 20000;
/** side of the patch of grass that goes with you, m */
const GRASS_PATCH = 64;
/** It lies in this many by this many pieces, of which only those in view are drawn. */
const PIECES = 4;
/** Beyond this, m, a tall plant is a picture of itself. */
const CARDS_FROM = 80;

const hue = (h: number, s: number, l: number): RGB => {
  const c = new Color().setHSL(((h % 1) + 1) % 1, s, l);
  return [c.r, c.g, c.b];
};

/** Colours that suit this world's green: leaves near it, and one bright colour of its own. */
export function plantColours(green: RGB, seed: number, homely: boolean): PlantColours[] {
  const r = mulberry32(seed ^ 0x51ab7e);
  const hsl = { h: 0, s: 0, l: 0 };
  new Color(...green).getHSL(hsl);
  const accent = r();
  const glows = !homely && r() < 0.85;
  // one tall and one low kind go their own way; the others share the green of the ground
  const odd = [r() < 0.5 ? 0 : 1, r() < 0.5 ? 2 : 3];
  return Array.from({ length: 4 }, (_, i) => {
    const shift = (r() - 0.5) * (homely ? 0.05 : 0.14);
    const strange = !homely && odd.includes(i);
    return {
      leaf: strange ? hue(accent + 0.35 + 0.3 * r(), 0.5 + 0.2 * r(), 0.24 + 0.14 * r()) : hue(hsl.h + shift, Math.min(0.75, hsl.s * (0.8 + 0.4 * r())), 0.17 + 0.13 * r()),
      accent: homely ? hue(i > 1 ? 0.12 + 0.75 * r() : hsl.h - 0.05, 0.5, 0.38) : hue(accent + 0.12 * (r() - 0.5), 0.7, 0.42 + 0.12 * r()),
      bark: homely ? hue(0.07, 0.3, 0.2 + 0.07 * r()) : hue(accent + 0.5 * r(), 0.22, 0.16 + 0.16 * r()),
      glow: glows ? 1 : 0,
    };
  });
}

/** Which plants a world has: two tall kinds and two low ones. */
export function plantKinds(seed: number, homely: boolean): PlantKind[] {
  if (homely) return ['leafy', 'fir', 'fern', 'fern'];
  const r = mulberry32(seed ^ 0x2c9277b5);
  const pick = (from: PlantKind[]): PlantKind[] => {
    const a = Math.floor(r() * from.length);
    const b = (a + 1 + Math.floor(r() * (from.length - 1))) % from.length;
    return [from[a], from[b]];
  };
  return [...pick(TALL), ...pick(LOW)];
}

/** The plants and grass around you. All of it is invented. */
export class Plants {
  /** stems you can bump into */
  near: { x: number; y: number; z: number; r: number }[] = [];
  private readonly layers: Layer[];
  private readonly grass: Mesh<InstancedBufferGeometry>[];
  private cards: Impostors | null = null;
  private growth = 1;

  constructor(
    private readonly g: Garden,
    scene: Scene,
    renderer: WebGLRenderer,
    uniforms: Record<string, IUniform>,
    material: (v: string, f: string, extra: object) => ShaderMaterial,
  ) {
    const colours = plantColours(g.green, g.seed, g.homely);
    const kinds = plantKinds(g.seed, g.homely);
    if (g.kinds) [kinds[0], kinds[1]] = g.kinds;
    const r = mulberry32(g.seed ^ 0x77aa11);
    const home = g.homely ? { HOMELY: '' } : {};
    const layer = (tall: boolean, cell: number, reach: number, max: number, perCell: number): Layer => {
      const m = material(PLANT_V, PLANT_F, { side: DoubleSide, defines: { LEAVES: '', ...home }, uniforms: { ...uniforms, uReach: { value: cell * reach }, uSwing: { value: tall ? 0.0011 : 0.022 } } });
      const shapes: BufferGeometry[] = [];
      // two different plants of each kind, so that a forest is not one tree over and over
      for (let i = tall ? 0 : 2; i < (tall ? 2 : 4); i++) for (let v = 0; v < 2; v++) shapes.push(plantShape(kinds[i], colours[i], r));
      let card: ShaderMaterial | null = null;
      if (tall) {
        this.cards = new Impostors(renderer, shapes);
        card = material(CARD_V, PLANT_F, { side: DoubleSide, defines: { CARD: '', ...home, SIDES: SIDES.toFixed(1) }, uniforms: { ...m.uniforms, uSheet: { value: this.cards.colour }, uFacing: { value: this.cards.facing } } });
      }
      const herds = shapes.map((g, k) => new Herd(compact(g), m, max, card && { shape: this.cards!.card(k), material: card, from: CARDS_FROM }, scene));
      return { cell, reach, max, perCell, tall, herds, cells: new Map(), at: '' };
    };
    this.layers = g.trees ? [layer(true, 22, 14, 1100, 0), ...(g.wild ? [layer(false, 7, 9, 700, 5)] : [])] : [layer(true, 22, 14, 420, 3.6), layer(false, 7, 9, 700, 5)];
    const lawn = material(GRASS_V, PLANT_F, g.plan ? { side: DoubleSide, defines: { PARK: '' }, uniforms: { ...uniforms, uPlan: { value: g.plan } } } : { side: DoubleSide, defines: g.wild ? { LIVE: '' } : {} });
    this.grass = this.tufts().map((g) => {
      const m = new Mesh(g, lawn);
      m.frustumCulled = false; // see sort()
      m.layers.set(1); // throws no shadow
      scene.add(m);
      return m;
    });
  }

  private tufts(): InstancedBufferGeometry[] {
    const r = mulberry32(5);
    const [pos, idx]: [number[], number[]] = [[], []];
    for (let b = 0; b < 5; b++) {
      // position: across the blade, along it, and which way it leans
      const start = pos.length / 3;
      const a = b * 1.257 + r();
      for (let i = 0; i < 3; i++) for (const s of i < 2 ? [-1, 1] : [0]) pos.push(s, i / 2, a);
      idx.push(start, start + 1, start + 2, start + 1, start + 3, start + 2, start + 2, start + 3, start + 4);
    }
    const blades = new BufferAttribute(new Float32Array(pos), 3);
    const n = GRASS / PIECES ** 2;
    const piece = GRASS_PATCH / PIECES;
    return Array.from({ length: PIECES ** 2 }, (_, k) => {
      const g = new InstancedBufferGeometry();
      g.setAttribute('position', blades);
      g.setIndex(idx);
      // where each tuft stands on the patch, and two numbers of its own; 65,536 steps are plenty
      const seed = new Uint16Array(n * 4);
      const corner = [k % PIECES, Math.floor(k / PIECES)];
      for (let i = 0; i < seed.length; i++) seed[i] = Math.floor((i % 4 < 2 ? ((corner[i % 4] + r()) * piece) / GRASS_PATCH : r()) * 65535);
      g.setAttribute('aSeed', new InstancedBufferAttribute(seed, 4, true));
      g.instanceCount = n;
      return g;
    });
  }

  private fill(l: Layer, cx: number, cz: number): Plant[] {
    const key = `${cx},${cz}`;
    const had = l.cells.get(key);
    if (had) return had;
    const { field: f, sea, snow, life, seed } = this.g;
    const list: Plant[] = [];
    l.cells.set(key, list);
    const r = mulberry32((Math.imul(cx, 83492791) ^ Math.imul(cz, 29765729) ^ seed ^ (l.tall ? 0x5bd1e995 : 0)) >>> 0);
    if (this.g.trees && (l.tall || !this.g.wild)) {
      for (const [x, z] of this.g.trees(cx, cz)) {
        const y = f.height(x, z);
        if (sea !== null && y < sea + 1) continue;
        const k = 0.5 + 0.35 * r();
        const m = new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(0, r() * 6.283, 0)), new Vector3(k, k * (0.85 + 0.3 * r()), k));
        list.push({ v: (r() < 1 - (this.g.kinds?.[2] ?? 0.05) ? 0 : 2) + (r() < 0.5 ? 0 : 1), m, tint: r(), keep: 0.9 * r(), x, y, z, r: 0.42 * k, top: y + 14 * k, wide: 6 * k });
      }
      return list;
    }
    // woods and clearings
    const wood = f.noise((cx * l.cell) / 210 + 9.3, (cz * l.cell) / 210 - 4.1);
    const patch = l.tall ? Math.max(0.05, 0.25 + 1.6 * wood) : 0.45 + 0.8 * f.noise((cx * l.cell) / 40, (cz * l.cell) / 40 + 7);
    const n = Math.floor(l.perCell * life * (this.g.grow?.((cx + 0.5) * l.cell, (cz + 0.5) * l.cell) ?? 1) * Math.max(0, patch) + r());
    const region = f.noise((cx * l.cell) / 420 - 2.7, (cz * l.cell) / 420 + 6.6);
    for (let i = 0; i < n; i++) {
      const [x, z] = [(cx + r()) * l.cell, (cz + r()) * l.cell];
      const [q, turn, size, tint, shape] = [r(), r(), r(), r(), r()];
      const y = f.height(x, z);
      if (sea !== null && y < sea + (l.tall ? 3 : 2)) continue;
      if (this.g.free && !this.g.free(x, z)) continue;
      if (!l.tall && this.g.bush && !this.g.bush(x, z)) continue;
      if (y > snow * (0.55 + 0.2 * q)) continue;
      if (f.slope(x, z, 1.5) > (l.tall ? 0.45 : 0.6)) continue;
      const v = (q < 0.5 + 0.9 * region ? 0 : 2) + (shape < 0.5 ? 0 : 1);
      const k = 0.6 + 0.8 * size * size;
      const m = new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler((r() - 0.5) * 0.12, turn * 6.283, (r() - 0.5) * 0.12)), new Vector3(k, k * (0.85 + 0.3 * r()), k));
      list.push({ v, m, tint, keep: r(), x, y, z, r: 0.42 * k, top: y + (l.tall ? 14 : 3) * k, wide: (l.tall ? 6 : 2) * k });
    }
    return list;
  }

  /** The land or its map has changed: everything is planted again. */
  again(): void {
    for (const l of this.layers) {
      l.at = '';
      l.cells.clear();
    }
  }

  private open: { x: number; z: number; dx: number; dz: number } | null = null;
  /** Keep tall plants out of the view from here toward (dx, dz); null: let them stand. */
  clearView(view: { x: number; z: number; dx: number; dz: number } | null): void {
    if (view === this.open) return;
    this.open = view;
    for (const l of this.layers) if (l.tall) l.at = '';
  }
  private inTheWay(p: { x: number; z: number }): boolean {
    const o = this.open;
    if (!o) return false;
    const [x, z] = [p.x - o.x, p.z - o.z];
    const ahead = x * o.dx + z * o.dz;
    return ahead > -3 && ahead < 140 && Math.abs(x * o.dz - z * o.dx) < 5 + ahead * 0.45;
  }

  /** Follow the walker. True when what stands around them changed. */
  update(x: number, z: number): boolean {
    let changed = false;
    for (const l of this.layers) {
      const [cx, cz] = [Math.floor(x / l.cell), Math.floor(z / l.cell)];
      const key = `${cx},${cz}`;
      if (key === l.at) continue;
      l.at = key;
      changed = true;
      for (const h of l.herds) h.clear();
      if (l.tall) this.near = [];
      for (let i = -l.reach; i <= l.reach; i++)
        for (let j = -l.reach; j <= l.reach; j++) {
          if (i * i + j * j > (l.reach + 0.5) ** 2) continue;
          for (const p of this.fill(l, cx + i, cz + j)) {
            if (p.keep > this.growth || (l.tall && this.inTheWay(p)) || !l.herds[p.v].add(p)) continue;
            if (l.tall && Math.abs(i) < 2 && Math.abs(j) < 2) this.near.push(p);
          }
        }
      if (l.cells.size > 3000)
        for (const k of l.cells.keys()) {
          const [a, b] = k.split(',').map(Number);
          if (Math.max(Math.abs(a - cx), Math.abs(b - cz)) > l.reach + 2) l.cells.delete(k);
        }
    }
    return changed;
  }

  /** Draw only what this view can see. `hidden`: is something behind a hill? */
  sort(sight: Sight, eye: { x: number; z: number }, hidden: ((m: Member) => boolean) | null, again: boolean): void {
    for (const l of this.layers) for (const h of l.herds) h.sort(sight, eye, l.tall ? hidden : null, again);
    // each piece of the lawn lies wherever a copy of it comes nearest to you; near the edge that can be on two sides
    const piece = GRASS_PATCH / PIECES;
    const reach = piece * 0.71 + 1;
    this.grass.forEach((m, k) => {
      const wrap = (at: number, eyeAt: number): number => at - GRASS_PATCH * Math.round((at - eyeAt) / GRASS_PATCH);
      const x = wrap(((k % PIECES) + 0.5) * piece, eye.x);
      const z = wrap((Math.floor(k / PIECES) + 0.5) * piece, eye.z);
      let seen = false;
      for (let i = -1; i <= 1 && !seen; i++)
        for (let j = -1; j <= 1 && !seen; j++) {
          const [a, b] = [x + i * GRASS_PATCH, z + j * GRASS_PATCH];
          seen = Math.hypot(a - eye.x, b - eye.z) < 31 + reach && !sight.aside(a, b, reach);
        }
      m.visible = this.shown && seen;
    });
  }

  /** While the picture of shadows is drawn, also what stands behind you counts. */
  set shadows(on: boolean) {
    for (const l of this.layers) for (const h of l.herds) h.shadows = on;
  }

  private shown = true;
  get visible(): boolean {
    return this.shown;
  }
  set visible(on: boolean) {
    this.shown = on;
    for (const m of this.grass) m.visible = on;
    for (const l of this.layers) for (const h of l.herds) h.visible = on;
  }

  /** Fewer plants and less grass for slow machines; `k` 0..1. */
  thin(k: number): void {
    if (k === this.growth) return;
    this.growth = k;
    for (const m of this.grass) m.geometry.instanceCount = Math.round((GRASS / PIECES ** 2) * k);
    for (const l of this.layers) l.at = '';
  }

  dispose(): void {
    for (const l of this.layers) for (const h of l.herds) h.dispose();
    for (const m of this.grass) m.geometry.dispose();
    this.cards?.dispose();
  }
}
