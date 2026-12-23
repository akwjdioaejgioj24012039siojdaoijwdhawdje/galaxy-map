import type { PlanetClass } from '../core/planetClass';
import type { PlanetLook } from '../render/planetMaterial';

export type RGB = [number, number, number];

/** Shape of the ground (heights in metres). */
export interface Terrain {
  hills: number;
  mountains: number;
  rough: number;
  /** 0..1: how thickly craters lie */
  craters: number;
  dunes: number;
  /** cliffs in steps, 0..1 */
  terraces: number;
  /** long cracks in ice: depth */
  cracks: number;
  /** surface of the water or lava, or null */
  sea: number | null;
  /** 0..1 how many loose rocks */
  rocks: number;
}

/** Air as seen from the ground. */
export interface Air {
  /** 0 none (black sky at noon) .. 1 a full daytime sky */
  density: number;
  zenith: RGB;
  horizon: RGB;
  sunset: RGB;
  /** how far you can see, km */
  view: number;
  /** cloud cover 0..1 */
  clouds: number;
  cloudColour: RGB;
}

const NO_AIR: Air = { density: 0, zenith: [0, 0, 0], horizon: [0, 0, 0], sunset: [0, 0, 0], view: 400, clouds: 0, cloudColour: [1, 1, 1] };

const ROCKY: Terrain = { hills: 70, mountains: 480, rough: 1.5, craters: 1, dunes: 0, terraces: 0, cracks: 0, sea: null, rocks: 0.8 };

const BY_CLASS: Partial<Record<PlanetClass, Partial<Terrain>>> = {
  lava: { hills: 45, mountains: 620, craters: 0, rough: 2, sea: -14 },
  'hot-rocky': { craters: 0.7, mountains: 420, terraces: 0.3 },
  desert: { hills: 35, mountains: 520, craters: 0, dunes: 15, terraces: 0.75, rocks: 0.45 },
  'temperate-rocky': { hills: 85, mountains: 1150, craters: 0, rough: 1.1, sea: -6, rocks: 0.35 },
  ocean: { hills: 65, mountains: 420, craters: 0, rough: 1, sea: 3, rocks: 0.4 },
  ice: { hills: 45, mountains: 260, craters: 0.3, cracks: 26, rough: 1, rocks: 0.5 },
};

const BY_NAME: Record<string, Partial<Terrain>> = {
  Mercury: { mountains: 380 },
  Venus: { hills: 40, mountains: 300, craters: 0, rough: 0.9, terraces: 0.25, rocks: 1 },
  Mars: { hills: 40, mountains: 420, craters: 0.45, dunes: 2.2, terraces: 0.6, rocks: 0.9, sea: null, cracks: 0 },
  Pluto: { hills: 40, mountains: 900, craters: 0.3, cracks: 10 },
  Moon: { rough: 0.8, mountains: 420, hills: 60 },
  Io: { hills: 25, mountains: 900, craters: 0, terraces: 0.3, rocks: 0.4 },
  Europa: { hills: 14, mountains: 0, craters: 0.05, cracks: 34, rocks: 0.5 },
  Enceladus: { hills: 25, mountains: 60, craters: 0.35, cracks: 40, rocks: 0.4 },
  Titan: { hills: 22, mountains: 260, craters: 0, dunes: 22, rocks: 0.5, rough: 0.6 },
  Triton: { hills: 30, mountains: 120, craters: 0.1, cracks: 14 },
};

/** Ground of a body. `radiusKm` limits the relief of tiny ones. */
export function terrainOf(cls: PlanetClass, name: string | null, radiusKm: number): Terrain {
  const t: Terrain = { ...ROCKY, ...(name ? undefined : BY_CLASS[cls]), ...(name === 'Earth' ? BY_CLASS['temperate-rocky'] : undefined), ...(name ? BY_NAME[name] : undefined) };
  const cap = Math.min(1, (radiusKm * 1000 * 0.05) / Math.max(1, t.mountains));
  if (cap < 1) {
    t.mountains *= cap;
    t.hills *= Math.max(cap, 0.25);
  }
  return t;
}

const mix = (a: RGB, b: RGB, k: number): RGB => a.map((v, i) => v + (b[i] - v) * k) as RGB;
const scale = (a: RGB, k: number): RGB => a.map((v) => Math.min(1, v * k)) as RGB;

const AIR: Record<string, Air> = {
  Earth: { density: 1, zenith: [0.13, 0.31, 0.68], horizon: [0.62, 0.77, 0.92], sunset: [1, 0.5, 0.22], view: 60, clouds: 0.45, cloudColour: [1, 1, 1] },
  Venus: { density: 1, zenith: [0.78, 0.5, 0.2], horizon: [0.86, 0.6, 0.3], sunset: [0.8, 0.4, 0.15], view: 4, clouds: 1, cloudColour: [0.88, 0.62, 0.3] },
  // dust makes the day butterscotch and, near the setting Sun, blue
  Mars: { density: 0.9, zenith: [0.5, 0.38, 0.28], horizon: [0.83, 0.65, 0.47], sunset: [0.5, 0.66, 0.9], view: 22, clouds: 0, cloudColour: [1, 1, 1] },
  Titan: { density: 1, zenith: [0.52, 0.3, 0.08], horizon: [0.68, 0.43, 0.14], sunset: [0.6, 0.3, 0.08], view: 7, clouds: 1, cloudColour: [0.6, 0.36, 0.1] },
  Pluto: { density: 0.07, zenith: [0.1, 0.2, 0.5], horizon: [0.45, 0.65, 1], sunset: [0.5, 0.7, 1], view: 200, clouds: 0, cloudColour: [1, 1, 1] },
  Triton: { density: 0.04, zenith: [0.1, 0.2, 0.5], horizon: [0.5, 0.65, 1], sunset: [0.5, 0.7, 1], view: 200, clouds: 0, cloudColour: [1, 1, 1] },
};

/** Air of a body: known for our own planets, guessed from the look of the others. */
export function airOf(look: Pick<PlanetLook, 'atmosphere' | 'atmStrength' | 'clouds' | 'cloudColor'> | null, solarName: string | null): Air {
  if (solarName) return AIR[solarName] ?? NO_AIR;
  if (!look || look.atmStrength < 0.15) return NO_AIR;
  const density = Math.min(1, look.atmStrength * 1.15);
  const a = look.atmosphere;
  const top = Math.max(...a);
  return {
    density,
    zenith: scale(a, 0.6 / top),
    horizon: mix(scale(a, 0.85 / top), [0.9, 0.9, 0.9], 0.4),
    sunset: a[2] > a[0] ? [1, 0.5, 0.25] : mix(a, [1, 0.35, 0.15], 0.5),
    view: 15 + 45 * (1 - Math.min(1, look.atmStrength)) + (look.clouds > 0 ? 20 : 0),
    clouds: look.clouds,
    cloudColour: look.cloudColor,
  };
}

/** What the air is, for our own planets. */
export const AIR_TEXT: Record<string, string> = {
  Earth: 'nitrogen and oxygen', Venus: 'crushing carbon dioxide', Mars: 'very thin carbon dioxide', Titan: 'thick nitrogen', Pluto: 'a trace of nitrogen', Triton: 'a trace of nitrogen',
};

/** Surface gravity, in Earths, from mass (Earths) and radius (km). */
export const gravityOf = (massE: number, radiusKm: number): number => massE / (radiusKm / 6371) ** 2;

/** Rough mass (Earths) of a small body from its size and what it is made of. */
export const massFromSize = (radiusKm: number, densityGcc: number): number => ((radiusKm / 6371) ** 3 * densityGcc) / 5.51;
