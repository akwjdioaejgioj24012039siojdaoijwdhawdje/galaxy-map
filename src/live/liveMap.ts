import { Box3, DataArrayTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, Vector3, type WebGLRenderer } from 'three';
import type { Geo } from '../data/earth';
import { Relief } from './relief';
import type { Ask, GroundZooms, Reply, TownReply } from './worker';

/** The real map of the Earth, fetched while you fly: which pieces are wanted now, and those that are here. One for the whole page; what stands on
 *  the ground is put up by liveTowns.ts. Left out where a page may not fetch anything (VITE_HOST_API), and quiet without a connection. */

const RAD = Math.PI / 180;
/** metres round the equator */
export const ROUND = 2 * Math.PI * 6371000;

/** Pictures of the ground, the finest first: metres to each side, tiles they are drawn from, and up to which height and speed they are worth it. */
const WINDOWS: readonly { half: number; zooms: GroundZooms; up: number; speed: number }[] = [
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
  readonly relief = new Relief();
  /** pieces of land whose heights have just become known; each view reads on from where it was */
  readonly news: (Square & { level: number })[] = [];
  readonly towns = new Map<string, TownTile>();
  /** the map has answered: from now on nothing is made up near you */
  ready = false;
  /** goes up when another picture of the ground is shown */
  version = 0;
  private readonly shown: (Shown | null)[] = WINDOWS.map(() => null);
  private texture: DataArrayTexture | null = null;
  private spare = WINDOWS.length;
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

  constructor(private readonly make: () => Worker) {}

  /** The nearest free worker does it. */
  private start(job: Job): void {
    if (!this.workers.length) this.workers.push(this.make(), this.make());
    const [ground, towns] = this.workers;
    for (const w of this.workers) w.onmessage ??= (e: MessageEvent<{ id: number; reply?: Reply; error?: string }>) => this.answer(e.data);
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
      if (this.trouble === 5) console.warn('The live map of the Earth does not answer', error);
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
    const m = 1 / (ROUND * k);
    this.relief.levels.forEach((mosaic, i) => {
      if (i === 2 && (at.up > 7000 || at.speed > 2500)) return;
      if (mosaic.centre(u, v)) this.news.push({ u: -1, v: -1, side: 3, level: i }); // everything may have changed
      const reach = i === 1 ? 24000 : Infinity;
      for (const t of mosaic.missing(u, v)) {
        const wide = 1 / 2 ** mosaic.z / m;
        if (t.far * wide > reach + wide * 0.7) continue;
        const key = `r${mosaic.z}/${t.x}/${t.y}`;
        jobs.push({
          key, rank: [0, 0.6, 0.9][i] + t.far * 2, ask: { kind: 'relief', z: mosaic.z, x: t.x, y: t.y, n: mosaic.n },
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
    WINDOWS.forEach((w, level) => {
      if (at.up > w.up || at.speed > w.speed) return;
      const lead = 0.35 * w.half * ahead * m;
      const [cu, cv] = [u + Math.sin(at.heading) * lead, v - Math.cos(at.heading) * lead];
      const s = this.shown[level];
      const pending = this.waiting.some((p) => p.level === level) || this.upload?.level === level;
      const side = 2 * w.half * m;
      if (pending || (s && s.land === land && Math.max(Math.abs(s.u + s.side / 2 - u), Math.abs(s.v + s.side / 2 - v)) < 0.3 * w.half * m)) return;
      const next: Shown = { u: cu - side / 2, v: cv - side / 2, side, layer: 0, land, mask: null, maskPx: 0 };
      jobs.push({
        key: `g${level}`, rank: s ? 0.5 + 0.2 * level : [3, 1.6, 0.8, 0.5][level],
        ask: { kind: 'ground', level, window: { x: next.u, y: next.v, side, metres: 2 * w.half }, px: this.px, zooms: w.zooms, land },
        done: (r) => {
          if (r.kind !== 'ground') return;
          [next.mask, next.maskPx] = [r.mask, r.maskPx];
          this.waiting.push({ level, next, pixels: r.pixels });
        },
      });
    });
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

  /** The pictures of the ground, for the shaders. Sends a new one to the graphics card in strips, one in each frame. */
  picture(renderer: WebGLRenderer): DataArrayTexture {
    const { px } = this;
    if (!this.texture) {
      this.texture = new DataArrayTexture(null, px, px, WINDOWS.length + 1);
      const t = this.texture;
      [t.minFilter, t.magFilter, t.generateMipmaps, t.colorSpace, t.anisotropy] = [LinearMipmapLinearFilter, LinearFilter, true, NoColorSpace, Math.min(8, renderer.capabilities.getMaxAnisotropy())];
      t.needsUpdate = true;
      t.source.dataReady = false; // only room for it: there is nothing to send yet
      renderer.initTexture(t);
    }
    const job = (this.upload ??= ((w) => (w ? { ...w, row: 0 } : null))(this.waiting.shift()));
    if (job) {
      const rows = px / 4;
      const strip = new DataTexture(job.pixels.subarray(job.row * px * 4, (job.row + rows) * px * 4) as Uint8Array<ArrayBuffer>, px, rows);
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
    for (let i = WINDOWS.length; i >= 0; i--) if (!used.has(i)) return i;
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

  stop(): void {
    for (const w of this.workers) w.terminate();
    this.workers.length = 0;
    this.running.clear();
  }
}

/** null where the page may not fetch. */
export const live: LiveMap | null = import.meta.env.VITE_HOST_API || typeof Worker === 'undefined' ? null : new LiveMap(() => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }));
