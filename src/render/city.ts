import { CanvasTexture, ClampToEdgeWrapping, Color, DataTexture, Group, LinearFilter, LinearMipmapLinearFilter, Mesh, MirroredRepeatWrapping, NoColorSpace, type IUniform, type ShaderMaterial, type Texture, Vector3, Vector4 } from 'three';
import type { Terrain } from '../data/ground';
import { earthPlace, type Grid, type PlaceData, type Ring, type Solid } from '../data/places';
import { mulberry32 } from '../gen/rng';
import { Closeup } from './cityCloseup';
import { Bricks, middle, raise } from './cityMesh';
import { CITY_F, CITY_V, PLAN_F } from './cityShaders';
import { styleOf } from './cityStyle';
import { landmarks, touchUp } from './landmarks';
import { landmarksAround, ownBridge, RIVERS } from './bridges';
import { fronts } from './fronts';
import { dressUp, monuments } from './monuments';
import { QUAY } from './operaHouse';
import { TAJ_PLAN, tajGround } from './tajMahal';
import { TALL, grounded, tallPicture } from './tall';
import type { PlantKind } from './plantShapes';
import { GROUND_V } from './surfaceShaders';
import { HeightField } from './terrain';

/** Half sides of the drawn maps, m. */
const PLAN = 1000;
const WIDE = 2400;
const PHOTO = 3000;
const CELL = 220; // side of a block of buildings that is drawn at one go
const BIN = 24; // side of a square in which buildings are looked up
const MASK = 1024;

/** Roads, yards and roofs seen from above: the grey of a city, or the sand that a few of them stand in. [colour, how much of it lies over the photo] */
const SANDY = new Set(['giza', 'dubai', 'agra']);
interface Paving { ground: string; over: number; square: string; path: string; kerb: string }
const SAND: Paving = { ground: '#9a9184', over: 0.42, square: '#b3a794', path: '#b8ab95', kerb: '#a59b8b' };
/** a little blue, since the light that falls on it is warm */
const STONE: Paving = { ground: '#72777d', over: 0.68, square: '#8b8f93', path: '#979794', kerb: '#85888b' };
const paved = (id = ''): Paving => (SANDY.has(id) ? SAND : STONE);
/** Ground in known colours that the map has no areas for. */
const PLANS: Record<string, typeof TAJ_PLAN> = { agra: TAJ_PLAN, sydney: QUAY };
const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function sample(g: Grid, x: number, z: number): number {
  const at = (v: number): number => {
    // beyond the edge the land goes on mirrored, as its picture does
    const full = 4 * g.half;
    const w = (((v + g.half) % full) + full) % full;
    return ((w > 2 * g.half ? full - w : w) / (2 * g.half)) * (g.n - 1);
  };
  const [u, v] = [at(x), at(z)];
  const [i, j] = [Math.min(g.n - 2, Math.floor(u)), Math.min(g.n - 2, Math.floor(v))];
  const [a, b] = [u - i, v - j];
  const k = j * g.n + i;
  const top = g.h[k] + (g.h[k + 1] - g.h[k]) * a;
  return top + (g.h[k + g.n] + (g.h[k + g.n + 1] - g.h[k + g.n]) * a - top) * b;
}

/** The real shape of the land. Heights count from the water. */
export class PlaceField extends HeightField {
  /** the land beyond the file: the rest of the Earth, heights counted from the water here */
  around: ((x: number, z: number) => number) | null = null;

  constructor(t: Terrain, private readonly d: PlaceData, private readonly wet: Uint8Array | null) {
    super(t, 1);
  }

  private water(x: number, z: number): number {
    if (!this.wet) return 0;
    const u = ((x + WIDE) / (2 * WIDE)) * MASK - 0.5;
    const v = ((z + WIDE) / (2 * WIDE)) * MASK - 0.5;
    const [i, j] = [Math.floor(u), Math.floor(v)];
    if (i < 0 || j < 0 || i > MASK - 2 || j > MASK - 2) return 0;
    const [a, b] = [u - i, v - j];
    const w = this.wet;
    const k = j * MASK + i;
    return ((w[k] * (1 - a) + w[k + 1] * a) * (1 - b) + (w[k + MASK] * (1 - a) + w[k + MASK + 1] * a) * b) / 255;
  }

