import { describe, expect, it } from 'vitest';
import { Ray, Vector3 } from 'three';
import { pickAngle, pickHyg, pickStar, type PickSources } from './picking';
import type { DecodedStars } from '../data/decode';
import type { OctreeLayer } from '../render/octreeLayer';
import type { SectorLayer } from '../render/sectorLayer';
import type { SystemLayer } from '../render/systemLayer';

const q = (M: number) => Math.round((M + 10) * 10);
const ray = new Ray(new Vector3(0, 0, 0), new Vector3(1, 0, 0));
const hyg: DecodedStars = {
  pos: new Float32Array([100, 0.05, 0, 100, 0.3, 0, 100, 0, 2]),
  bpRpQ: new Uint8Array([100, 100, 100]),
  absMagQ: new Uint8Array([q(5), q(2), q(-5)]), // m = 10 (fainter than the HYG limit 8), 7, off-cone
};
const gaiaNode: DecodedStars = {
  pos: new Float32Array([200, 0.4, 0]),
  bpRpQ: new Uint8Array([90]),
  absMagQ: new Uint8Array([q(0)]),
  ids: new BigUint64Array([4472832130942575872n]),
};
const sources = (gaiaMag: number | null, sys = -1): PickSources => ({
  hyg,
  gaia: {
    pick: () => (gaiaMag === null ? null : { nodeId: 'r', index: 0, mag: gaiaMag }),
    getNode: () => gaiaNode,
  } as unknown as OctreeLayer,
  generated: { pick: () => null } as unknown as SectorLayer,
  systems: { pick: () => sys } as unknown as SystemLayer,
});

describe('picking', () => {
  it('8 px at 720 px / 60° is about 6.4 mrad', () => {
    expect(pickAngle(60, 720)).toBeCloseTo((8 * 2 * Math.tan(Math.PI / 6)) / 720, 5);
  });

  it('skips HYG stars fainter than the shader limit', () => {
    expect(pickHyg(hyg, ray, 0.004)).toEqual({ index: 1, mag: expect.closeTo(7, 1) });
  });

  it('takes the brightest visible star across layers', () => {
    expect(pickStar(sources(null), ray, 0.004)).toEqual({ kind: 'hyg', index: 1 });
    expect(pickStar(sources(6.5), ray, 0.004)).toEqual({
      kind: 'gaia',
      id: '4472832130942575872',
      pos: [200, expect.closeTo(0.4, 5), 0],
      absMagQ: q(0),
      bpRpQ: 90,
    });
  });

  it('prefers an exoplanet-host marker in the cone', () => {
    expect(pickStar(sources(6.5, 42), ray, 0.004)).toEqual({ kind: 'system', index: 42 });
  });
});
