import { beforeAll, describe, expect, it, vi } from 'vitest';
import { Ray, Vector3 } from 'three';
import type { GenStar } from '../gen/sectors';

// the layer draws its highlight ring on a 2D canvas; node has no DOM
beforeAll(() => {
  const ctx = new Proxy({}, { get: () => () => {}, set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
});

const { SectorLayer } = await import('./sectorLayer');

const star = (id: string, pos: [number, number, number], absMag: number): GenStar => ({
  id,
  pos,
  massSun: 1,
  teff: 5772,
  absMag,
  bpRp: 0.82,
  spect: 'G2V',
});

function layerWith(stars: GenStar[]) {
  const layer = new SectorLayer(1, () => 0);
  // one chunk holding these stars (pick only reads the chunk centre and stars)
  (layer as unknown as { chunks: Map<string, unknown> }).chunks.set('25,0,0', {
    c: [5100, 100, 100],
    signature: 'x',
    stars,
    points: null,
  });
  return layer;
}

describe('SectorLayer.pick', () => {
  const ray = new Ray(new Vector3(5000, 100, 100), new Vector3(1, 0, 0));

  it('skips stars too faint to be drawn and prefers the brightest', () => {
    const layer = layerWith([
      star('GEN-a', [5100, 100.05, 100], 10), // m = 15
      star('GEN-b', [5100, 100.3, 100], 1), // m = 6
      star('GEN-c', [5100, 100.2, 100], 3), // m = 8
    ]);
    const hit = layer.pick(ray, 0.004);
    expect(hit?.star.id).toBe('GEN-b');
    expect(hit!.mag).toBeCloseTo(6, 1);
  });

  it('returns null when only invisible stars are in the cone', () => {
    expect(layerWith([star('GEN-a', [5100, 100.05, 100], 10)]).pick(ray, 0.004)).toBeNull();
  });
});