  /** Where only the coarse heights are known, what lies level with the sea is sea. */
  private outer(x: number, z: number): number {
    const r = Math.hypot(x, z);
    if (this.around && r > 9000) {
      const h = Math.max(this.wet ? -4 : -1e6, this.around(x, z));
      if (r > 13000) return h;
      const m = h + (this.close(x, z) - h) * (1 - smooth(9000, 13000, r));
      // where one map has land and the other sea: one clear coast between them, not kilometres of ground level with the water
      return !this.wet || Math.abs(this.d.level) >= 3 ? m : m > 0 ? Math.max(1.8, m) : Math.min(-2.5, m);
    }
    return this.close(x, z);
  }
  /** A river where the map of the middle has ended. */
  river: readonly (readonly [number, number, number])[] = [];
  private banks(h: number, x: number, z: number): number {
    for (let i = 0; i + 1 < this.river.length; i++) {
      const [[ax, az, aw], [bx, bz, bw]] = [this.river[i], this.river[i + 1]];
      const [dx, dz] = [bx - ax, bz - az];
      if (ax < 0 && bx > 0) continue; // the map itself has the river between
      const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
      const half = (aw + (bw - aw) * t) / 2;
      const d = Math.hypot(x - ax - dx * t, z - az - dz * t) - half;
      if (d < 90) h = Math.min(h, d < 7 ? -4 + 7.4 * smooth(-9, 7, d) : 3.4 + Math.max(0, h - 3.4) * smooth(7, 90, d));
    }
    return h;
  }
  private close(x: number, z: number): number {
    return this.river.length ? this.banks(this.land(x, z), x, z) : this.land(x, z);
  }
  private land(x: number, z: number): number {
    const h = sample(this.d.far, x, z);
    if (!this.wet) return h;
    if (Math.abs(this.d.level) >= 3 || h > 4) return Math.max(1.6, h);
    // a few metres of noise in the heights would cut low land into stripes: what counts is how high it is all around
    let sum = 2 * h;
    for (const [a, b] of [[240, 90], [-90, 240], [-240, -90], [90, -240]]) sum += Math.min(8, sample(this.d.far, x + a, z + b));
    const low = sum / 6;
    return low < 1.1 ? -4 + 5.6 * smooth(0.5, 1.1, low) : Math.max(1.6, h);
  }

  override height(x: number, z: number): number {
    const r = Math.max(Math.abs(x), Math.abs(z));
    if (r > WIDE - 30) return this.outer(x, z);
    let h = sample(this.d.near, x, z);
    if (this.wet) {
      h = Math.max(h, 1.6);
      const wet = this.water(x, z);
      if (wet > 0) h += (-4 - h) * smooth(0.2, 0.8, wet);
    }
    return r > WIDE - 330 ? h + (this.outer(x, z) - h) * smooth(WIDE - 330, WIDE - 30, r) : h;
  }

  override landingSpot(): [number, number] {
    return this.d.stand;
  }
}

const inside = (r: Ring, x: number, z: number): boolean => {
  let on = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if (r[i + 1] > z !== r[j + 1] > z && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) on = !on;
  return on;
};

interface Block extends Solid {
  ground: number;
  mid: [number, number];
}

/** What you bump into and land on. */
export class Blocks {
  private readonly bins = new Map<number, Block[]>();

  add(s: Solid, ground: number): void {
    let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
    const r = s.rings[0];
    for (let i = 0; i < r.length; i += 2) {
      [x0, x1] = [Math.min(x0, r[i]), Math.max(x1, r[i])];
      [z0, z1] = [Math.min(z0, r[i + 1]), Math.max(z1, r[i + 1])];
    }
    const b: Block = { ...s, ground, mid: middle(r) };
    for (let i = Math.floor(x0 / BIN); i <= Math.floor(x1 / BIN); i++)
      for (let j = Math.floor(z0 / BIN); j <= Math.floor(z1 / BIN); j++) {
        const k = i * 4096 + j;
        const list = this.bins.get(k);
        if (list) list.push(b);
        else this.bins.set(k, [b]);
      }
  }

  /** Calls `each` with the bottom and top of everything that stands at x, z. */
  private at(x: number, z: number, each: (low: number, top: number) => void): void {
    for (const b of this.bins.get(Math.floor(x / BIN) * 4096 + Math.floor(z / BIN)) ?? []) {
      if (!inside(b.rings[0], x, z)) continue;
      if (b.rings.length > 1 && b.rings.slice(1).some((h) => inside(h, x, z))) continue;
      each(b.low ? b.ground + b.low : -Infinity, b.ground + this.roofAt(b, x, z));
    }
  }

  private roofAt(b: Block, x: number, z: number): number {
    if (!b.roof) return b.top;
    if (b.roof !== 1 && b.roof !== 2) return b.top - b.roofHeight / 2;
    // how far in from the edge toward the middle, 0..1
    const r = b.rings[0];
    const [dx, dz] = [x - b.mid[0], z - b.mid[1]];
    let out = 0;
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const [ex, ez] = [r[i] - r[j], r[i + 1] - r[j + 1]];
      const [mx, mz] = [r[j] - b.mid[0], r[j + 1] - b.mid[1]];
      const edge = mx * ez - mz * ex;
      if (Math.abs(edge) > 1e-6) out = Math.max(out, (dx * ez - dz * ex) / edge);
    }
    const q = Math.min(1, out);
    return b.top - b.roofHeight * (b.roof === 1 ? q : 1 - Math.sqrt(1 - q * q));
  }

  /** Highest roof here, or -Infinity. */
  top(x: number, z: number): number {
    let h = -Infinity;
    this.at(x, z, (_, t) => (h = Math.max(h, t)));
    return h;
  }
  /** Highest roof that someone with their feet at `y` stands on or can step up to. */
  under(x: number, z: number, y: number): number {
    let h = -Infinity;
    this.at(x, z, (_, t) => t <= y + 0.75 && (h = Math.max(h, t)));
    return h;
  }
  /** Is there a wall where someone with their feet at `y` would be? */
  blocks(x: number, z: number, y: number, tall = 1.8): boolean {
    let hit = false;
    this.at(x, z, (low, t) => (hit ||= t > y + 0.75 && low < y + tall));
    return hit;
  }
}

