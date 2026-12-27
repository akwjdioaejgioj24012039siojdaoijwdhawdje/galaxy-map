import { BufferAttribute, BufferGeometry, Color, DoubleSide, Euler, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3, type IUniform, type Scene, type ShaderMaterial } from 'three';
import type { RGB } from '../data/ground';
import { mulberry32 } from '../gen/rng';
import { LOW, plantShape, TALL, type PlantColours, type PlantKind } from './plantShapes';
import { GRASS_V, PLANT_F, PLANT_V } from './surfaceShaders';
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
}

interface Plant {
  v: number;
  m: Matrix4;
  tint: number;
  /** left out when less than this grows */
  keep: number;
  x: number;
  y: number;
  z: number;
  r: number;
}

interface Layer {
  cell: number;
  reach: number;
  max: number;
  perCell: number;
  tall: boolean;
  meshes: InstancedMesh[];
  cells: Map<string, Plant[]>;
  at: string;
}

const GRASS = 20000;
/** side of the patch of grass that goes with you, m */
const GRASS_PATCH = 64;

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
  if (homely) return ['crown', 'spire', 'fern', 'fern'];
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
  private readonly grass: Mesh;
  private growth = 1;

  constructor(
    private readonly g: Garden,
    scene: Scene,
    uniforms: Record<string, IUniform>,
    material: (v: string, f: string, extra: object) => ShaderMaterial,
  ) {
    const colours = plantColours(g.green, g.seed, g.homely);
    const kinds = plantKinds(g.seed, g.homely);
    const r = mulberry32(g.seed ^ 0x77aa11);
    const layer = (tall: boolean, cell: number, reach: number, max: number, perCell: number): Layer => {
      const m = material(PLANT_V, PLANT_F, { side: DoubleSide, uniforms: { ...uniforms, uReach: { value: cell * reach }, uSwing: { value: tall ? 0.0011 : 0.022 } } });
      const meshes: InstancedMesh[] = [];
      // two different plants of each kind, so that a forest is not one tree over and over
      for (let i = tall ? 0 : 2; i < (tall ? 2 : 4); i++)
        for (let v = 0; v < 2; v++) {
          const mesh = new InstancedMesh(plantShape(kinds[i], colours[i], r), m, max);
          mesh.geometry.setAttribute('aTint', new InstancedBufferAttribute(new Float32Array(max), 1));
          mesh.frustumCulled = false;
          mesh.count = 0;
          meshes.push(mesh);
          scene.add(mesh);
        }
      return { cell, reach, max, perCell, tall, meshes, cells: new Map(), at: '' };
    };
    this.layers = [layer(true, 22, 14, 420, 3.6), layer(false, 7, 9, 700, 5)];
    this.grass = new Mesh(this.tufts(GRASS), material(GRASS_V, PLANT_F, { side: DoubleSide }));
    this.grass.frustumCulled = false;
    this.grass.layers.set(1); // throws no shadow
    scene.add(this.grass);
  }

  private tufts(n: number): InstancedBufferGeometry {
    const g = new InstancedBufferGeometry();
    const r = mulberry32(5);
    const [pos, idx]: [number[], number[]] = [[], []];
    for (let b = 0; b < 5; b++) {
      // position: across the blade, along it, and which way it leans
      const start = pos.length / 3;
      const a = b * 1.257 + r();
      for (let i = 0; i < 3; i++) for (const s of i < 2 ? [-1, 1] : [0]) pos.push(s, i / 2, a);
      idx.push(start, start + 1, start + 2, start + 1, start + 3, start + 2, start + 2, start + 3, start + 4);
    }
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.setIndex(idx);
    const seed = new Float32Array(n * 4);
    for (let i = 0; i < seed.length; i++) seed[i] = r() * (i % 4 < 2 ? GRASS_PATCH : 1);
    g.setAttribute('aSeed', new InstancedBufferAttribute(seed, 4));
    g.instanceCount = n;
    return g;
  }

  private fill(l: Layer, cx: number, cz: number): Plant[] {
    const key = `${cx},${cz}`;
    const had = l.cells.get(key);
    if (had) return had;
    const { field: f, sea, snow, life, seed } = this.g;
    const list: Plant[] = [];
    l.cells.set(key, list);
    const r = mulberry32((Math.imul(cx, 83492791) ^ Math.imul(cz, 29765729) ^ seed ^ (l.tall ? 0x5bd1e995 : 0)) >>> 0);
    // woods and clearings
    const wood = f.noise((cx * l.cell) / 210 + 9.3, (cz * l.cell) / 210 - 4.1);
    const patch = l.tall ? Math.max(0.05, 0.25 + 1.6 * wood) : 0.45 + 0.8 * f.noise((cx * l.cell) / 40, (cz * l.cell) / 40 + 7);
    const n = Math.floor(l.perCell * life * Math.max(0, patch) + r());
    const region = f.noise((cx * l.cell) / 420 - 2.7, (cz * l.cell) / 420 + 6.6);
    for (let i = 0; i < n; i++) {
      const [x, z] = [(cx + r()) * l.cell, (cz + r()) * l.cell];
      const [q, turn, size, tint, shape] = [r(), r(), r(), r(), r()];
      const y = f.height(x, z);
      if (sea !== null && y < sea + (l.tall ? 3 : 2)) continue;
      if (y > snow * (0.55 + 0.2 * q)) continue;
      if (f.slope(x, z, 1.5) > (l.tall ? 0.45 : 0.6)) continue;
      const v = (q < 0.5 + 0.9 * region ? 0 : 2) + (shape < 0.5 ? 0 : 1);
      const k = 0.6 + 0.8 * size * size;
      const m = new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler((r() - 0.5) * 0.12, turn * 6.283, (r() - 0.5) * 0.12)), new Vector3(k, k * (0.85 + 0.3 * r()), k));
      list.push({ v, m, tint, keep: r(), x, y, z, r: 0.42 * k });
    }
    return list;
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
      const counts = l.meshes.map(() => 0);
      if (l.tall) this.near = [];
      for (let i = -l.reach; i <= l.reach; i++)
        for (let j = -l.reach; j <= l.reach; j++) {
          if (i * i + j * j > (l.reach + 0.5) ** 2) continue;
          for (const p of this.fill(l, cx + i, cz + j)) {
            if (counts[p.v] >= l.max || p.keep > this.growth || (l.tall && this.inTheWay(p))) continue;
            const mesh = l.meshes[p.v];
            (mesh.geometry.getAttribute('aTint') as InstancedBufferAttribute).setX(counts[p.v], p.tint);
            mesh.setMatrixAt(counts[p.v]++, p.m);
            if (l.tall && Math.abs(i) < 2 && Math.abs(j) < 2) this.near.push(p);
          }
        }
      l.meshes.forEach((m, v) => {
        m.count = counts[v];
        m.instanceMatrix.needsUpdate = true;
        m.geometry.getAttribute('aTint').needsUpdate = true;
      });
      if (l.cells.size > 3000)
        for (const k of l.cells.keys()) {
          const [a, b] = k.split(',').map(Number);
          if (Math.max(Math.abs(a - cx), Math.abs(b - cz)) > l.reach + 2) l.cells.delete(k);
        }
    }
    return changed;
  }

  set visible(on: boolean) {
    this.grass.visible = on;
    for (const l of this.layers) for (const m of l.meshes) m.visible = on;
  }

  /** Fewer plants and less grass for slow machines; `k` 0..1. */
  thin(k: number): void {
    if (k === this.growth) return;
    this.growth = k;
    (this.grass.geometry as InstancedBufferGeometry).instanceCount = Math.round(GRASS * k);
    for (const l of this.layers) l.at = '';
  }

  dispose(): void {
    for (const l of this.layers)
      for (const m of l.meshes) {
        m.geometry.dispose();
        m.dispose();
      }
    (this.grass.geometry as BufferGeometry).dispose();
  }
}
