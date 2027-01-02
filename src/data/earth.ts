import { LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, TextureLoader, type Texture } from 'three';
import groundUrl from '../assets/earth/ground.webp?url';
import heightUrl from '../assets/earth/height.webp?url';
import type { RGB } from './ground';
import { fetchBinary } from './binary';
import { EARTH_PLACES, type EarthPlace } from './places';

/** The real Earth to fly over: heights, coasts, colours and towns. The files come from pipeline/earth.py. */

const R = 6371000;
const RAD = Math.PI / 180;
const W = 4096;
const H = 2048;
/** Values of the height map: up to SEA it is water, from LAND on there is land with a height; between them runs the coast. */
const SEA = 100;
const LAND = 130;
export const COAST = 115;

export interface Geo {
  lat: number;
  lon: number;
}
export interface Town extends Geo {
  name: string;
  land: string;
  /** people, thousands */
  people: number;
  /** m */
  radius: number;
}

const wrapLon = (d: number): number => ((((d + 180) % 360) + 360) % 360) - 180;

/** Metres between two places. `r`: radius of the world they are on. */
export function distance(a: Geo, b: Geo, r = R): number {
  const s = Math.sin(((b.lat - a.lat) * RAD) / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(((b.lon - a.lon) * RAD) / 2) ** 2;
  return 2 * r * Math.asin(Math.min(1, Math.sqrt(s)));
}
/** Which way b lies from a: radians from north, clockwise. */
export function bearing(a: Geo, b: Geo): number {
  const d = (b.lon - a.lon) * RAD;
  const [p, q] = [a.lat * RAD, b.lat * RAD];
  return Math.atan2(Math.sin(d) * Math.cos(q), Math.cos(p) * Math.sin(q) - Math.sin(p) * Math.cos(q) * Math.cos(d));
}

/** A flat piece of the Earth around one place: metres with x to the east and z to the south. Directions are right everywhere on it and sizes near the
 *  middle; the ground's own curve is added when it is drawn. */
export class Patch {
  /** true metres per metre at the equator */
  readonly k: number;
  /** the middle, in metres at the equator */
  readonly x0: number;
  readonly z0: number;

  /** `r`: radius of the world, m */
  constructor(readonly at: Geo, readonly r = R) {
    this.k = Math.cos(at.lat * RAD);
    this.x0 = at.lon * RAD * r;
    this.z0 = -Math.asinh(Math.tan(at.lat * RAD)) * r;
  }
  geo(x: number, z: number): Geo {
    return { lat: Math.atan(Math.sinh(-(this.z0 + z / this.k) / this.r)) / RAD, lon: wrapLon((this.x0 + x / this.k) / this.r / RAD) };
  }
  local(g: Geo): [number, number] {
    const lat = Math.max(-85, Math.min(85, g.lat));
    return [wrapLon(g.lon - this.at.lon) * RAD * this.r * this.k, (-Math.asinh(Math.tan(lat * RAD)) * this.r - this.z0) * this.k];
  }
}

export const townRadius = (thousands: number): number => 620 * Math.max(20, thousands) ** 0.36;

export class EarthMap {
  /** towns by squares of 5 degrees */
  private readonly near = new Map<number, Town[]>();

  constructor(
    private readonly v: Uint8Array,
    /** W x H in quarter size: how rugged the land is */
    private readonly rug: Uint8Array,
    /** W x H in an eighth of the size, three bytes each */
    private readonly rgb: Uint8Array,
    readonly picture: Texture | null,
    towns: readonly Town[],
  ) {
    for (const t of towns) {
      const k = this.square(t.lat, t.lon);
      const list = this.near.get(k);
      if (list) list.push(t);
      else this.near.set(k, [t]);
    }
  }

  private square(lat: number, lon: number): number {
    return Math.floor((lat + 90) / 5) * 72 + Math.floor((wrapLon(lon) + 180) / 5);
  }

  /** The height map between its points, without corners. `u`: 0..1 around the Earth from 180° west, `v`: 0..1 from the north. */
  level(u: number, v: number): number {
    const [a, b] = [u * W - 0.5, v * H - 0.5];
    const [i, j] = [Math.round(a), Math.round(b)];
    const [s, t] = [a - i, b - j];
    const [wx0, wx1, wx2] = [0.5 * (0.5 - s) ** 2, 0.75 - s * s, 0.5 * (0.5 + s) ** 2];
    const [wz0, wz1, wz2] = [0.5 * (0.5 - t) ** 2, 0.75 - t * t, 0.5 * (0.5 + t) ** 2];
    const [x0, x1, x2] = [(i - 1 + W) % W, (i + W) % W, (i + 1) % W];
    const row = (y: number): number => {
      const k = Math.min(H - 1, Math.max(0, y)) * W;
      return this.v[k + x0] * wx0 + this.v[k + x1] * wx1 + this.v[k + x2] * wx2;
    };
    return row(j - 1) * wz0 + row(j) * wz1 + row(j + 1) * wz2;
  }

  private soft(map: Uint8Array, w: number, h: number, step: number, off: number, u: number, v: number): number {
    const [a, b] = [u * w - 0.5, Math.min(h - 1.001, Math.max(0, v * h - 0.5))];
    const [i, j] = [Math.floor(a), Math.floor(b)];
    const [s, t] = [a - i, b - j];
    const at = (x: number, y: number): number => map[(Math.min(h - 1, y) * w + ((x + w) % w)) * step + off];
    return (at(i, j) * (1 - s) + at(i + 1, j) * s) * (1 - t) + (at(i, j + 1) * (1 - s) + at(i + 1, j + 1) * s) * t;
  }

  /** Metres between the high and the low ground around here. */
  rugged(u: number, v: number): number {
    return (this.soft(this.rug, W / 4, H / 4, 1, 0, u, v) / 255) ** 2 * 1500;
  }

  static uv(g: Geo): [number, number] {
    return [(((g.lon + 180) / 360) % 1 + 1) % 1, 0.5 - g.lat / 180];
  }

  /** Colour from space, 0..1. */
  colour(g: Geo): RGB {
    const [u, v] = EarthMap.uv(g);
    return [0, 1, 2].map((k) => this.soft(this.rgb, W / 8, H / 8, 3, k, u, v) / 255) as RGB;
  }
  /** 0..1: how green it is. */
  green(g: Geo): number {
    const [r, gr, b] = this.colour(g);
    const l = (r + gr + b) / 3;
    return l > 0.62 ? 0 : Math.min(1, Math.max(0, (gr - Math.max(r * 0.8, b)) / Math.max(0.05, l) * 4));
  }

  isLand(g: Geo): boolean {
    return this.level(...EarthMap.uv(g)) > COAST + 4;
  }
  /** The nearest dry land, or the place itself. */
  ashore(g: Geo): Geo {
    for (let i = 0; i < 2500; i++) {
      const [a, r] = [i * 2.39996, 0.09 * Math.sqrt(i) * (1 + i / 250)];
      const at = { lat: Math.max(-82, Math.min(82, g.lat + Math.sin(a) * r)), lon: wrapLon(g.lon + (Math.cos(a) * r) / Math.max(0.1, Math.cos(g.lat * RAD))) };
      if (this.isLand(at)) return at;
    }
    return g;
  }

  /** The country here: that of the nearest town. */
  landAt(g: Geo): string {
    for (const reach of [150000, 600000]) {
      const near = this.towns(g, reach).reduce<{ town: Town; far: number } | null>((a, b) => (!a || b.far - b.town.radius < a.far - a.town.radius ? b : a), null);
      if (near) return near.town.land;
    }
    return '';
  }

  /** Towns within about `reach` metres, nearest first. */
  towns(g: Geo, reach: number): { town: Town; far: number }[] {
    const span = Math.ceil(reach / 555000) || 1;
    const out: { town: Town; far: number }[] = [];
    for (let i = -span; i <= span; i++)
      for (let j = -span; j <= span; j++)
        for (const town of this.near.get(this.square(Math.max(-89, Math.min(89, g.lat + i * 5)), g.lon + j * 5)) ?? []) {
          const far = distance(g, town);
          if (far < reach) out.push({ town, far });
        }
    return out.sort((a, b) => a.far - b.far);
  }
}

/** Height (m) that a value of the map stands for, before hills and valleys are added; below 0 under water. */
export function heightOf(v: number): number {
  if (v < COAST) return -3 - (COAST - v) * 1.6 - Math.max(0, SEA - v) * 9;
  return v < LAND ? ((v - COAST) / (LAND - COAST)) * 9 : 9 + ((v - LAND) / 125) ** 2 * 7000;
}

/** The places nearest first. */
export const placesNear = (g: Geo): { place: EarthPlace; far: number }[] => EARTH_PLACES.map((place) => ({ place, far: distance(g, place) })).sort((a, b) => a.far - b.far);

let map: EarthMap | null = null;
let loading: Promise<EarthMap> | null = null;
/** The map, once loaded. */
export const earthMap = (): EarthMap | null => map;

async function pixels(url: string, w: number, h: number): Promise<Uint8ClampedArray> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`map of the Earth: HTTP ${r.status}`);
  const bitmap = await createImageBitmap(await r.blob());
  const c = document.createElement('canvas');
  [c.width, c.height] = [w, h];
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  return g.getImageData(0, 0, w, h).data;
}