function sheet(size: number): { c: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return { c, g: c.getContext('2d', { willReadFrequently: size <= MASK })! };
}
function trace(g: CanvasRenderingContext2D, rings: Ring[]): void {
  for (const r of rings) {
    g.moveTo(r[0], r[1]);
    for (let i = 2; i < r.length; i += 2) g.lineTo(r[i], r[i + 1]);
    g.closePath();
  }
}
function strokes(g: CanvasRenderingContext2D, lines: Float32Array[], width: number, colour: string, reach: number): void {
  g.beginPath();
  for (const l of lines) {
    if (reach < WIDE && Math.min(Math.abs(l[0]), Math.abs(l[l.length - 2])) > reach + 300) continue;
    g.moveTo(l[0], l[1]);
    for (let i = 2; i < l.length; i += 2) g.lineTo(l[i], l[i + 1]);
  }
  g.lineWidth = width;
  g.strokeStyle = colour;
  g.stroke();
}

/** A map of the place as seen from above, over its picture from space. */
function draw(d: PlaceData, photo: ImageBitmap, half: number, size: number): HTMLCanvasElement {
  const { c, g } = sheet(size);
  const px = photo.height; // two pictures side by side
  const cut = (half / PHOTO) * px;
  g.drawImage(photo, (px - cut) / 2, (px - cut) / 2, cut, cut, 0, 0, size, size);
  // the picture shows roofs as well: a little stone colour takes them back
  const own = paved(d.id);
  [g.fillStyle, g.globalAlpha] = [own.ground, own.over];
  g.fillRect(0, 0, size, size);
  g.globalAlpha = 1;
  g.setTransform(size / (2 * half), 0, 0, size / (2 * half), size / 2, size / 2);
  g.lineJoin = g.lineCap = 'round';
  const fill = (kind: number, colour: string, alpha: number): void => {
    g.beginPath();
    for (const rings of d.areas[kind]) trace(g, rings);
    g.globalAlpha = alpha;
    g.fillStyle = colour;
    g.fill('evenodd');
    g.globalAlpha = 1;
  };
  fill(6, '#c9b68e', 0.8);
  // one by one, since parks overlap with the lawns in them
  for (const [kind, colour] of [[1, '#6a7a35'], [4, '#4f6230']] as const)
    for (const rings of d.areas[kind]) {
      g.beginPath();
      trace(g, rings);
      g.fillStyle = colour;
      g.globalAlpha = 0.72;
      g.fill('evenodd');
      g.globalAlpha = 1;
    }
  fill(2, own.square, 0.75);
  fill(3, '#6f8750', 0.8);
  fill(5, '#4c8795', 1);
  for (const [ring, colour] of PLANS[d.id ?? ''] ?? []) {
    g.beginPath();
    trace(g, [new Float32Array(ring)]);
    g.globalAlpha = 0.82;
    g.fillStyle = colour;
    g.fill();
    g.globalAlpha = 1;
  }
  const streets = d.lines.filter((l) => l.kind !== 1).sort((a, b) => a.width - b.width);
  for (const l of d.lines) if (l.kind === 1) strokes(g, l.lines, l.width, own.path, half);
  for (const l of streets) if (l.kind === 0) strokes(g, l.lines, l.width + 5, own.kerb, half);
  for (const l of streets) strokes(g, l.lines, l.width, l.kind === 2 ? '#6d655c' : l.width > 8 ? '#4b4a48' : '#575552', half);
  // it is darker at the foot of walls
  g.beginPath();
  for (const s of d.solids) if (!s.low && Math.abs(s.rings[0][0]) < half + 100 && Math.abs(s.rings[0][1]) < half + 100) trace(g, [s.rings[0]]);
  g.lineJoin = 'round';
  for (const [w, a] of [[7, 0.1], [4, 0.13], [1.8, 0.18]]) {
    g.strokeStyle = `rgba(20, 20, 24, ${a})`;
    g.lineWidth = w;
    g.stroke();
  }
  return c;
}

const pause = (): Promise<void> => new Promise((r) => setTimeout(r));

