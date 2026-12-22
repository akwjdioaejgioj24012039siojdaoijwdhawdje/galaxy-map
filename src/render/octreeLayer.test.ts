import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BufferGeometry, Float32BufferAttribute, Points, Ray, ShaderMaterial, Vector3, type PerspectiveCamera } from 'three';
import { selectNodes, type OctreeManifest, type OctreeNode } from '../data/octree';

const created: { geometry: BufferGeometry; material: ShaderMaterial; geoDispose: ReturnType<typeof vi.fn>; matDispose: ReturnType<typeof vi.fn> }[] = [];

vi.mock('./starMaterial', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./starMaterial')>()),
  createStarPoints: () => {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute([0, 0, 0], 3));
    const material = new ShaderMaterial({ uniforms: { uPixelRatio: { value: 1 }, uFade: { value: 1 } } });
    const geoDispose = vi.fn();
    const matDispose = vi.fn();
    geometry.dispose = geoDispose as unknown as () => void;
    material.dispose = matDispose as unknown as () => void;
    created.push({ geometry, material, geoDispose, matDispose });
    return new Points(geometry, material);
  },
}));

const { OctreeLayer } = await import('./octreeLayer');

function synth(depth: number): OctreeManifest {
  const nodes: Record<string, OctreeNode> = {};
  const build = (id: string, c: [number, number, number], h: number, d: number): void => {
    const k: string[] = [];
    if (d < depth) {
      for (let i = 0; i < 8; i++) {
        const cc: [number, number, number] = [
          c[0] + (i & 1 ? h / 2 : -h / 2),
          c[1] + (i & 2 ? h / 2 : -h / 2),
          c[2] + (i & 4 ? h / 2 : -h / 2),
        ];
        k.push(id + i);
        build(id + i, cc, h / 2, d + 1);
      }
    }
    nodes[id] = { c, h, n: 1, k };
  };
  build('r', [0, 0, 0], 1000, 0);
  return { half: 1000, nodes };
}

interface Pending {
  url: string;
  signal: AbortSignal;
  resolve: () => void;
}

let pending: Pending[] = [];
let clock = 0;
let manifest: OctreeManifest;
let nodeBuffer: () => ArrayBuffer = () => new ArrayBuffer(24);

/** 24-byte octree records: pos, absolute magnitude (q = (M + 10) * 10), Gaia id. */
function records(stars: { p: [number, number, number]; M: number; id: bigint }[]): ArrayBuffer {
  const buf = new ArrayBuffer(stars.length * 24);
  const dv = new DataView(buf);
  stars.forEach((s, i) => {
    const o = i * 24;
    s.p.forEach((v, k) => dv.setFloat32(o + k * 4, v, true));
    dv.setUint8(o + 12, 100);
    dv.setUint8(o + 13, Math.round((s.M + 10) * 10));
    dv.setUint32(o + 16, Number(s.id & 0xffffffffn), true);
    dv.setUint32(o + 20, Number(s.id >> 32n), true);
  });
  return buf;
}

const cam = (x: number, y: number, z: number) => ({ position: { x, y, z }, fov: 60 }) as unknown as PerspectiveCamera;
const tick = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

/** Resolve every pending node fetch (repeatedly, as completions start new ones) until none are left. */
async function flushAll(): Promise<void> {
  for (let guard = 0; guard < 1000 && pending.length; guard++) {
    const batch = pending;
    pending = [];
    for (const p of batch) p.resolve();
    await tick();
  }
}

async function makeLayer() {
  const layer = new OctreeLayer(1, () => clock);
  await layer.init();
  return layer;
}

