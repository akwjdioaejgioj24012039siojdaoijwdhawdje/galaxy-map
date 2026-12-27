import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BufferGeometry, Float32BufferAttribute, Points, Ray, ShaderMaterial, Vector3, type PerspectiveCamera } from 'three';
import { gaiaDirection } from '../core/healpix';
import { MOST_DRIFT, setYears } from '../core/time';
import { selectNodes, type OctreeManifest, type OctreeNode } from '../data/octree';

const created: { geometry: BufferGeometry; material: ShaderMaterial; geoDispose: ReturnType<typeof vi.fn> }[] = [];

vi.mock('./starMaterial', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./starMaterial')>()),
  createStarPoints: (_: unknown, opts: { material: ShaderMaterial }) => {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute([0, 0, 0], 3));
    const { material } = opts; // shared by all nodes
    const geoDispose = vi.fn();
    geometry.dispose = geoDispose as unknown as () => void;
    created.push({ geometry, material, geoDispose });
    return new Points(geometry, material);
  },
}));

const { OctreeLayer } = await import('./octreeLayer');

/** One node per pack, except in the shared-pack test. */
const packOf = new Map<string, number>();

function synth(depth: number): OctreeManifest {
  packOf.clear();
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
    nodes[id] = { c, h, n: 1, k, p: packOf.size, o: 0 };
    packOf.set(id, packOf.size);
  };
  build('r', [0, 0, 0], 1000, 0);
  return { half: 1000, nodes };
}

interface Pending {
  url: string;
  resolve: () => void;
}

let pending: Pending[] = [];
let clock = 0;
let manifest: OctreeManifest;
let nodeBuffer: () => ArrayBuffer = () => new ArrayBuffer(10);

type Star = { p: [number, number, number]; M: number; id: bigint };