/** Everything of a place that doesn't depend on the hour or on you, made ready before it is shown. */
export class City {
  readonly group = new Group();
  readonly blocks = new Blocks();
  field!: PlaceField;
  private readonly textures: Texture[] = [];
  private wet: Uint8Array | null = null;
  private readonly chunks: Mesh[] = [];
  private readonly woods = new Map<string, [number, number][]>();
  private readonly pieces: Bricks[] = [];
  closeup!: Closeup;
  private walls: ShaderMaterial | null = null;
  private farWalls: ShaderMaterial | null = null;
  readonly uniforms: Record<string, IUniform<Texture>>;

  private constructor(readonly id: string, readonly data: PlaceData) {
    this.uniforms = {} as Record<string, IUniform<Texture>>;
  }

  static async make(id: string, data: PlaceData, photo: ImageBitmap, t: Terrain): Promise<City> {
    const c = new City(id, data);
    data.id = id;
    if (id === 'agra') tajGround(data);
    data.solids = grounded(touchUp(id, data.solids, data.look));
    dressUp(id, data.solids);
    data.solids.push(...fronts(data.solids, styleOf(id), data.colours));
    // fountains and garden pools lie above the river: they are painted, not dug out
    const high = (rings: Ring[]): boolean => {
      const r = rings[0];
      let sum = 0;
      for (let i = 0; i < r.length; i += 2) sum += sample(data.near, r[i], r[i + 1]);
      return (2 * sum) / r.length > 7;
    };
    data.areas[5] = [...data.areas[5], ...data.areas[0].filter(high)];
    data.areas[0] = data.areas[0].filter((a) => !high(a));
    c.wet = c.flood();
    c.field = new PlaceField(t, data, c.wet);
    c.field.river = RIVERS[id] ?? [];
    await pause();
    const big = matchMedia('(pointer: coarse)').matches ? 2048 : 4096;
    const px = photo.height;
    const part = (at: number, size: number): HTMLCanvasElement => {
      const { c: s, g } = sheet(size);
      g.drawImage(photo, at, 0, px, px, 0, 0, size, size);
      return s;
    };
    const far = part(px, 1024);
    const maps: [string, HTMLCanvasElement][] = [['uFar', far], ['uPhoto', part(0, 1024)], ['uWide', draw(data, photo, WIDE, 2048)]];
    await pause();
    maps.push(['uPlan', draw(data, photo, PLAN, big)]);
    for (const [name, canvas] of maps) {
      const x = new CanvasTexture(canvas);
      x.colorSpace = NoColorSpace;
      x.flipY = false;
      x.anisotropy = 8;
      x.wrapS = x.wrapT = name === 'uFar' ? MirroredRepeatWrapping : ClampToEdgeWrapping;
      x.minFilter = LinearMipmapLinearFilter;
      x.magFilter = LinearFilter;
      c.textures.push(x);
      c.uniforms[name] = { value: x };
    }
    await pause();
    const tall = new DataTexture(tallPicture(data.solids, (x, z) => c.field.height(x, z)), TALL, TALL);
    tall.minFilter = tall.magFilter = LinearFilter;
    tall.needsUpdate = true;
    c.textures.push(tall);
    c.uniforms.uTall = { value: tall };
    c.closeup = new Closeup(data, styleOf(id), (x, z) => c.field.height(x, z), (x, z, y) => c.blocks.top(x, z) < y, (x, z) => c.blocks.top(x, z) === -Infinity && !c.treeAt(x, z, 1.6), () => data.stand);
    await pause();
    await c.build(photo);
    c.plant();
    data.stand = c.spot();
    photo.close();
    return c;
  }

  /** Where the water is: white on black. */
  private flood(): Uint8Array | null {
    const { data } = this;
    if (!data.areas[0].length) return null;
    const { g } = sheet(MASK);
    g.fillStyle = '#000';
    g.fillRect(0, 0, MASK, MASK);
    g.setTransform(MASK / (2 * WIDE), 0, 0, MASK / (2 * WIDE), MASK / 2, MASK / 2);
    g.fillStyle = '#fff';
    for (const rings of data.areas[0]) {
      g.beginPath();
      trace(g, rings);
      g.fill('evenodd');
    }
    const bits = g.getImageData(0, 0, MASK, MASK).data;
    let wet = Uint8Array.from({ length: MASK * MASK }, (_, i) => bits[4 * i]);
    // a bank some metres wide instead of a cliff, which coarse ground would show as teeth
    for (const step of [1, MASK]) {
      const was = wet;
      wet = was.map((v, i) => (v + v + (was[i - step] ?? v) + (was[i + step] ?? v)) / 4);
    }
    return wet;
  }

