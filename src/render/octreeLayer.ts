import { Group, type PerspectiveCamera, type Points, Ray, Vector3, type ShaderMaterial } from 'three';
import { fetchBinary } from '../data/binary';
import { absMagFromQ, decodeNode, NODE_STAR_BYTES, type DecodedStars } from '../data/decode';
import { selectNodes, type OctreeManifest } from '../data/octree';
import { createStarPoints, FALLBACK_ABS_MAG, STREAM_MAG_LIMIT } from './starMaterial';
import { ConePick } from './pickCone';
import { gaiaDirection } from '../core/healpix';
import { START } from './quality';

const BASE = 'data/gaia/';
const UPDATE_MS = 250;
const MAX_CONCURRENT = 6;
const LRU_FACTOR = 1.5;
const RETRY_MS = 5000;
/** circumscribed-sphere radius / cube half-size (sqrt 3, plus 1% slack for float32 positions on the faces) */
const CUBE_TO_SPHERE = Math.sqrt(3) * 1.01;

/** Slack for a Gaia id's direction (rad): the pixel is 50 arcseconds wide, and stars move. */
const ID_CONE = 0.0006;

function anyInCone(pos: Float32Array, cone: ConePick): boolean {
  for (let i = 0; i < pos.length; i += 3) if (cone.offer(pos[i], pos[i + 1], pos[i + 2], 0, Infinity)) return true;
  return false;
}

interface Loaded {
  stars: DecodedStars;
  points: Points;
  n: number;
}

export interface OctreePick {
  nodeId: string;
  index: number;
  /** apparent magnitude from the ray origin */
  mag: number;
}

/** Streams Gaia octree nodes around the camera. Add `layer.group` to the scene. */
export class OctreeLayer {
  readonly group = new Group();
  manifest: OctreeManifest | null = null;
  /** Most stars to select at once. */
  maxStars = START.maxStars;
  /** Called whenever the set of loaded nodes changes. */
  onChange: (() => void) | null = null;

  private readonly loaded = new Map<string, Loaded>(); // insertion order = LRU order (oldest first)
  private readonly inflight = new Map<string, AbortController>();
  /** Pack files (each holds several nodes), kept once downloaded so nodes can reload without the network. */
  private readonly packs = new Map<number, Promise<ArrayBuffer>>();
  private readonly idPacks = new Map<number, Promise<ArrayBuffer>>();
  private readonly failedAt = new Map<string, number>();
  private wanted: string[] = [];
  private wantedSet = new Set<string>();
  private lastUpdate = -Infinity;
  private disposed = false;
  private fade = 1;

  constructor(private pixelRatio = 1, private readonly now: () => number = () => performance.now()) {}

  /** Fetch the manifest; resolves once nodes can be selected. */
  async init(): Promise<void> {
    const res = await fetch(`${BASE}manifest.json`);
    if (!res.ok) throw new Error(`octree manifest: HTTP ${res.status}`);
    this.manifest = (await res.json()) as OctreeManifest;
  }

