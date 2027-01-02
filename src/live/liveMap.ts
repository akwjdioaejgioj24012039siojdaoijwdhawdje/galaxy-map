import { Box3, DataArrayTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RedFormat, RGBAFormat, Vector3, type WebGLRenderer } from 'three';
import type { Geo } from '../data/earth';
import { GLOBES, type Globe, type GlobeName } from './globes';
import { Mosaic, Relief } from './relief';
import type { Ask, GroundZooms, Reply, TownReply } from './worker';

/** The real map of the Earth, fetched while you fly: which pieces are wanted now, and those that are here. One for the whole page; what stands on
 *  the ground is put up by liveTowns.ts. Left out where a page may not fetch anything (VITE_HOST_API), and quiet without a connection. */

const RAD = Math.PI / 180;
/** metres round the equator */
export const ROUND = 2 * Math.PI * 6371000;

/** Pictures of the ground, the finest first: metres to each side, tiles they are drawn from, and up to which height and speed they are worth it. */
interface Pane { half: number; zooms: GroundZooms; up: number; speed: number }
const WINDOWS: readonly Pane[] = [
  { half: 190, zooms: { streets: 14, land: 13, houses: 14 }, up: 170, speed: 70 },
  { half: 760, zooms: { streets: 14, land: 13, houses: 14 }, up: 1300, speed: 420 },
  { half: 3000, zooms: { streets: 12, land: 12, houses: 13 }, up: 5200, speed: 1700 },
  { half: 12000, zooms: { streets: 10, land: 10, houses: 0 }, up: 24000, speed: 1e9 },
];
const AT_ONCE = 6;
/** houses stand out to here, m: with all their corners, and as plain ones */
export const NEAR_TOWNS = 1500;
export const FAR_TOWNS = 5200;

export interface Square {
  /** 0..1 over the whole map: west, north, side */
  u: number;
  v: number;
  side: number;
}
interface Shown extends Square {
  layer: number;
  land: string;
  mask: Uint8Array | null;
  maskPx: number;
}
export interface TownTile {
  key: string;
  z: number;
  x: number;
  y: number;
  reply: TownReply;
  used: number;
}

export const spot = (g: Geo): [number, number] => [(g.lon + 180) / 360, (1 - Math.asinh(Math.tan(g.lat * RAD)) / Math.PI) / 2];

interface Job { key: string; rank: number; ask: DistributiveOmit<Ask, 'id'>; done: (r: Reply) => void }
type DistributiveOmit<T, K extends string> = T extends unknown ? Omit<T, K> : never;

export class LiveMap {
  readonly relief: Relief;
  /** metres round the equator */
  readonly round: number;
  private readonly panes: readonly Pane[];
  /** up to which height and speed each fineness of the heights is worth it */
  private readonly reach: readonly { up: number; speed: number; far: number }[];
  /** bytes to a point of a picture */
  private readonly deep: number;
  /** pieces of land whose heights have just become known; each view reads on from where it was */
  readonly news: (Square & { level: number })[] = [];
  readonly towns = new Map<string, TownTile>();
  /** the map has answered: from now on nothing is made up near you */
  ready = false;
  /** goes up when another picture of the ground is shown */
  version = 0;
  private readonly shown: (Shown | null)[];
  private texture: DataArrayTexture | null = null;
  private spare: number;
  private px = 2048;
  private upload: { level: number; pixels: Uint8Array; row: number; next: Shown } | null = null;
  private readonly waiting: { level: number; next: Shown; pixels: Uint8Array }[] = [];
  private readonly workers: Worker[] = [];
  private readonly running = new Map<number, Job>();
  private readonly failed = new Map<string, number>();
  private trouble = 0;
  private restUntil = 0;
  private nth = 0;
  private planned = 0;
  private clock = 0;

  /** `globe`: another world than the Earth. */
  constructor(private readonly make: () => Worker, readonly globe: Globe | null = null) {
    this.round = globe ? 2 * Math.PI * globe.radius : ROUND;
    this.panes = globe ? globe.windows.map((w) => ({ ...w, zooms: { streets: 0, land: 0, houses: 0 } })) : WINDOWS;
    this.relief = globe ? new Relief(globe.relief.map((r) => new Mosaic(r.z, r.tiles, r.n)), false) : new Relief();
    this.reach = globe ? globe.relief.map((r) => ({ ...r, far: Infinity })) : [{ up: Infinity, speed: Infinity, far: Infinity }, { up: Infinity, speed: Infinity, far: 24000 }, { up: 7000, speed: 2500, far: Infinity }];
    this.deep = globe ? 1 : 4;
    this.shown = this.panes.map(() => null);
    this.spare = this.panes.length;
  }

