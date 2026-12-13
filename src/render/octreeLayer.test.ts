import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BufferGeometry, Float32BufferAttribute, Points, ShaderMaterial, type PerspectiveCamera } from 'three';
import { selectNodes, type OctreeManifest, type OctreeNode } from '../data/octree';

const created: { geometry: BufferGeometry; material: ShaderMaterial; geoDispose: ReturnType<typeof vi.fn>; matDispose: ReturnType<typeof vi.fn> }[] = [];

vi.mock('./starMaterial', () => ({
  createStarPoints: () => {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute([0, 0, 0], 3));
    const material = new ShaderMaterial({ uniforms: { uPixelRatio: { value: 1 } } });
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
          resolve: () => resolve({ ok: true, arrayBuffer: async () => new ArrayBuffer(24) }),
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