  private async build(photo: ImageBitmap): Promise<void> {
    const { data, field } = this;
    const { c, g } = sheet(300);
    g.drawImage(photo, 0, 0, photo.height, photo.height, 0, 0, 300, 300);
    const seen = g.getImageData(0, 0, c.width, c.height).data;
    const roofs = (x: number, z: number): readonly number[] => {
      const [i, j] = [x, z].map((v) => Math.min(299, Math.max(0, Math.floor(((v + PHOTO) / (2 * PHOTO)) * 300))));
      const k = 4 * (j * 300 + i);
      // seen from space roofs look duller than they are
      const grey = (seen[k] + seen[k + 1] + seen[k + 2]) / 3;
      const lift = Math.min(1.7, 135 / Math.max(50, grey));
      return [0, 1, 2].map((n) => Math.min(235, Math.max(0, grey + (seen[k + n] - grey) * 0.7) * (0.4 + 0.6 * lift)));
    };
    const cells = new Map<string, Bricks>();
    let until = performance.now() + 12;
    for (const s of data.solids) {
      const [x, z] = middle(s.rings[0]);
      const key = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
      let b = cells.get(key);
      if (!b) cells.set(key, (b = new Bricks()));
      const ground = field.height(x, z);
      let low = ground;
      const r = s.rings[0];
      if (!s.low) for (let i = 0; i < r.length; i += 2) low = Math.min(low, field.height(r[i], r[i + 1]));
      const y = Math.max(ground, 0.5); // houses on piers
      if (!s.ghost) {
        const house = raise(b, s, y, Math.min(low, y), data.colours, roofs, styleOf(this.id));
        if (s.gloss === undefined && (s.face === undefined || (s.top > 30 && !s.low))) this.closeup.add(house);
      }
      this.blocks.add(s, y);
      if (performance.now() > until) {
        await pause();
        until = performance.now() + 12;
      }
    }
    const own = new Bricks();
    this.bridges(own);
    const ground = (x: number, z: number): number => field.height(x, z);
    for (const s of [...landmarks(this.id, own, ground), ...monuments(this.id, own, data.solids, ground)]) this.blocks.add(s, field.height(...middle(s.rings[0])));
    this.pieces.push(...cells.values());
    if (own.size) this.pieces.push(own);
    const lone = (): Bricks => {
      const b = new Bricks();
      this.pieces.push(b);
      return b;
    };
    for (const s of landmarksAround(this.id, lone, ground)) this.blocks.add(s, 0);
  }

