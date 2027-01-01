import { type BufferGeometry, type Group, Matrix4, Mesh, Quaternion, type ShaderMaterial, Vector3 } from 'three';
import type { PlaceData } from '../data/places';
import { mulberry32 } from '../gen/rng';
import { crest, dress, type Open } from './cityDetails';
import { Bricks, type House } from './cityMesh';
import { bench, bin, bollard, bus, car, hydrant, lampPost, planter, trafficLight } from './cityProps';
import { crossing, paint, Streets } from './cityStreets';
import type { CityStyle } from './cityStyle';
import { Herd, type Member } from './herd';
import type { Sight } from './sight';

/** Side of a square that gets its details at one go, m. */
const CELL = 66;
/** Squares of this many on a side share the outlines of their roofs. */
const PATCH = 2;
/** Time for this in one frame, ms. */
const BUDGET = 3.5;

interface Prop extends Member {
  herd: number;
  y: number;
  /** what you bump into: circles this big at both ends of `length` */
  r: number;
  length: number;
}
interface Cell {
  cx: number;
  cz: number;
  mesh: Mesh | null;
  props: Prop[];
}

/** The close-up world of a city: cornices, balconies, kerbs, cars and lamps, made square by square as you come near and thrown away behind you. */
export class Closeup {
  private readonly houses = new Map<string, House[]>();
  private readonly cells = new Map<string, Cell>();
  private readonly streets: Streets;
  /** roofs for a wide circle round you */
  private readonly patches = new Map<string, { mesh: Mesh | null; cx: number; cz: number }>();
  private roofJob: Generator<void, void> | null = null;
  private job: { cell: Cell; work: Generator<void, void> } | null = null;
  private herds: Herd[] = [];
  private material: ShaderMaterial | null = null;
  private changed = false;
  private share = 1;
  /** stems and corners you can bump into */
  near: { x: number; y: number; z: number; r: number }[] = [];
  /** grows when something new throws a shadow */
  version = 0;

  constructor(
    data: PlaceData, private readonly style: CityStyle,
    private readonly ground: (x: number, z: number) => number,
    private readonly open: Open,
    /** no house or tree stands here */
    private readonly free: (x: number, z: number) => boolean,
    private readonly keepOut: () => readonly [number, number],
  ) {
    this.streets = new Streets(data, CELL, (x, z) => ground(x, z) > 1.3);
  }

  add(h: House): void {
    let [x, z] = [0, 0];
    for (const p of h.out) [x, z] = [x + p.x / h.out.length, z + p.y / h.out.length];
    const key = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
    const list = this.houses.get(key);
    if (list) list.push(h);
    else this.houses.set(key, [h]);
  }

  show(material: ShaderMaterial, group: Group): void {
    this.material = material;
    this.group = group;
    const old = this.style.arches !== 0 && !(this.style.panels > 0.3);
    const herd = (max: number, near: () => BufferGeometry, far?: () => BufferGeometry, from = 45): Herd => new Herd(near(), material, max, far ? { shape: far(), material, from } : null, group);
    this.herds = [
      herd(420, () => car('saloon', true), () => car('saloon', false)), herd(300, () => car('hatch', true), () => car('hatch', false)), herd(160, () => car('van', true), () => car('van', false)),
      herd(260, () => lampPost(old, true), () => lampPost(old, false)), herd(90, trafficLight), herd(160, bench), herd(160, bin), herd(260, bollard), herd(60, hydrant), herd(120, planter),
      herd(60, () => bus(this.style.bus, this.style.decks, true), () => bus(this.style.bus, this.style.decks, false), 70), herd(260, () => car('suv', true), () => car('suv', false)),
    ];
  }
  private group!: Group;

  private reach(): number {
    return 90 + 100 * this.share;
  }
  /** How far off houses still get what stands on their roofs, m. */
  private roofs(): number {
    return 320 + 300 * this.share;
  }
  /** Less for slow machines; `k` 0..1. */
  thin(k: number): void {
    this.share = k;
  }

  private *make(c: Cell): Generator<void, void> {
    const b = new Bricks();
    for (const h of this.houses.get(`${c.cx},${c.cz}`) ?? []) {
      dress(b, h, this.style, this.open);
      yield;
    }
    const pieces = this.streets.pieces(c.cx, c.cz);
    for (let i = 0; i < pieces.length; i++) {
      paint(b, this.streets, pieces[i], this.ground);
      if (i % 6 === 5) yield;
    }
    for (const k of this.streets.corners(c.cx, c.cz)) crossing(b, k, this.ground, this.style.left);
    yield;
    yield* this.furnish(c);
    if (b.size) {
      const m = new Mesh(b.geometry(), this.material!);
      m.matrixAutoUpdate = false;
      c.mesh = m;
      this.group.add(m);
    }
  }

