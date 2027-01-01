import {
  CanvasTexture,
  Group,
  Sprite,
  SpriteMaterial,
  Vector3,
  type PerspectiveCamera,
  type Points,
  type Ray,
  type ShaderMaterial,
} from 'three';
import { driftOf, MOST_DRIFT, storeSpeed, years } from '../core/time';
import { generateSector, genVelocity, SECTOR_SIZE, selectSectors, type GenStar, type SectorIndex } from '../gen/sectors';
import { createStarPoints, STREAM_MAG_LIMIT } from './starMaterial';
import { ConePick } from './pickCone';

/** Generated stars around the camera (far from the Sun), drawn with the shared star shader.
 *  Sectors are selected every 250 ms (or after the camera moved 25 pc), generated nearest-first within a
 *  per-frame budget (<= 32 sectors and ~4 ms), cached LRU, and drawn batched in 4x4x4-sector chunks so the
 *  draw-call count stays small. */

const SELECT_MS = 250;
const RESELECT_MOVE = 25; // pc
const MAX_SECTORS_PER_FRAME = 32;
const MAX_GEN_MS = 4;
const REBUILD_MS = 200;
const CHUNK = 4; // sectors per chunk side
const CACHE_MAX_STARS = 140_000;
const CACHE_MAX_SECTORS = 30_000;

const key = (i: SectorIndex): string => `${i[0]},${i[1]},${i[2]}`;
const chunkOf = (i: SectorIndex): SectorIndex => [Math.floor(i[0] / CHUNK), Math.floor(i[1] / CHUNK), Math.floor(i[2] / CHUNK)];

export interface GenPick {
  star: GenStar;
  /** apparent magnitude from the ray origin */
  mag: number;
}

interface Chunk {
  /** chunk centre, scene pc */
  c: [number, number, number];
  signature: string;
  points: Points | null;
  stars: GenStar[];
  vel: Float32Array;
}

export class SectorLayer {
  readonly group = new Group();
  /** Called when the number of shown stars changes. */
  onChange: (() => void) | null = null;

  private readonly cache = new Map<string, GenStar[]>(); // insertion order = LRU (oldest first)
  private cachedStars = 0;
  private wanted: SectorIndex[] = [];
  private wantedKeys = new Set<string>();
  private pending: SectorIndex[] = []; // wanted, not yet generated (nearest last for pop())
  private readonly chunks = new Map<string, Chunk>();
  private readonly lastCam = new Vector3(NaN, NaN, NaN);
  private lastSelect = -Infinity;
  private lastRebuild = -Infinity;
  private dirty = false;
  private shown = 0;
  private readonly marker: Sprite;

  constructor(
    private pixelRatio = 1,
    private readonly now: () => number = () => performance.now(),
    /** which sectors to show from where */
    private readonly choose: typeof selectSectors = selectSectors,
  ) {
    this.marker = new Sprite(
      new SpriteMaterial({ map: ringTexture(), sizeAttenuation: false, depthTest: false, depthWrite: false, transparent: true }),
    );
    this.marker.scale.setScalar(0.045);
    this.marker.visible = false;
    this.marker.renderOrder = 10;
    this.group.add(this.marker);
  }

  get shownStarCount(): number {
    return this.shown;
  }
  get cachedSectorCount(): number {
    return this.cache.size;
  }
  get pendingSectorCount(): number {
    return this.pending.length;
  }

  setPixelRatio(pr: number): void {
    this.pixelRatio = pr;
    for (const c of this.chunks.values()) if (c.points) (c.points.material as ShaderMaterial).uniforms.uPixelRatio.value = pr;
  }

  update(camera: PerspectiveCamera): void {
    const t = this.now();
    const p = camera.position;
    const moved = !(this.lastCam.distanceTo(p) < RESELECT_MOVE);
    if (moved && t - this.lastSelect >= SELECT_MS) this.select(p, t);

    // generate nearest-first within the frame budget
    const t0 = this.now();
    for (let n = 0; n < MAX_SECTORS_PER_FRAME && this.pending.length; n++) {
      if (n > 0 && this.now() - t0 > MAX_GEN_MS) break;
      const idx = this.pending.pop()!;
      const k = key(idx);
      if (this.cache.has(k)) continue;
      const stars = generateSector(...idx);
      this.cache.set(k, stars);
      this.cachedStars += stars.length;
      this.dirty = true;
    }
    if (this.dirty && (this.pending.length === 0 || t - this.lastRebuild >= REBUILD_MS)) this.rebuild(t);
  }

  private select(p: Vector3, t: number): void {
    this.lastSelect = t;
    this.lastCam.copy(p);
    this.wanted = this.choose([p.x, p.y, p.z]);
    this.wantedKeys = new Set(this.wanted.map(key));
    this.pending = [];
    for (let i = this.wanted.length - 1; i >= 0; i--) {
      const k = key(this.wanted[i]);
      const s = this.cache.get(k);
      if (s) {
        // most recently used
        this.cache.delete(k);
        this.cache.set(k, s);
      } else this.pending.push(this.wanted[i]);
    }
    this.evict();
    this.dirty = true;
  }

  private evict(): void {
    for (const [k, s] of this.cache) {
      if (this.cachedStars <= CACHE_MAX_STARS && this.cache.size <= CACHE_MAX_SECTORS) break;
      if (this.wantedKeys.has(k)) continue;
      this.cache.delete(k);
      this.cachedStars -= s.length;
    }
  }