/** Octree records of 10 bytes, of stars in the cube round `c` of half-size `h`: see decodeNode. */
function records(stars: Star[], c = [0, 0, 0], h = 1000): ArrayBuffer {
  const dv = new DataView(new ArrayBuffer(stars.length * 10));
  stars.forEach((s, i) => {
    const [x, y, z] = s.p.map((v, k) => BigInt(Math.floor(((v - c[k] + h) / (2 * h)) * 2 ** 21)));
    dv.setBigUint64(i * 10, x | (y << 21n) | (z << 42n), true);
    dv.setUint8(i * 10 + 8, 100);
    dv.setUint8(i * 10 + 9, Math.round((s.M + 10) * 10));
  });
  return dv.buffer;
}
const join = (...parts: ArrayBuffer[]): ArrayBuffer => new Uint8Array(parts.flatMap((p) => [...new Uint8Array(p)])).buffer;
let idBuffer: ArrayBuffer = new ArrayBuffer(0);
/** A pack of ids (see unpackIds), each with its pixel spelled out. */
function idPack(ids: bigint[]): ArrayBuffer {
  const odd = ids.flatMap((id, i) => [i, Number(id >> 35n)]);
  return new Uint32Array([ids.length, ...odd, ...ids.map((id) => (15 * 2 ** 28) + Number((id >> 7n) & 0xfffffffn))]).buffer;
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
  nodeBuffer = () => new ArrayBuffer(10);
  pending = [];
  clock = 0;
  created.length = 0;
  manifest = synth(4);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      if (url.endsWith('manifest.json')) return Promise.resolve({ ok: true, json: async () => manifest });
      // Pack downloads are never aborted: a late response must be discarded by the layer.
      return new Promise((resolve) => {
        pending.push({
          url,
          resolve: () => resolve({ ok: true, json: async () => btoa(String.fromCharCode(...new Uint8Array(/\/n_/.test(url) ? idBuffer : nodeBuffer()))) }),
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

  it('drops unwanted nodes and a late response does not load them', async () => {
    const layer = await makeLayer();
    layer.update(cam(10, 10, 10));
    const first = pending.slice();
    expect(first.length).toBeGreaterThan(0);
    clock += 300;
    layer.update(cam(1e7, 0, 0)); // everything but root becomes unwanted
    expect(first.some((p) => !p.url.endsWith(`p_${packOf.get('r')}.bin.json`))).toBe(true);
    expect(layer.inflightCount).toBeLessThanOrEqual(1);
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
    }
    for (const c of created.filter((c) => live.has(c.geometry))) expect(c.geoDispose).not.toHaveBeenCalled();
    expect(layer.group.children.length).toBe(layer.loadedNodeCount);
  });

  it('disposeAll drops inflight nodes, disposes everything and ignores late responses', async () => {
    const layer = await makeLayer();
    layer.update(cam(10, 10, 10));
    const early = pending.splice(0, 2);
    for (const p of early) p.resolve();
    await tick();
    const rest = pending.slice();
    layer.disposeAll();
    for (const p of rest) p.resolve();
    await tick();
    expect(layer.loadedNodeCount).toBe(0);
    expect(layer.inflightCount).toBe(0);
    for (const c of created) expect(c.geoDispose).toHaveBeenCalled();
  });
});

describe('OctreeLayer packs', () => {
  const twoNodes = (): OctreeManifest => ({
    half: 1000,
    nodes: {
      r: { c: [0, 0, 0], h: 1000, n: 1, k: ['r7'], p: 0, o: 0 },
      r7: { c: [500, 500, 500], h: 500, n: 2, k: [], p: 0, o: 10 },
    },
  });
  const two = [
    { p: [1, 2, 3] as [number, number, number], M: 0, id: 1n },
    { p: [400, 500, 600] as [number, number, number], M: 0, id: 2n },
    { p: [410, 510, 610] as [number, number, number], M: 0, id: 3n },
  ];

  it('downloads a shared pack once and gives each node its own records', async () => {
    const layer = await makeLayer();
    layer.manifest = twoNodes();
    nodeBuffer = () => join(records(two.slice(0, 1)), records(two.slice(1), [500, 500, 500], 500));
    idBuffer = idPack(two.map((s) => s.id * 128n));
    layer.update(cam(10, 10, 10));
    expect(pending.map((p) => p.url)).toEqual(['data/gaia/p_0.bin.json']);
    await flushAll();
    expect(layer.loadedNodeCount).toBe(2);
    layer.update(cam(10, 10, 10));
    expect(layer.shownStarCount).toBe(3);
    const id = layer.idOf('r7', 1);
    expect(pending.map((p) => p.url)).toEqual(['data/gaia/n_0.bin.json']);
    await flushAll();
    expect(await id).toBe(3n * 128n);
  });

  it('rejects a truncated pack instead of half-loading a node', async () => {
    const layer = await makeLayer();
    layer.manifest = twoNodes();
    nodeBuffer = () => records(two.slice(0, 2));
    layer.update(cam(10, 10, 10));
    await flushAll();
    expect(layer.getNode('r')).toBeDefined();
    expect(layer.getNode('r7')).toBeUndefined();
  });
});

describe('OctreeLayer picking', () => {
  const ray = new Ray(new Vector3(0, 0, 0), new Vector3(1, 0, 0));
  async function loadRoot(stars: Parameters<typeof records>[0]) {
    manifest = synth(0);
    manifest.nodes.r.n = stars.length;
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

  it('picks stars where they are at the chosen time', async () => {
    const layer = await loadRoot([{ p: [100, 0, 0], M: 0, id: 1n }]);
    nodeBuffer = () => new Int8Array([0, 127, 0]).buffer; // up, as fast as can be
    const moving = layer.setMoving();
    await flushAll();
    await moving;
    expect(layer.pick(ray, 0.004)).not.toBeNull();
    setYears(100_000);
    try {
      expect(layer.pick(ray, 0.004)).toBeNull();
      const up = new Ray(new Vector3(0, 0, 0), new Vector3(100, MOST_DRIFT, 0).normalize());
      expect(layer.pick(up, 0.004)?.index).toBe(0);
    } finally {
      setYears(0);
    }
  });

  it('finds a loaded star by Gaia id', async () => {
    const id = 4472832130942575872n;
    const layer = await loadRoot([
      { p: [1, 2, 3], M: 0, id: 7n },
      { p: gaiaDirection(id).map((v) => v * 300) as Star['p'], M: 0, id },
    ]);
    idBuffer = idPack([7n * 128n, id]);
    const found = layer.findById(id);
    await flushAll();
    expect(await found).toEqual({ nodeId: 'r', index: 1 });
    expect(await layer.findById(id + 128n)).toBeNull(); // the same place in the sky, another star
    expect(await layer.findById(123n)).toBeNull(); // nothing there: no download needed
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
