import { COAST, heightOf, type EarthMap, type Geo, type Patch } from '../data/earth';
import type { Terrain } from '../data/ground';
import { live, ROUND } from '../live/liveMap';
import { HeightField } from './terrain';

const R = 6371000;
const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export const earthTerrain = (): Terrain => ({ hills: 0, mountains: 0, rough: 1.1, craters: 0, dunes: 0, terraces: 0, cracks: 0, sea: 0, rocks: 0.12 });

/** The land of the real Earth. With a connection its heights are measured (src/live). Until they are here, and without one, the map knows heights and coasts every 10 km; the hills, valleys and bays between are made up to fit how rugged
 *  each region is. They depend on the place on Earth alone, so they stay the same from whichever side you come. */
export class EarthField extends HeightField {
  constructor(readonly map: EarthMap, readonly patch: Patch) {
    super(earthTerrain(), 1759);
  }

  override height(x: number, z: number): number {
    if (!live) return this.rough(x, z);
    const { map, patch: p } = this;
    const u = (p.x0 + x / p.k) / ROUND + 0.5;
    const w = u - Math.floor(u);
    const b = p.z0 + z / p.k;
    const h = live.relief.height(w, 0.5 + b / ROUND, () => this.rough(x, z), () => map.level(w, 0.5 - Math.atan(Math.sinh(-b / R)) / Math.PI) >= 128);
    // what is finer than the measured points: bumps in the grass
    return h > 1.6 ? h + 0.5 * Math.min(1, h - 1.6) * (this.noise(x / 34, z / 34) + 0.3 * this.noise(x / 7, z / 7)) : h;
  }

  /** Made up between the points of the coarse map. */
  private rough(x: number, z: number): number {
    const { map, patch: p } = this;
    // metres at the equator
    const [a, b] = [p.x0 + x / p.k, p.z0 + z / p.k];
    const u = a / (2 * Math.PI * R) + 0.5;
    const v = 0.5 - Math.atan(Math.sinh(-b / R)) / Math.PI;
    const w = u - Math.floor(u);
    let level = map.level(w, v);
    if (level < 88) return heightOf(level);
    // bays and headlands
    const shore = 1 - Math.min(1, Math.abs(level - COAST) / 17);
    if (shore > 0) level += shore * (11 * this.noise(a / 5200, b / 5200) + 6 * this.noise(a / 1700 + 3, b / 1700) + 2.5 * this.noise(a / 430, b / 430 + 7));
    if (level < COAST) return heightOf(level);
    const land = smooth(COAST, 131, level);
    const wild = map.rugged(w, v);
    let h = heightOf(level);
    // one relief for mountains, with ridges and valleys between them, and a gentle one for everything else
    const peaks = smooth(110, 700, wild);
    if (peaks > 0) h += land * peaks * wild * 1.15 * (this.ridges(a / 8800 + 1.3, b / 8800 + 8.1, 7) - 0.52);
    h += land * (14 + 0.2 * Math.min(500, wild)) * this.fbm(a / 2600 + 3.1, b / 2600 - 7.7, 4);
    h += land * 1.1 * (this.fbm(a / 34, b / 34, 2) + 0.2 * this.noise(a / 5, b / 5));
    return Math.max(h, 0.9 + 2.2 * land);
  }

  geo(x: number, z: number): Geo {
    return this.patch.geo(x, z);
  }
  /** On this spot, or if that is too wet or steep on a better one near it. */
  override landingSpot(): [number, number] {
    let best: [number, number] = [0, 0];
    let score = Infinity;
    for (let i = 0; i < 400; i++) {
      const [a, r] = [i * 2.39996, 40 * Math.sqrt(i) * (1 + i / 60)];
      const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
      const s = 5 * this.slope(x, z, 6) + i * 0.004 + (this.height(x, z) < 3 ? 9 : 0);
      if (s < score) [best, score] = [[x, z], s];
    }
    return best;
  }
}
