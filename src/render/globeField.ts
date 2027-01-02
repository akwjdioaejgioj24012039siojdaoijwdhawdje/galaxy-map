import type { Geo, Patch } from '../data/earth';
import type { GlobeMap } from '../data/globe';
import type { Terrain } from '../data/ground';
import { liveGlobe, type LiveMap } from '../live/liveMap';
import { HeightField } from './terrain';

export const globeTerrain = (name: 'Moon' | 'Mars'): Terrain => ({ hills: 0, mountains: 0, rough: 0, craters: name === 'Moon' ? 0.85 : 0.22, dunes: name === 'Mars' ? 2.2 : 0, terraces: 0, cracks: 0, sea: null, rocks: name === 'Moon' ? 0.5 : 0.8 });

/** How wide the made-up craters are, m: only those too small for the measured heights. */
const SMALL = { Moon: [300, 150, 76, 38, 18, 8], Mars: [44, 13] };
const LOST = { Moon: [5200, 1900, 640], Mars: [5200, 1900, 640, 210] };

/** The land of the real Moon or Mars. Its heights are measured (src/live/globes.ts); while they are on their way, and without a connection, the large shapes come from
 *  the map in the page and everything smaller than some 10 km is made up. Bumps and craters finer than the measured points are always made up. They depend on the
 *  place on the globe alone. */
export class GlobeField extends HeightField {
  readonly live: LiveMap | null;
  /** the height that counts as 0 here, m */
  readonly level: number;
  private readonly name: 'Moon' | 'Mars';
  /** where machines stand: no made-up bumps under their feet */
  calm: readonly { x: number; z: number }[] = [];

  constructor(readonly map: GlobeMap, readonly patch: Patch) {
    super(globeTerrain(map.name), 2203);
    this.name = map.name;
    this.live = liveGlobe(map.name);
    this.level = Math.round(map.height((patch.at.lon + 180) / 360, 0.5 - patch.at.lat / 180));
  }

  /** On the map of the whole world: turns from 180° west, and from the north on a Mercator map. */
  spot(x: number, z: number): [number, number] {
    const p = this.patch;
    const round = 2 * Math.PI * p.r;
    const u = (p.x0 + x / p.k) / round + 0.5;
    return [u - Math.floor(u), (p.z0 + z / p.k) / round + 0.5];
  }

  override height(x: number, z: number): number {
    const p = this.patch;
    const [a, b] = [p.x0 + x / p.k, p.z0 + z / p.k];
    const [u, v] = this.spot(x, z);
    const rough = (): number => this.map.height(u, this.north(b)) + this.calmed(x, z, this.rough(a, b), (c, d) => this.rough(c, d), this.keptRough);
    const h = (this.live ? this.live.relief.height(u, v, rough, () => true) : rough()) - this.level;
    return h + this.calmed(x, z, this.small(a, b), (c, d) => this.small(c, d), this.keptSmall);
  }

  /** Bumps and craters finer than the measured points. */
  private small(a: number, b: number): number {
    const craters = (this.name === 'Moon' ? 1.35 : 1) * this.patch.k * this.craters(a, b, SMALL[this.name], 3);
    if (this.name === 'Moon') return craters + 2.6 * this.fbm(a / 130, b / 130, 3) + 0.3 * this.noise(a / 9, b / 9);
    return craters + 1.3 * this.fbm(a / 46, b / 46, 3) + 0.24 * this.noise(a / 5, b / 5);
  }

  /** 0..1 from the north, on the map in the page. */
  private north(b: number): number {
    return 0.5 - Math.atan(Math.sinh(-b / this.patch.r)) / Math.PI;
  }

  /** Near a machine, what is made up takes the value it has under it: gentle ground, and no pillar or pit where a made-up crater would be. */
  private calmed(x: number, z: number, made: number, at: (a: number, b: number) => number, kept: Map<object, number>): number {
    for (const c of this.calm) {
      const d = Math.hypot(x - c.x, z - c.z);
      if (d > 260) continue;
      let own = kept.get(c);
      if (own === undefined) kept.set(c, (own = at(this.patch.x0 + c.x / this.patch.k, this.patch.z0 + c.z / this.patch.k)));
      const t = Math.max(0, (d - 14) / 246);
      made = own + (made - own) * t * t * (3 - 2 * t);
    }
    return made;
  }
  private readonly keptSmall = new Map<object, number>();
  private readonly keptRough = new Map<object, number>();

  /** What would fit between the points of the map in the page. */
  private rough(a: number, b: number): number {
    const t = a / (2 * Math.PI * this.patch.r) + 0.5;
    const [u, v] = [t - Math.floor(t), this.north(b)];
    const h = this.map.height(u, v);
    // as rugged as the land round it
    const d = 1 / 720;
    const wild = Math.min(900, Math.abs(this.map.height(u + d > 1 ? u - 1 + d : u + d, v) - h) + Math.abs(this.map.height(u, v + d) - h));
    return (60 + 0.7 * wild) * this.fbm(a / 4300 + 3.1, b / 4300 - 7.7, 5) + 0.5 * wild * (this.ridges(a / 6100, b / 6100, 5) - 0.5) + this.craters(a, b, LOST[this.name], 0);
  }

  geo(x: number, z: number): Geo {
    return this.patch.geo(x, z);
  }

  /** On this spot, or a flatter one near it. */
  override landingSpot(): [number, number] {
    let best: [number, number] = [0, 0];
    let score = Infinity;
    for (let i = 0; i < 300; i++) {
      const [a, r] = [i * 2.39996, 30 * Math.sqrt(i) * (1 + i / 60)];
      const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
      const s = 5 * this.slope(x, z, 6) + i * 0.004;
      if (s < score) [best, score] = [[x, z], s];
    }
    return best;
  }
}