  /** Regroup the wanted, generated sectors into chunks; rebuild only chunks whose sector set changed. */
  private rebuild(t: number): void {
    this.lastRebuild = t;
    this.dirty = false;
    const groups = new Map<string, { keys: string[]; c: SectorIndex }>();
    for (const idx of this.wanted) {
      const k = key(idx);
      if (!this.cache.has(k)) continue;
      const c = chunkOf(idx);
      const ck = key(c);
      let g = groups.get(ck);
      if (!g) groups.set(ck, (g = { keys: [], c }));
      g.keys.push(k);
    }
    for (const [ck, chunk] of this.chunks) {
      if (!groups.has(ck)) {
        this.disposeChunk(chunk);
        this.chunks.delete(ck);
      }
    }
    let shown = 0;
    for (const [ck, { keys, c }] of groups) {
      const signature = keys.sort().join(';');
      let chunk = this.chunks.get(ck);
      if (!chunk || chunk.signature !== signature) {
        if (chunk) this.disposeChunk(chunk);
        const stars = keys.flatMap((k) => this.cache.get(k)!);
        const vel = Float32Array.from(stars.flatMap((s) => genVelocity(s).map(storeSpeed)));
        chunk = { c: chunkCenter(c), signature, stars, vel, points: stars.length ? this.makePoints(stars, vel, c) : null };
        if (chunk.points) this.group.add(chunk.points);
        this.chunks.set(ck, chunk);
      }
      shown += chunk.stars.length;
    }
    if (shown !== this.shown) {
      this.shown = shown;
      this.onChange?.();
    }
  }

  private makePoints(stars: GenStar[], vel: Float32Array, c: SectorIndex): Points {
    const origin = chunkCenter(c);
    const n = stars.length;
    const pos = new Float32Array(n * 3);
    const bpRpQ = new Uint8Array(n);
    const absMagQ = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const s = stars[i];
      // chunk-local coordinates (float64 subtraction) keep GPU precision, as octree nodes do
      pos[i * 3] = s.pos[0] - origin[0];
      pos[i * 3 + 1] = s.pos[1] - origin[1];
      pos[i * 3 + 2] = s.pos[2] - origin[2];
      bpRpQ[i] = quantize(((s.bpRp + 0.5) / 4.5) * 255);
      absMagQ[i] = quantizeAbsMag(s.absMag);
    }
    const points = createStarPoints({ pos, bpRpQ, absMagQ, vel }, { pixelRatio: this.pixelRatio, magLimit: STREAM_MAG_LIMIT });
    points.position.set(...origin);
    return points;
  }

  private disposeChunk(c: Chunk): void {
    if (!c.points) return;
    this.group.remove(c.points);
    c.points.geometry.dispose();
    (c.points.material as ShaderMaterial).dispose();
  }

  /** The visible (apparent mag <= magLimit, as drawn) shown generated star in the cone of half-angle
   *  `maxAngle` around the ray that looks brightest, then is nearest the ray; or null. */
  pick(ray: Ray, maxAngle = 0.004): GenPick | null {
    const cone = new ConePick(ray, maxAngle);
    const r = CHUNK_RADIUS + (years() ? MOST_DRIFT : 0);
    let best: GenStar | null = null;
    for (const { c, stars, vel } of this.chunks.values()) {
      if (!cone.mayHit(c[0], c[1], c[2], r)) continue;
      for (let i = 0; i < stars.length; i++) {
        const s = stars[i];
        // the magnitude the shader draws (quantized like the GPU attribute)
        if (cone.offer(s.pos[0] + driftOf(vel, i * 3), s.pos[1] + driftOf(vel, i * 3 + 1), s.pos[2] + driftOf(vel, i * 3 + 2), quantizeAbsMag(s.absMag) / 10 - 10, STREAM_MAG_LIMIT)) best = s;
      }
    }
    return best ? { star: best, mag: cone.bestMag } : null;
  }

  /** Show the dashed "generated" ring around a star (hover/selection), or hide it with null. */
  highlight(star: GenStar | null): void {
    this.marker.visible = !!star;
    if (star) this.marker.position.set(...star.pos);
  }

  disposeAll(): void {
    for (const c of this.chunks.values()) this.disposeChunk(c);
    this.chunks.clear();
    this.cache.clear();
    this.cachedStars = 0;
    this.pending = [];
    this.wanted = [];
    this.wantedKeys.clear();
    this.shown = 0;
  }
}

const quantize = (v: number): number => Math.min(254, Math.max(0, Math.round(v)));
const quantizeAbsMag = (m: number): number => quantize((m + 10) * 10);
const CHUNK_SIZE = CHUNK * SECTOR_SIZE;
/** circumscribed-sphere radius of a chunk, with slack */
const CHUNK_RADIUS = CHUNK_SIZE * 0.5 * Math.sqrt(3) * 1.01;
const chunkCenter = (c: SectorIndex): [number, number, number] => [
  (c[0] + 0.5) * CHUNK_SIZE,
  (c[1] + 0.5) * CHUNK_SIZE,
  (c[2] + 0.5) * CHUNK_SIZE,
];

/** Dashed ring in the legend's "generated" colour. */
function ringTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.strokeStyle = '#d9a6ff';
  g.lineWidth = 3;
  g.setLineDash([7, 5]);
  g.beginPath();
  g.arc(32, 32, 26, 0, Math.PI * 2);
  g.stroke();
  return new CanvasTexture(c);
}