  /** Decks for the bridges over water. The map doesn't know how high they are, so they go from bank to bank with a little rise. */
  private bridges(b: Bricks): void {
    if (!this.wet) return;
    interface Knot { x: number; z: number; y: number; land: boolean; far: number; to: [Knot, number][] }
    const knots = new Map<string, Knot>();
    const spans: { a: Knot; b: Knot; width: number; road: boolean }[] = [];
    const knot = (x: number, z: number): Knot => {
      const key = `${Math.round(x)},${Math.round(z)}`;
      let k = knots.get(key);
      if (!k) {
        const h = this.field.height(x, z);
        knots.set(key, (k = { x, z, y: Math.max(1.8, h), land: h > 1.5, far: h > 1.5 ? 0 : 1e6, to: [] }));
      }
      return k;
    };
    for (const l of this.data.lines) {
      if (!l.bridge) continue;
      for (const r of l.lines) {
        let a = knot(r[0], r[1]);
        for (let i = 2; i < r.length; i += 2) {
          const [x, z] = [r[i], r[i + 1]];
          const from = a;
          if (ownBridge(this.id, x, z) || ownBridge(this.id, r[i - 2], r[i - 1])) {
            a = knot(x, z);
            continue;
          }
          const n = Math.max(1, Math.ceil(Math.hypot(x - from.x, z - from.z) / 7));
          for (let j = 1; j <= n; j++) {
            const next = knot(from.x + ((x - from.x) * j) / n, from.z + ((z - from.z) * j) / n);
            if (next === a) continue;
            const d = Math.hypot(next.x - a.x, next.z - a.z);
            a.to.push([next, d]);
            next.to.push([a, d]);
            spans.push({ a, b: next, width: Math.max(2.5, l.width + (l.kind === 0 ? 3 : 1)), road: l.kind !== 1 });
            a = next;
          }
        }
      }
    }
    const loose = [...knots.values()].filter((k) => !k.land);
    // how far to the bank, then an even slope from one bank to the other
    for (let i = 0; i < 80; i++) for (const k of i % 2 ? loose : [...loose].reverse()) for (const [o, d] of k.to) k.far = Math.min(k.far, o.far + d);
    for (let i = 0; i < 500; i++)
      for (const k of i % 2 ? loose : [...loose].reverse()) {
        let [sum, w] = [0, 0];
        for (const [o, d] of k.to) [sum, w] = [sum + o.y / d, w + 1 / d];
        if (w) k.y = sum / w;
      }
    const rise = (k: Knot): number => k.y + (k.far < 1e5 ? 7 * (1 - Math.exp(-k.far / 70)) : 3);
    const PIER = 44; // m from pier to pier
    // low arches: thin in the middle, thick where a pier carries them; they end above the water
    const thick = (k: Knot): number => Math.max(0.7, Math.min(rise(k) - 1, 1.1 + (k.far > 1e5 ? 0.4 : 2.6 * (2 * Math.abs(k.far / PIER - Math.round(k.far / PIER)) - 1) ** 2)));
    const stood = new Set<Knot>();
    b.seed = 90;
    for (const s of spans) {
      if (s.a.land && s.b.land) continue; // it lies on the ground
      const [p, q] = [s.a, s.b];
      const d = Math.hypot(q.x - p.x, q.z - p.z);
      const [ux, uz] = [(q.x - p.x) / d, (q.z - p.z) / d];
      const [nx, nz] = [(uz * s.width) / 2, (-ux * s.width) / 2];
      const [py, qy, pt, qt] = [rise(p), rise(q), thick(p), thick(q)];
      const y = (py + qy) / 2;
      const at = (k: Knot, side: number, h: number): Vector3 => new Vector3(k.x + nx * side, h, k.z + nz * side);
      const box = (...c: Vector3[]): void => b.fan(c, c.map((v) => [v.x * ux + v.z * uz, v.y]));
      b.small(0, s.road ? [96, 92, 88] : [168, 158, 142]);
      box(at(p, 1, py), at(q, 1, qy), at(q, -1, qy), at(p, -1, py));
      const stone = s.width > 9 ? [172, 164, 148] : [132, 134, 136];
      b.small(0, stone);
      box(at(p, -1, py - pt), at(q, -1, qy - qt), at(q, 1, qy - qt), at(p, 1, py - pt));
      for (const i of [1, -1]) {
        const [f, g, fy, gy, ft, gt] = i > 0 ? [p, q, py, qy, pt, qt] : [q, p, qy, py, qt, pt];
        const [out, in_] = [i, i * (1 - 0.7 / s.width)];
        box(at(f, out, fy - ft), at(g, out, gy - gt), at(g, out, gy + 1), at(f, out, fy + 1));
        box(at(g, in_, gy), at(f, in_, fy), at(f, in_, fy + 1), at(g, in_, gy + 1));
        box(at(f, out, fy + 1), at(g, out, gy + 1), at(g, in_, gy + 1), at(f, in_, fy + 1));
      }
      // a pier where the arches meet
      const nth = Math.round((p.far + q.far) / 2 / PIER);
      const foot = Math.abs(p.far - nth * PIER) < Math.abs(q.far - nth * PIER) ? p : q;
      if (nth > 0 && foot.far < 1e5 && !foot.land && Math.abs(foot.far - nth * PIER) <= d / 2 + 0.01 && !stood.has(foot) && ![...foot.to].some(([k]) => stood.has(k))) {
        stood.add(foot);
        b.small(0, stone.map((v) => v * 0.9));
        const [l, w, h] = [1.7, s.width * 0.47, rise(foot) - thick(foot) + 0.3];
        const c = ([[l, w], [l, -w], [-l, -w], [-l, w]] as const).map(([i, j]) => [foot.x + ux * i + uz * j, foot.z + uz * i - ux * j]);
        for (let i = 0; i < 4; i++) {
          const [[ax, az], [bx, bz]] = [c[i], c[(i + 1) % 4]];
          b.sheet([new Vector3(ax, -4, az), new Vector3(bx, -4, bz), new Vector3(bx, h, bz), new Vector3(ax, h, az)], [[0, 0], [l * 2, 0], [l * 2, h], [0, h]]);
        }
      }
      const ring = new Float32Array([at(p, 1, 0), at(q, 1, 0), at(q, -1, 0), at(p, -1, 0)].flatMap((v) => [v.x, v.z]));
      this.blocks.add({ rings: [ring], low: Math.max(0.2, y - Math.max(pt, qt)), top: y, kind: 1, roof: 0, roofHeight: 0, wall: 0, cover: 0 }, 0);
    }
  }