  /** Stars drawn now: nodes kept in memory for later are not. */
  get shownStarCount(): number {
    let t = 0;
    for (const l of this.loaded.values()) if (l.points.visible) t += l.n;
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

  /** Layer opacity (0..1, see realStarFade); at ~0 the layer is not drawn at all. */
  setFade(f: number): void {
    this.fade = f;
    this.group.visible = f > 0.001;
    for (const l of this.loaded.values()) (l.points.material as ShaderMaterial).uniforms.uFade.value = f;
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
      maxStars: this.maxStars,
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
    let changed = false;
    for (const [id, l] of this.loaded) {
      const show = this.wantedSet.has(id);
      if (l.points.visible !== show) changed = true;
      l.points.visible = show;
    }
    if (changed) this.onChange?.();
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
      const { p, o, n, c, h } = this.manifest!.nodes[id];
      const pack = await this.fetchPack(p);
      // dropped while downloading: never half-load
      if (ac.signal.aborted || this.inflight.get(id) !== ac || this.disposed) return;
      if (pack.byteLength < o + n * NODE_STAR_BYTES) throw new Error(`pack ${p} is truncated`);
      this.inflight.delete(id);
      this.addNode(id, decodeNode(pack, o, n, c, h));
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

  /** Shared by every node in the pack, so it is not aborted when one of them is no longer wanted. */
  private fetchPack(p: number): Promise<ArrayBuffer> {
    let pack = this.packs.get(p);
    if (!pack) {
      pack = fetchBinary(`${BASE}p_${p}.bin`);
      pack.catch(() => this.packs.delete(p)); // allow a retry
      this.packs.set(p, pack);
    }
    return pack;
  }

  private addNode(id: string, stars: DecodedStars): void {
    const node = this.manifest!.nodes[id];
    const points = createStarPoints(stars, {
      pixelRatio: this.pixelRatio,
      magLimit: STREAM_MAG_LIMIT,
      radius: node.h * CUBE_TO_SPHERE,
      origin: node.c, // float64 subtraction: the GPU sees node-local coordinates only
    });
    (points.material as ShaderMaterial).uniforms.uFade.value = this.fade;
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

  /** The visible (apparent mag <= the layer's magLimit) loaded star in the cone of half-angle `maxAngle`
   *  around the ray that looks brightest, then is nearest the ray; or null. Nodes off the cone are skipped. */
  pick(ray: Ray, maxAngle = 0.004): OctreePick | null {
    if (!this.group.visible) return null; // faded out in far views
    const cone = new ConePick(ray, maxAngle);
    let best: OctreePick | null = null;
    for (const [nodeId, { stars, points }] of this.loaded) {
      if (!points.visible) continue;
      const node = this.manifest?.nodes[nodeId];
      if (node && !cone.mayHit(node.c[0], node.c[1], node.c[2], node.h * CUBE_TO_SPHERE)) continue;
      const { pos, absMagQ } = stars;
      for (let i = 0, n = absMagQ.length; i < n; i++) {
        const M = absMagFromQ(absMagQ[i]) ?? FALLBACK_ABS_MAG;
        if (cone.offer(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2], M, STREAM_MAG_LIMIT)) best = { nodeId, index: i, mag: 0 };
      }
    }
    if (best) best.mag = cone.bestMag;
    return best;
  }

  /** Gaia source_ids of a node's stars. They are only needed for a star someone points at, so they are in files of
   *  their own: 8 bytes for the 10 of the star itself. */
  private async idsOf(nodeId: string): Promise<BigUint64Array> {
    const { p, o, n } = this.manifest!.nodes[nodeId];
    let pack = this.idPacks.get(p);
    if (!pack) {
      pack = fetchBinary(`${BASE}i_${p}.bin`);
      pack.catch(() => this.idPacks.delete(p));
      this.idPacks.set(p, pack);
    }
    return new BigUint64Array(await pack, (o / NODE_STAR_BYTES) * 8, n);
  }

  async idOf(nodeId: string, index: number): Promise<bigint> {
    return (await this.idsOf(nodeId))[index];
  }

  /** Loaded star with this Gaia source_id, or null (only loaded nodes are searched). */
  async findById(id: bigint): Promise<{ nodeId: string; index: number } | null> {
    // the id says where in the sky the star is, so only the nodes with a star just there need looking into
    const cone = new ConePick(new Ray(new Vector3(), new Vector3(...gaiaDirection(id)).normalize()), ID_CONE);
    const near = [...this.loaded].filter(([nodeId, { stars }]) => {
      const { c, h } = this.manifest!.nodes[nodeId];
      return cone.mayHit(c[0], c[1], c[2], h * CUBE_TO_SPHERE) && anyInCone(stars.pos, cone);
    });
    const found = await Promise.all(near.map(async ([nodeId]) => ({ nodeId, index: (await this.idsOf(nodeId)).indexOf(id) })));
    return found.find((f) => f.index >= 0) ?? null;
  }

  disposeAll(): void {
    this.disposed = true;
    for (const ac of this.inflight.values()) ac.abort();
    this.inflight.clear();
    this.packs.clear();
    for (const id of [...this.loaded.keys()]) this.dispose(id);
  }
}
