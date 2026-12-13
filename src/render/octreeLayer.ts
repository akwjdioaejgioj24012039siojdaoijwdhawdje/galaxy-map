import { Group, type PerspectiveCamera, type Points, type Ray, type ShaderMaterial } from 'three';
import { decodeStars, type DecodedStars } from '../data/decode';
import { selectNodes, type OctreeManifest } from '../data/octree';
import { createStarPoints } from './starMaterial';

const BASE = 'data/octree/';
const UPDATE_MS = 250;
const MAX_CONCURRENT = 6;
const LRU_FACTOR = 1.5;
const RETRY_MS = 5000;

interface Loaded {
  stars: DecodedStars;
  points: Points;
  n: number;
}

export interface OctreePick {
  nodeId: string;
  index: number;
}

/** Streams Gaia octree nodes around the camera. Add `layer.group` to the scene. */
export class OctreeLayer {
  readonly group = new Group();
  manifest: OctreeManifest | null = null;
  /** Called whenever the set of loaded nodes changes. */
  onChange: (() => void) | null = null;

  private readonly loaded = new Map<string, Loaded>(); // insertion order = LRU order (oldest first)
  private readonly inflight = new Map<string, AbortController>();
  private readonly failedAt = new Map<string, number>();
  private wanted: string[] = [];
  private wantedSet = new Set<string>();
  private lastUpdate = -Infinity;
  private disposed = false;

  constructor(private pixelRatio = 1, private readonly now: () => number = () => performance.now()) {}

  /** Fetch the manifest; resolves once nodes can be selected. */
  async init(): Promise<void> {
    const res = await fetch(`${BASE}manifest.json`);
    if (!res.ok) throw new Error(`octree manifest: HTTP ${res.status}`);
    this.manifest = (await res.json()) as OctreeManifest;
  }

  get loadedStarCount(): number {
    let t = 0;
    for (const l of this.loaded.values()) t += l.n;
    return t;
  }
  get loadedNodeCount(): number {
    return this.loaded.size;
  }
  get inflightCount(): number {
    return this.inflight.size;
  }

  setPixelRatio(pr: number): void {
    this.pixelRatio = pr;
    for (const l of this.loaded.values()) (l.points.material as ShaderMaterial).uniforms.uPixelRatio.value = pr;
  }

  /** Throttled (250 ms): reselect nodes for this camera and start fetching what is missing. */
  update(camera: PerspectiveCamera, screenH = 720): void {
    if (!this.manifest || this.disposed) return;
    const t = this.now();
    if (t - this.lastUpdate < UPDATE_MS) return;
    this.lastUpdate = t;
    const p = camera.position;
    this.wanted = selectNodes(this.manifest, [p.x, p.y, p.z], {
      fovY: (camera.fov * Math.PI) / 180,
      screenH,
    });
    this.wantedSet = new Set(this.wanted);

    // discard results for nodes no longer wanted
    for (const [id, ac] of this.inflight) {
      if (!this.wantedSet.has(id)) {
        ac.abort();
        this.inflight.delete(id);
      }
    }
    for (const id of this.wanted) {
      const l = this.loaded.get(id);
      if (l) {
        // mark as most recently used
        this.loaded.delete(id);
        this.loaded.set(id, l);
      }
    }
    this.pump();
    this.evict();
  }

  private pump(): void {
    for (const id of this.wanted) {
      if (this.inflight.size >= MAX_CONCURRENT) break;
      if (this.loaded.has(id) || this.inflight.has(id)) continue;
      const f = this.failedAt.get(id);
      if (f !== undefined && this.now() - f < RETRY_MS) continue;
      void this.fetchNode(id);
    }
  }

  private async fetchNode(id: string): Promise<void> {
    const ac = new AbortController();
    this.inflight.set(id, ac);
    try {
      const res = await fetch(`${BASE}n_${id}.bin`, { signal: ac.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = await res.arrayBuffer();
      // dropped while downloading: never half-load
      if (ac.signal.aborted || this.inflight.get(id) !== ac || this.disposed) return;
      this.inflight.delete(id);
      this.addNode(id, decodeStars(buf, 24));
    } catch (err) {
      if (this.inflight.get(id) === ac) this.inflight.delete(id);
      if (ac.signal.aborted) return;
      this.failedAt.set(id, this.now());
      console.error(`octree node ${id} failed to load`, err);
    }
    if (!this.disposed) {
      this.pump();
      this.evict();
    }
  }

  private addNode(id: string, stars: DecodedStars): void {
    const node = this.manifest!.nodes[id];
    const points = createStarPoints(stars, {
      pixelRatio: this.pixelRatio,
      magLimit: 9,
      origin: node.c, // float64 subtraction: the GPU sees node-local coordinates only
    });
    this.group.add(points);
    this.loaded.set(id, { stars, points, n: stars.bpRpQ.length });
    this.onChange?.();
  }

  /** Keep at most 1.5x the wanted count, dropping least-recently-wanted nodes first. */
  private evict(): void {
    const cap = Math.ceil(this.wanted.length * LRU_FACTOR);
    let changed = false;
    for (const id of this.loaded.keys()) {
      if (this.loaded.size <= cap) break;
      if (this.wantedSet.has(id)) continue;
      this.dispose(id);
      changed = true;
    }
    if (changed) this.onChange?.();
  }

  private dispose(id: string): void {
    const l = this.loaded.get(id);
    if (!l) return;
    this.group.remove(l.points);
    l.points.geometry.dispose();
    (l.points.material as ShaderMaterial).dispose();
    this.loaded.delete(id);
  }

  /** Loaded node data (absolute scene positions), for picking and labelling. */
  getNode(id: string): DecodedStars | undefined {
    return this.loaded.get(id)?.stars;
  }

  /** Nearest loaded star to the ray within `maxAngle` radians, or null. */
  pick(ray: Ray, maxAngle = 0.004): OctreePick | null {
    const o = ray.origin;
    const d = ray.direction;
    const tan2 = Math.tan(maxAngle) ** 2;
    let best: OctreePick | null = null;
    let bestAng = Infinity;
    for (const [nodeId, { stars }] of this.loaded) {
      const pos = stars.pos;
      for (let i = 0, n = stars.bpRpQ.length; i < n; i++) {
        const dx = pos[i * 3] - o.x;
        const dy = pos[i * 3 + 1] - o.y;
        const dz = pos[i * 3 + 2] - o.z;
        const along = dx * d.x + dy * d.y + dz * d.z;
        if (along <= 0) continue;
        const r2 = dx * dx + dy * dy + dz * dz - along * along;
        const a2 = r2 / (along * along); // tan^2 of the angle off the ray
        if (a2 < tan2 && a2 < bestAng) {
          bestAng = a2;
          best = { nodeId, index: i };
        }
      }
    }
    return best;
  }

  disposeAll(): void {
    this.disposed = true;
    for (const ac of this.inflight.values()) ac.abort();
    this.inflight.clear();
    for (const id of [...this.loaded.keys()]) this.dispose(id);
  }
}