  /** A place to stand with a clear view of what the place is known for: the one the file gives, or the best near by. */
  private spot(): [number, number] {
    const { data, field, blocks } = this;
    const [lx, lz] = data.look;
    const goal = Math.max(field.height(lx, lz), blocks.top(lx, lz));
    const fits = (x: number, z: number, part: number, room = 9, narrow = false): boolean => {
      const y = field.height(x, z);
      if (y < 1.2 && this.wet) return false;
      for (let i = 0; i < 25; i++) if (blocks.blocks(x + (i ? (room * (1 + (i % 3))) / 3 * Math.cos(i * 0.785) : 0), z + (i ? (room * (1 + (i % 3))) / 3 * Math.sin(i * 0.785) : 0), y)) return false;
      const d = Math.hypot(lx - x, lz - z);
      const high = field.height(lx, lz) + (goal - field.height(lx, lz)) * part;
      // no trees right before your eyes
      for (let s = 0; s < Math.min(60, d - 60); s += 6) {
        const [a, b] = [x + ((lx - x) * s) / d, z + ((lz - z) * s) / d];
        for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (this.trees(Math.floor(a / 22) + i, Math.floor(b / 22) + j).some(([p, q]) => Math.hypot(p - a, q - b) < 6 + s * 0.06)) return false;
      }
      // nor a wall close by on either side
      const way = Math.atan2(lz - z, lx - x);
      for (const turn of narrow ? [-0.12, 0.12] : [-0.35, -0.18, 0.18, 0.35]) for (let s = 6; s < Math.min(55, d - 60); s += 4) if (blocks.blocks(x + Math.cos(way + turn) * s, z + Math.sin(way + turn) * s, y)) return false;
      // up to the edge of the thing itself
      for (let s = 4; s < d - 70; s += 5) {
        const [a, b, h] = [x + ((lx - x) * s) / d, z + ((lz - z) * s) / d, y + 1.7 + ((high - y) * s) / d];
        if (field.height(a, b) > h || blocks.blocks(a, b, h, 0)) return false;
      }
      return true;
    };
    const d0 = Math.hypot(data.stand[0] - lx, data.stand[1] - lz);
    if (fits(data.stand[0], data.stand[1], 0.3, 6)) return data.stand;
    // nearly all of it in view, or at least its upper half
    for (const [part, room, narrow] of [[0.15, 9, false], [0.5, 9, false], [0.15, 6, true], [0.5, 5, true], [0.8, 4, true]] as const) for (let i = 0; i < 2500; i++) {
      const [a, r] = [i * 2.39996, 7 * Math.sqrt(i)];
      const [x, z] = [data.stand[0] + Math.cos(a) * r, data.stand[1] + Math.sin(a) * r];
      const d = Math.hypot(x - lx, z - lz);
      // with the sun behind you: it's in the south, or in the north from below the equator
      if (d > d0 * 0.6 && d < d0 * 1.6 && (z - lz) * (earthPlace(this.id)!.lat > 0 ? 1 : -1) > -0.25 * d && fits(x, z, part, room, narrow)) return [x, z];
    }
    return data.stand;
  }

  /** Does the sun reach a place, or is there a building before it? */
  sunny(x: number, z: number, sun: Vector3): boolean {
    const y = this.field.height(x, z) + 1.7;
    const flat = Math.hypot(sun.x, sun.z) || 1e-3;
    for (let s = 3; s < 700; s += 4) if (Math.max(this.blocks.top(x + (sun.x / flat) * s, z + (sun.z / flat) * s), this.field.height(x + (sun.x / flat) * s, z + (sun.z / flat) * s)) > y + (sun.y / flat) * s) return false;
    return true;
  }

  /** Trees where the map has them, and some more in woods and parks that it leaves empty. */
  private plant(): void {
    const { data, field } = this;
    const put = (x: number, z: number): void => {
      const key = `${Math.floor(x / 22)},${Math.floor(z / 22)}`;
      const list = this.woods.get(key);
      if (list) list.push([x, z]);
      else this.woods.set(key, [[x, z]]);
    };
    const near = (x: number, z: number): number => this.woods.get(`${Math.floor(x / 22)},${Math.floor(z / 22)}`)?.length ?? 0;
    for (let i = 0; i < data.trees.length; i += 2) put(data.trees[i], data.trees[i + 1]);
    const r = mulberry32(77);
    for (const [kind, room] of [[4, 90], [1, 420]] as const)
      for (const rings of data.areas[kind]) {
        const o = rings[0];
        let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
        for (let i = 0; i < o.length; i += 2) [x0, x1, z0, z1] = [Math.min(x0, o[i]), Math.max(x1, o[i]), Math.min(z0, o[i + 1]), Math.max(z1, o[i + 1])];
        const n = Math.min(4000, Math.floor(((x1 - x0) * (z1 - z0)) / room));
        if (kind === 1 && (x1 - x0) * (z1 - z0) < 900) continue;
        for (let i = 0; i < n; i++) {
          const [x, z] = [x0 + r() * (x1 - x0), z0 + r() * (z1 - z0)];
          if (near(x, z) > (kind === 4 ? 5 : 1) || !inside(o, x, z) || rings.slice(1).some((h) => inside(h, x, z)) || this.blocks.top(x, z) > -1e9 || field.height(x, z) < 1) continue;
          put(x, z);
        }
      }
  }

  private treeAt(x: number, z: number, room: number): boolean {
    const [i, j] = [Math.floor(x / 22), Math.floor(z / 22)];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (this.trees(i + a, j + b).some(([p, q]) => Math.hypot(p - x, q - z) < room)) return true;
    return false;
  }

  get treeKinds(): [PlantKind, PlantKind, number] {
    return styleOf(this.id).trees;
  }