export function loadEarth(): Promise<EarthMap> {
  return (loading ??= (async () => {
    const [high, colour, picture, towns] = await Promise.all([
      pixels(heightUrl, W, H + 512),
      pixels(groundUrl, W / 8, H / 8),
      new TextureLoader().loadAsync(groundUrl),
      fetchBinary('data/towns.bin').then(async (b) => (await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).json()) as { lands: string[]; towns: [string, number, number, number, number][] }),
    ]);
    picture.colorSpace = NoColorSpace;
    picture.flipY = false;
    picture.needsUpdate = true;
    picture.wrapS = RepeatWrapping;
    picture.magFilter = LinearFilter;
    picture.minFilter = LinearMipmapLinearFilter;
    picture.anisotropy = 4;
    const v = new Uint8Array(W * H);
    for (let i = 0; i < v.length; i++) v[i] = high[i * 4];
    const rug = new Uint8Array((W / 4) * (H / 4));
    for (let j = 0; j < H / 4; j++) for (let i = 0; i < W / 4; i++) rug[j * (W / 4) + i] = high[((H + j) * W + i) * 4];
    const rgb = new Uint8Array((colour.length / 4) * 3);
    for (let i = 0; i < colour.length / 4; i++) for (let k = 0; k < 3; k++) rgb[i * 3 + k] = colour[i * 4 + k];
    return (map = new EarthMap(v, rug, rgb, picture, towns.towns.map(([name, land, lat, lon, people]) => ({ name, land: towns.lands[land], lat, lon, people, radius: townRadius(people) }))));
  })().catch((err) => {
    loading = null;
    throw err;
  }));
}