  /** The nearest free worker does it. */
  private start(job: Job): void {
    if (!this.workers.length) this.workers.push(this.make(), this.make());
    const [ground, towns] = this.workers;
    if (this.globe && !this.nth) for (const w of this.workers) w.postMessage({ kind: 'world', name: this.globe.name });
    for (const w of this.workers) w.onmessage ??= (e: MessageEvent<{ id: number; reply?: Reply; error?: string }>) => this.answer(e.data);
    if (this.aheadKey) {
      // what is wanted now goes first
      this.aheadKey = '';
      this.workers[1].postMessage({ kind: 'ahead', keys: [] });
    }
    const id = ++this.nth;
    this.running.set(id, job);
    (job.ask.kind === 'town' ? towns : ground).postMessage({ ...job.ask, id });
  }

  private answer({ id, reply, error }: { id: number; reply?: Reply; error?: string }): void {
    const job = this.running.get(id);
    this.running.delete(id);
    if (!job) return;
    if (reply) {
      this.ready = true;
      this.trouble = 0;
      job.done(reply);
    } else {
      this.failed.set(job.key, performance.now() + 20000);
      // no connection: ask again less and less often
      if (++this.trouble > 4) this.restUntil = performance.now() + Math.min(120000, 4000 * this.trouble);
      if (this.trouble === 5) console.warn('The live map does not answer', error);
    }
    this.planned = 0;
  }

  /** Once a frame: where you are, how high and how fast. `px`: points along the side of a picture of the ground. */
  update(at: Geo & { up: number; speed: number; heading: number }, land: string, px: number): void {
    this.px = this.texture ? this.px : px;
    // the connection is gone, and you have left what was fetched: made-up houses are better than none
    if (this.ready && this.trouble > 4 && !this.holds(...spot(at))) this.ready = false;
    const now = performance.now();
    if (now < this.planned || now < this.restUntil) return;
    this.planned = now + 300;
    this.clock++;
    const busy = new Set([...this.running.values()].map((j) => j.key));
    const jobs = this.plan(at, land).filter((j) => !busy.has(j.key) && !((this.failed.get(j.key) ?? 0) > now)).sort((a, b) => a.rank - b.rank);
    for (const j of jobs.slice(0, Math.max(0, (this.ready ? AT_ONCE : 2) - this.running.size))) this.start(j);
    if (!this.globe && !jobs.length && !this.running.size && !this.trouble && this.workers.length) this.ahead(at, now);
  }