beforeEach(() => {
  nodeBuffer = () => new ArrayBuffer(24);
  pending = [];
  clock = 0;
  created.length = 0;
  manifest = synth(4);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: { signal?: AbortSignal }) => {
      if (url.endsWith('manifest.json')) return Promise.resolve({ ok: true, json: async () => manifest });
      // The stub ignores aborts on purpose: a late response must still be discarded by the layer.
      return new Promise((resolve) => {
        pending.push({
          url,
          signal: init!.signal!,
          resolve: () => resolve({ ok: true, arrayBuffer: async () => nodeBuffer() }),
        });
      });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('OctreeLayer streaming', () => {
  it('keeps inflight <= 6 while the camera jumps between far-apart positions', async () => {
    const layer = await makeLayer();
    const a = cam(10, 10, 10);
    const b = cam(-900, -900, -900);
    for (let i = 0; i < 6; i++) {
      layer.update(i % 2 ? b : a);
      expect(layer.inflightCount).toBeLessThanOrEqual(6);
      // complete a few, leave the rest in flight, then jump again
      const some = pending.splice(0, 2);
      for (const p of some) p.resolve();
      await tick();
      expect(layer.inflightCount).toBeLessThanOrEqual(6);
      clock += 300;
    }
    expect(layer.inflightCount).toBeGreaterThan(0);
  });

  it('aborts unwanted fetches and a late response does not load the node', async () => {
    const layer = await makeLayer();
    layer.update(cam(10, 10, 10));
    const first = pending.slice();
    expect(first.length).toBeGreaterThan(0);
    clock += 300;
    layer.update(cam(1e7, 0, 0)); // everything but root becomes unwanted
    const dropped = first.filter((p) => !p.url.endsWith('n_r.bin'));
    expect(dropped.length).toBeGreaterThan(0);
    for (const p of dropped) expect(p.signal.aborted).toBe(true);
    for (const p of first) p.resolve(); // responses arrive anyway
    await tick();
    const wanted = selectNodes(manifest, [1e7, 0, 0], { fovY: Math.PI / 3, screenH: 720 });
    expect(wanted).toEqual(['r']);
    expect(layer.loadedNodeCount).toBeLessThanOrEqual(1);
    expect(layer.group.children.length).toBe(layer.loadedNodeCount);
    expect(created.length).toBe(layer.loadedNodeCount);
  });

  it('keeps loaded nodes <= ceil(1.5 x wanted) after eviction and disposes evicted nodes', async () => {
    const layer = await makeLayer();
    const a: [number, number, number] = [10, 10, 10];
    const b: [number, number, number] = [-990, -990, -990];
    const opts = { fovY: (60 * Math.PI) / 180, screenH: 720 };
    layer.update(cam(...a));
    await flushAll();
    const loadedA = layer.loadedNodeCount;
    expect(loadedA).toBeGreaterThan(1);
    expect(created.length).toBe(loadedA);

    clock += 300;
    layer.update(cam(...b));
    await flushAll();
    const wantedB = selectNodes(manifest, b, opts).length;
    expect(layer.loadedNodeCount).toBeLessThanOrEqual(Math.ceil(wantedB * 1.5));

    // every created-but-no-longer-loaded node was fully disposed; loaded ones were not
    const live = new Set(layer.group.children.map((c) => (c as Points).geometry));
    const evicted = created.filter((c) => !live.has(c.geometry));
    expect(evicted.length).toBeGreaterThan(0);
    for (const c of evicted) {
      expect(c.geoDispose).toHaveBeenCalled();
      expect(c.matDispose).toHaveBeenCalled();
    }
    for (const c of created.filter((c) => live.has(c.geometry))) expect(c.geoDispose).not.toHaveBeenCalled();
    expect(layer.group.children.length).toBe(layer.loadedNodeCount);
  });

  it('disposeAll aborts inflight fetches, disposes everything and ignores late responses', async () => {
    const layer = await makeLayer();
    layer.update(cam(10, 10, 10));
    const early = pending.splice(0, 2);
    for (const p of early) p.resolve();
    await tick();
    const rest = pending.slice();
    layer.disposeAll();
    for (const p of rest) expect(p.signal.aborted).toBe(true);
    for (const p of rest) p.resolve();
    await tick();
    expect(layer.loadedNodeCount).toBe(0);
    expect(layer.inflightCount).toBe(0);
    for (const c of created) expect(c.geoDispose).toHaveBeenCalled();
  });
});

describe('OctreeLayer picking', () => {
  const ray = new Ray(new Vector3(0, 0, 0), new Vector3(1, 0, 0));
  async function loadRoot(stars: Parameters<typeof records>[0]) {
    manifest = synth(0);
    nodeBuffer = () => records(stars);
    const layer = await makeLayer();
    layer.update(cam(0, 0, 0));
    await flushAll();
    expect(layer.loadedNodeCount).toBe(1);
    return layer;
  }

  it('only returns stars bright enough to be drawn, brightest first', async () => {
    const layer = await loadRoot([
      { p: [100, 0.05, 0], M: 10, id: 1n }, // nearest the ray but m = 15: not drawn
      { p: [100, 0.3, 0], M: 0, id: 2n }, // m = 5
      { p: [100, 0.2, 0], M: 2, id: 3n }, // m = 7
      { p: [100, 0, 1], M: -5, id: 4n }, // outside the cone
    ]);
    const hit = layer.pick(ray, 0.004);
    expect(hit).not.toBeNull();
    expect(hit!.index).toBe(1);
    expect(hit!.mag).toBeCloseTo(5, 1);
  });

  it('returns null when every star in the cone is too faint', async () => {
    const layer = await loadRoot([{ p: [100, 0.05, 0], M: 10, id: 1n }]);
    expect(layer.pick(ray, 0.004)).toBeNull();
  });

  it('finds a loaded star by Gaia id', async () => {
    const layer = await loadRoot([
      { p: [1, 2, 3], M: 0, id: 4472832130942575872n },
      { p: [4, 5, 6], M: 0, id: 7n },
    ]);
    expect(layer.findById(4472832130942575872n)).toEqual({ nodeId: 'r', index: 0 });
    expect(layer.findById(123n)).toBeNull();
  });
});

describe('OctreeLayer fade', () => {
  it('applies the far-view fade to loaded and later-loaded nodes, hiding the layer at 0', async () => {
    const layer = await makeLayer();
    layer.update(cam(10, 10, 10));
    await flushAll();
    expect(created.length).toBeGreaterThan(0);
    layer.setFade(0.25);
    for (const c of created) expect(c.material.uniforms.uFade.value).toBe(0.25);
    const before = created.length;
    clock += 300;
    layer.update(cam(-900, -900, -900));
    await flushAll();
    expect(created.length).toBeGreaterThan(before);
    for (const c of created.slice(before)) expect(c.material.uniforms.uFade.value).toBe(0.25);
    expect(layer.group.visible).toBe(true);
    layer.setFade(0);
    expect(layer.group.visible).toBe(false);
  });
});