  /** For the outskirts that no map of houses covers: the colour from above, and what may stand there: 0 nothing, 1 a house, 2 a tree. */
  outskirts(): (x: number, z: number) => readonly [number, number, number, 0 | 1 | 2] {
    const read = (name: string, half: number, n: number): ((x: number, z: number) => [number, number, number]) => {
      const { g } = sheet(n);
      g.drawImage((this.uniforms[name].value as CanvasTexture).image as HTMLCanvasElement, 0, 0, n, n);
      const px = g.getImageData(0, 0, n, n).data;
      return (x, z) => {
        const [i, j] = [x, z].map((v) => Math.min(n - 1, Math.max(0, Math.floor(((v + half) / (2 * half)) * n))));
        const k = 4 * (j * n + i);
        return [px[k], px[k + 1], px[k + 2]];
      };
    };
    const [near, far] = [read('uWide', WIDE, 1024), read('uFar', 14000, 1024)];
    return (x, z) => {
      const r = Math.max(Math.abs(x), Math.abs(z));
      const c = r < WIDE - 200 ? near(x, z) : far(x, z);
      const [d, bright] = [Math.hypot(x, z), 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]];
      if (d >= this.known && d < 10800 && r > WIDE - 200 && c[2] > c[0] + 8 && c[1] >= c[2] - 1) return [60, 80, 40, 2];
      if (d < this.known || d > 10800 || c[2] > c[0] + 12) return [...c, 0];
      if (c[1] > Math.max(c[0], c[2]) + 5) return [...c, 2];
      // near the middle streets are drawn, and nothing stands on those
      return [...c, bright < (r < WIDE - 200 ? 104 : 52) ? 0 : 1];
    };
  }
  /** m from the middle that the map of houses reaches */
  private get known(): number {
    let r = 0;
    for (const s of this.data.solids) r = Math.max(r, Math.hypot(s.rings[0][0], s.rings[0][1]));
    Object.defineProperty(this, 'known', { value: Math.min(r, 1500) });
    return Math.min(r, 1500);
  }

  /** All trees, x and z by turns. */
  allTrees(): number[] {
    return [...this.woods.values()].flat(2);
  }
  /** Tree places in a square of 22 m. */
  readonly trees = (cx: number, cz: number): [number, number][] => this.woods.get(`${cx},${cz}`) ?? [];

  /** Put the buildings into the scene. Gives the materials for the ground. */
  show(mat: (v: string, f: string, extra?: object) => ShaderMaterial, u: Record<string, IUniform>): { near: ShaderMaterial; far: ShaderMaterial } {
    const s = styleOf(this.id);
    const taxi = s.taxi.map((v) => v / 255);
    const uniforms_ = { ...u, uWindow: { value: new Vector4(s.window[0], s.window[1], s.window[2], s.window[3]) }, uShutters: { value: new Vector4(...s.shutters) }, uFrame: { value: new Color(...s.frame) }, uStone: { value: s.arches }, uBalcony: { value: new Vector4(s.balconies, s.long ? 1 : 0, s.long && s.panels > 0.3 ? 1 : 0, s.window[2]) }, uTrim: { value: new Vector3(...(s.trim ?? [200, 192, 176])).multiplyScalar(0.92 / 255) }, uTaxi: { value: new Vector4(taxi[0], taxi[1], taxi[2], s.taxis) } };
    const walls = (this.walls = mat(CITY_V, CITY_F, { uniforms: uniforms_ }));
    this.farWalls = mat(CITY_V, CITY_F, { uniforms: uniforms_, defines: { FAR: '' } });
    for (const b of this.pieces) {
      const m = new Mesh(b.geometry(), walls);
      m.matrixAutoUpdate = false;
      this.chunks.push(m);
      this.group.add(m);
    }
    this.pieces.length = 0;
    this.closeup.show(walls, this.group);
    const uniforms = { ...u, ...this.uniforms };
    const earth = this.field.around ? { EARTH: '' } : {};
    return { near: mat(GROUND_V, PLAN_F, { uniforms, defines: earth }), far: mat(GROUND_V, PLAN_F, { uniforms, defines: { FAR: '', ...earth } }) };
  }

  /** Far blocks use a material that lets the graphics card skip what is hidden. */
  look(eye: { x: number; z: number }, up: number): void {
    this.closeup.update(up < 2500 ? eye : { x: 1e6, z: 0 }, up);
    for (const m of this.chunks) {
      const s = m.geometry.boundingSphere!;
      m.material = Math.hypot(s.center.x - eye.x, s.center.z - eye.z) - s.radius > 450 ? this.farWalls! : this.walls!;
    }
  }

  dispose(): void {
    this.closeup.dispose();
    for (const m of this.chunks) m.geometry.dispose();
    for (const t of this.textures) t.dispose();
    this.group.clear();
  }
}