  /** Cars, lamps and benches along the streets of a square. */
  private *furnish(c: Cell): Generator<void, void> {
    const { streets, style, ground } = this;
    const r = mulberry32((Math.imul(c.cx, 83492791) ^ Math.imul(c.cz, 29765729)) >>> 0);
    const [sx, sz] = this.keepOut();
    const put = (herd: number, x: number, z: number, turn: number, size: { top: number; wide: number; r: number; length?: number }, tint = r()): void => {
      if (Math.hypot(x - sx, z - sz) < 7) return;
      const y = ground(x, z);
      const m = new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), turn), new Vector3(1, 1, 1));
      c.props.push({ herd, m, x, z, y, top: y + size.top, wide: size.wide, tint, r: size.r, length: size.length ?? 0 });
    };
    const poor = style.tanks > 0.55 && style.coolers >= 0.4 && style.signs < 0.3 && !style.escapes; // fewer benches and lights there
    let n = 0;
    // the last one in each lane, so that nobody stands in the back of a bus
    const lane = [0, 1, 2].map(() => ({ line: null as unknown, i: 0 }));
    for (const p of streets.pieces(c.cx, c.cz)) {
      const turn = Math.atan2(-p.tz, p.tx);
      for (const side of [-1, 1]) {
        const at = (out: number, along = 0): [number, number] => [p.x + p.tx * along - p.tz * side * out, p.z + p.tz * along + p.tx * side * out];
        const w = p.width / 2;
        // facing the way the traffic goes on this side: on the right that's along the line
        const with_ = (side > 0) !== style.left;
        const way = with_ ? turn : turn + Math.PI;
        if (p.width >= 6.5 && p.width <= 17 && p.long > 5.5) {
          const [x, z] = at(w - 1.15);
          if (r() < 0.5 && !streets.onRoad(x, z, p.line, 5) && this.free(x, z)) {
            const k = r();
            put(k < 0.38 ? 0 : k < 0.62 ? 1 : k < 0.87 ? 11 : 2, x, z, way + (r() - 0.5) * 0.04, { top: 2, wide: 2.6, r: 0.75, length: 2.4 });
          }
        }
        // someone waiting or driving on the wider ones
        if (p.width >= 9 && r() < 0.13 && (p.line !== lane[side + 1].line || Math.abs(p.i - lane[side + 1].i) > 1)) {
          const [x, z] = at(w * 0.42);
          const big = p.width >= 10 && r() < 0.24;
          if (!streets.onRoad(x, z, p.line, big ? 8 : 6)) {
            lane[side + 1] = { line: p.line, i: p.i };
            if (big) put(10, x, z, way, { top: style.decks === 2 ? 4.4 : 3.3, wide: 6, r: 1.3, length: 8.4 });
            else put(r() < 0.7 ? 0 : 2, x, z, way, { top: 2, wide: 2.6, r: 0.75, length: 2.4 }, r() < 0.5 ? r() * style.taxis : r());
          }
        }
        const out = w + 0.75;
        const [x, z] = at(out);
        if (streets.onRoad(x, z, p.line, 1.2) || !this.free(x, z)) continue;
        const face = side > 0 ? turn + Math.PI / 2 : turn - Math.PI / 2; // towards the road
        if ((p.i + (side > 0 ? 0 : 2)) % 4 === 0 && p.width >= 5) put(3, x, z, face, { top: 8, wide: 2, r: 0.12 });
        else if (!poor && p.width >= 6) {
          const k = r();
          if (k < 0.05) put(5, ...at(out + 0.5), face, { top: 1, wide: 1, r: 0.45 });
          else if (k < 0.12) put(6, x, z, face, { top: 1, wide: 0.3, r: 0.25 });
          else if (k < 0.15 && style.escapes) put(8, x, z, face, { top: 0.8, wide: 0.3, r: 0.2 });
          else if (k < 0.19) put(9, ...at(out + 0.4), turn, { top: 1, wide: 0.8, r: 0.5 });
          else if (k < 0.27) for (let i = -1; i <= 1; i++) put(7, ...at(w + 0.5, i * 1.7), face, { top: 1, wide: 0.2, r: 0.1 });
        }
      }
      if (++n % 8 === 0) yield;
    }
    for (const k of streets.corners(c.cx, c.cz)) {
      if (k.width < 8 || poor) continue;
      const s = (style.left ? 1 : -1) * (k.width / 2 + 0.6);
      const [x, z] = [k.x + k.tx * 2.8 - k.tz * s, k.z + k.tz * 2.8 + k.tx * s];
      if (this.free(x, z) && !streets.onRoad(x, z)) put(4, x, z, Math.atan2(-k.tz, k.tx), { top: 3.4, wide: 0.4, r: 0.12 });
    }
  }

  private *top(c: { mesh: Mesh | null; cx: number; cz: number }): Generator<void, void> {
    const b = new Bricks();
    for (let i = 0; i < PATCH; i++) for (let j = 0; j < PATCH; j++) for (const h of this.houses.get(`${c.cx * PATCH + i},${c.cz * PATCH + j}`) ?? []) {
      crest(b, h, this.style);
      yield;
    }
    if (!b.size) return;
    c.mesh = new Mesh(b.geometry(), this.material!);
    c.mesh.matrixAutoUpdate = false;
    this.group.add(c.mesh);
  }
  /** Roofs, nearest first, out to `reach`. True when all of them are there. */
  private crown(eye: { x: number; z: number }, reach: number, until: number): boolean {
    const S = CELL * PATCH;
    while (performance.now() < until) {
      if (this.roofJob) {
        if (this.roofJob.next().done) {
          this.roofJob = null;
          this.version++;
        }
        continue;
      }
      let best: [number, number, number] | null = null;
      const n = Math.ceil(reach / S);
      const [ex, ez] = [Math.floor(eye.x / S), Math.floor(eye.z / S)];
      for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
        const d = Math.hypot((ex + i + 0.5) * S - eye.x, (ez + j + 0.5) * S - eye.z);
        if (d < reach && (!best || d < best[2]) && !this.patches.has(`${ex + i},${ez + j}`)) best = [ex + i, ez + j, d];
      }
      if (!best) return true;
      const c = { mesh: null, cx: best[0], cz: best[1] };
      this.patches.set(`${c.cx},${c.cz}`, c);
      this.roofJob = this.top(c);
    }
    return false;
  }

  /** Works on the nearest square that isn't ready yet. True when all are. */
  update(eye: { x: number; z: number }, up: number, budget = BUDGET): boolean {
    if (!this.material) return true;
    const until = performance.now() + budget;
    const wide = this.roofs();
    for (const [k, c] of this.patches) {
      if (Math.hypot((c.cx + 0.5) * CELL * PATCH - eye.x, (c.cz + 0.5) * CELL * PATCH - eye.z) < wide + CELL * PATCH * 2) continue;
      if (!c.mesh && this.roofJob) continue; // perhaps the one being built
      this.shed(c.mesh);
      this.patches.delete(k);
    }
    // the roofs right round you come first, then the streets, then the other roofs
    if (!this.crown(eye, Math.min(wide, 260), until)) return false;
    const near = this.streetsOf(up < 260 ? eye : { x: 1e6, z: 0 }, until);
    return near && this.crown(eye, wide, until);
  }
  private shed(m: Mesh | null): void {
    if (!m) return;
    this.group.remove(m);
    m.geometry.dispose();
  }
  private streetsOf(eye: { x: number; z: number }, until: number): boolean {
    const reach = this.reach();
    const away = (cx: number, cz: number): number => Math.hypot((cx + 0.5) * CELL - eye.x, (cz + 0.5) * CELL - eye.z);
    for (const [k, c] of this.cells) if (away(c.cx, c.cz) > reach + CELL * 1.5) this.drop(k, c);
    let done = false;
    while (performance.now() < until && !done) {
      if (!this.job) {
        let best: [number, number, number] | null = null;
        const n = Math.ceil(reach / CELL);
        const [ex, ez] = [Math.floor(eye.x / CELL), Math.floor(eye.z / CELL)];
        for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
          const d = away(ex + i, ez + j);
          if (d < reach && (!best || d < best[2]) && !this.cells.has(`${ex + i},${ez + j}`)) best = [ex + i, ez + j, d];
        }
        if (!best) {
          done = true;
          break;
        }
        const cell: Cell = { cx: best[0], cz: best[1], mesh: null, props: [] };
        this.cells.set(`${cell.cx},${cell.cz}`, cell);
        this.job = { cell, work: this.make(cell) };
      }
      if (this.job.work.next().done) {
        this.job = null;
        this.changed = true;
      }
    }
    if (this.changed) {
      this.changed = false;
      this.version++;
      for (const h of this.herds) h.clear();
      this.near = [];
      for (const c of this.cells.values())
        for (const p of c.props) {
          this.herds[p.herd].add(p);
          // circles close enough together that nobody fits through a bus
          const n = p.length ? Math.ceil(p.length / p.r / 2) : 0;
          const far = Math.max(p.length * 0.6, p.length - p.r);
          for (let s = -n; s <= n; s++) this.near.push({ x: p.x + (n && (p.m.elements[0] * far * s) / n), y: p.top - 0.4, z: p.z + (n && (p.m.elements[2] * far * s) / n), r: p.r });
        }
    }
    return done;
  }
  private drop(k: string, c: Cell): void {
    if (this.job?.cell === c) this.job = null;
    this.shed(c.mesh);
    this.cells.delete(k);
    this.changed = true;
  }

  sort(sight: Sight, eye: { x: number; z: number }, hidden: ((m: Member) => boolean) | null, again: boolean): void {
    for (const h of this.herds) h.sort(sight, eye, hidden, again);
  }
  set shadows(on: boolean) {
    for (const h of this.herds) h.shadows = on;
  }
  set visible(on: boolean) {
    for (const h of this.herds) h.visible = on;
  }

  dispose(): void {
    for (const c of this.patches.values()) this.shed(c.mesh);
    this.patches.clear();
    this.roofJob = null;
    for (const [k, c] of this.cells) this.drop(k, c);
    for (const h of this.herds) h.dispose();
  }
}