  private aheadAt = 0;
  private aheadKey = '';
  /** Nothing else to do: streets, houses and heights of where you will be soon, or of what lies below you, come onto the device. */
  private ahead(at: Geo & { up: number; speed: number; heading: number }, now: number): void {
    if (now < this.aheadAt || (navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
    this.aheadAt = now + 1000;
    const keys = keysAhead(at, this.round);
    if (!keys.length || keys[0] === this.aheadKey) return;
    this.aheadKey = keys[0];
    this.workers[1].postMessage({ kind: 'ahead', keys });
  }

  /** Does the map have the streets or the houses of this spot? */
  private holds(u: number, v: number): boolean {
    if (this.towns.has(`13/${Math.floor(u * 8192)}/${Math.floor(v * 8192)}`)) return true;
    return this.shown.slice(0, 3).some((s) => s && u > s.u && v > s.v && u < s.u + s.side && v < s.v + s.side);
  }

  /** Heights round a place, for before you come down there. Gives up after `ms`. */
  async scout(at: Geo, land: string, ms: number): Promise<void> {
    const until = performance.now() + ms;
    const here = { ...at, up: 0, speed: 0, heading: 0 };
    const near = (): boolean => {
      const [u, v] = spot(at);
      return this.relief.levels.every((m) => (m.at(u, v), m.sure > 0.9));
    };
    while (performance.now() < until && !near()) {
      this.planned = 0;
      this.update(here, land, this.px);
      await new Promise((r) => setTimeout(r, 60));
    }
  }

  private plan(at: Geo & { up: number; speed: number; heading: number }, land: string): Job[] {
    const jobs: Job[] = [];
    const [u, v] = spot(at);
    const k = Math.cos(at.lat * RAD);
    /** a metre here, as part of the whole map */
    const m = 1 / (this.round * k);
    this.relief.levels.forEach((mosaic, i) => {
      const worth = this.reach[i];
      if (at.up > worth.up || at.speed > worth.speed) return;
      if (mosaic.centre(u, v)) this.news.push({ u: -1, v: -1, side: 3, level: i }); // everything may have changed
      for (const t of mosaic.missing(u, v)) {
        const wide = 1 / 2 ** mosaic.z / m;
        if (t.far * wide > worth.far + wide * 0.7) continue;
        const key = `r${mosaic.z}/${t.x}/${t.y}`;
        jobs.push({
          key, rank: [0, 0.6, 0.9, 1.2][i] + t.far * 2, ask: { kind: 'relief', z: mosaic.z, x: t.x, y: t.y, n: mosaic.n },
          done: (r) => {
            if (r.kind !== 'relief' || !mosaic.add(t.x, t.y, r.heights)) return;
            const [a, b, side] = mosaic.square(t.x, t.y);
            // the edges of its neighbours change too
            this.news.push({ u: a - side * 0.17, v: b - side * 0.17, side: side * 1.34, level: i });
          },
        });
      }
    });
    // pictures are drawn a little ahead of you
    const ahead = Math.min(1, at.speed / 300);
    const last = this.panes.length - 1;
    this.panes.forEach((w, level) => {
      if (at.up > w.up || at.speed > w.speed) return;
      const lead = 0.35 * w.half * ahead * m;
      const [cu, cv] = [u + Math.sin(at.heading) * lead, v - Math.cos(at.heading) * lead];
      const s = this.shown[level];
      const pending = this.waiting.some((p) => p.level === level) || this.upload?.level === level;
      const side = 2 * w.half * m;
      if (pending || (s && s.land === land && Math.max(Math.abs(s.u + s.side / 2 - u), Math.abs(s.v + s.side / 2 - v)) < 0.3 * w.half * m)) return;
      const next: Shown = { u: cu - side / 2, v: cv - side / 2, side, layer: 0, land, mask: null, maskPx: 0 };
      jobs.push({
        key: `g${level}`, rank: s ? 0.5 + 0.2 * level : [0.5, 0.8, 1.6, 3][last - level],
        ask: { kind: 'ground', level, window: { x: next.u, y: next.v, side, metres: 2 * w.half }, px: this.px, zooms: w.zooms, land },
        done: (r) => {
          if (r.kind !== 'ground') return;
          [next.mask, next.maskPx] = [r.mask, r.maskPx];
          this.waiting.push({ level, next, pixels: r.pixels });
        },
      });
    });
    if (this.globe) return jobs;
    if (at.up < 2600 && at.speed < 1500) this.wantTowns(jobs, 13, FAR_TOWNS, u, v, m, 1.2, land);
    if (at.up < 1500 && at.speed < 420) this.wantTowns(jobs, 14, NEAR_TOWNS, u, v, m, 1.5, land);
    for (const [key, t] of this.towns) if (this.towns.size > 40 && t.used < this.clock - 200) this.towns.delete(key);
    return jobs;
  }

  /** Tiles of houses within `reach` metres. */
  private wantTowns(jobs: Job[], z: number, reach: number, u: number, v: number, m: number, rank: number, land: string): void {
    const n = 2 ** z;
    const r = reach * m;
    for (let y = Math.max(0, Math.floor((v - r) * n)); y <= Math.min(n - 1, Math.floor((v + r) * n)); y++)
      for (let i = Math.floor((u - r) * n); i <= Math.floor((u + r) * n); i++) {
        const x = ((i % n) + n) % n;
        const far = Math.hypot(Math.max(0, Math.abs((i + 0.5) / n - u) - 0.5 / n), Math.max(0, Math.abs((y + 0.5) / n - v) - 0.5 / n));
        if (far > r) continue;
        const key = `${z}/${x}/${y}`;
        const had = this.towns.get(key);
        if (had) {
          had.used = this.clock;
          continue;
        }
        jobs.push({ key, rank: rank + (1.5 * far) / r, ask: { kind: 'town', z, x, y, land }, done: (reply) => reply.kind === 'town' && this.towns.set(key, { key, z, x, y, reply, used: this.clock }) });
      }
  }

  /** in how many pieces a picture goes to the graphics card: more on a slow machine */
  slices = 4;

  /** The pictures of the ground, for the shaders. Sends a new one to the graphics card in strips, one in each frame. */
  picture(renderer: WebGLRenderer): DataArrayTexture {
    const { px } = this;
    if (!this.texture) {
      this.texture = new DataArrayTexture(null, px, px, this.panes.length + 1);
      const t = this.texture;
      [t.minFilter, t.magFilter, t.generateMipmaps, t.colorSpace, t.anisotropy] = [LinearMipmapLinearFilter, LinearFilter, true, NoColorSpace, Math.min(3, renderer.capabilities.getMaxAnisotropy())];
      t.format = this.deep === 1 ? RedFormat : RGBAFormat;
      t.needsUpdate = true;
      t.source.dataReady = false; // only room for it: there is nothing to send yet
      renderer.initTexture(t);
    }
    const job = (this.upload ??= ((w) => (w ? { ...w, row: 0 } : null))(this.waiting.shift()));
    if (job) {
      const rows = px / this.slices;
      const strip = new DataTexture(job.pixels.subarray(job.row * px * this.deep, (job.row + rows) * px * this.deep) as Uint8Array<ArrayBuffer>, px, rows, this.deep === 1 ? RedFormat : RGBAFormat);
      strip.unpackAlignment = 1;
      const last = job.row + rows >= px;
      this.texture.generateMipmaps = last;
      renderer.copyTextureToTexture(strip, this.texture, new Box3(new Vector3(), new Vector3(px, rows, 1)), new Vector3(0, job.row, this.spare));
      this.texture.generateMipmaps = true;
      strip.dispose();
      job.row += rows;
      if (last) {
        const old = this.shown[job.level];
        job.next.layer = this.spare;
        this.spare = old?.layer ?? this.free(job.next.layer);
        this.shown[job.level] = job.next;
        this.version++;
        this.upload = null;
      }
    }
    return this.texture;
  }
  private free(taken: number): number {
    const used = new Set([taken, ...this.shown.flatMap((s) => (s ? [s.layer] : []))]);
    for (let i = this.panes.length; i >= 0; i--) if (!used.has(i)) return i;
    return 0;
  }

  /** The squares that are shown now, finest first. */
  get squares(): readonly (Shown | null)[] {
    return this.shown;
  }

  /** What covers a spot near you: something built or water, woods, water; null: not known. */
  cover(u: number, v: number): { taken: boolean; wood: boolean; water: boolean } | null {
    for (const s of [this.shown[0], this.shown[1]]) {
      if (!s?.mask) continue;
      const [a, b] = [(u - s.u) / s.side, (v - s.v) / s.side];
      if (a <= 0 || b <= 0 || a >= 1 || b >= 1) continue;
      const k = 4 * (Math.floor(b * s.maskPx) * s.maskPx + Math.floor(a * s.maskPx));
      return { taken: s.mask[k] > 100, wood: s.mask[k + 1] > 100, water: s.mask[k + 2] > 200 };
    }
    return null;
  }

  /** You are on another world now: give back the room on the graphics card. What was fetched stays. */
  rest(): void {
    this.texture?.dispose();
    this.texture = null;
    this.upload = null;
    this.waiting.length = 0;
    this.shown.fill(null);
    this.spare = this.panes.length;
  }

  stop(): void {
    for (const w of this.workers) w.terminate();
    this.workers.length = 0;
    this.running.clear();
  }
}

/** Tiles to have ready: a few squares round the places you reach in 6, 15 and 30 s. Too fast or too high, and there is no telling where that is. */
export function keysAhead(at: Geo & { up: number; speed: number; heading: number }, round: number): string[] {
  if (at.up > 40000 || at.speed > 2500) return [];
  const [u, v] = spot(at);
  const m = 1 / (round * Math.cos(at.lat * RAD));
  const out = new Set<string>();
  for (const s of at.speed > 20 ? [6, 15, 30] : [0]) {
    const far = at.speed * s * m;
    const [a, b] = [u + Math.sin(at.heading) * far, v - Math.cos(at.heading) * far];
    for (const [theme, z, r] of [['buildings', 14, 1], ['transportation', 14, 1], ['base', 13, 1], ['transportation', 13, 1], ['buildings', 13, 1], ['heights', 12, 1], ['base', 12, 0], ['transportation', 12, 0], ['heights', 10, 0], ['base', 10, 0], ['transportation', 10, 0]] as const) {
      const n = 2 ** z;
      for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
        const [x, y] = [(((Math.floor(a * n) + i) % n) + n) % n, Math.floor(b * n) + j];
        if (y >= 0 && y < n) out.add(`${theme}/${z}/${x}/${y}`);
      }
    }
  }
  return [...out];
}

/** null where the page may not fetch. */
export const live: LiveMap | null = import.meta.env.VITE_HOST_API || typeof Worker === 'undefined' ? null : new LiveMap(() => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }));

const others = new Map<GlobeName, LiveMap>();
/** The same for the Moon and Mars. */
export function liveGlobe(name: GlobeName): LiveMap | null {
  if (!live) return null;
  let m = others.get(name);
  if (!m) others.set(name, (m = new LiveMap(() => new Worker(new URL('./globeWorker.ts', import.meta.url), { type: 'module' }), GLOBES[name])));
  return m;
}
/** All but this one give back their room on the graphics card. */
export function onlyLive(m: LiveMap | null): void {
  for (const o of [live, ...others.values()]) if (o !== m) o?.rest();
}
