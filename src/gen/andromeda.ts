import { GALACTIC_CENTER_SCENE } from '../core/coords';
import type { GenPlanet } from './planets';
import { GEN_PLANET_FIELDS } from './planets';
import { bpRpFromTeff, type GenStar } from './sectors';

/** The one other galaxy that can be entered. Its place, size, tilt and pattern are real; every single star in it is
 *  invented, and two of them have planets to visit. */

export const ANDROMEDA = 'andromeda-galaxy';

type V3 = [number, number, number];
/** its middle, pc, and where the right side of its picture and its axis point (public/data/galaxies.json, shapes.json) */
export const MIDDLE: V3 = [-374520, -286060, -619020];
export const RIGHT: V3 = [-0.3494, -0.2236, -0.9099];
export const POLE: V3 = [0.62668849, 0.66609979, -0.4043355];
export const RADIUS = 20120;
/** The same, made exactly square to each other (those are rounded): across, up, and the third side. */
const unit = (v: V3): V3 => v.map((c) => c / Math.hypot(...v)) as V3;
const lean = RIGHT[0] * POLE[0] + RIGHT[1] * POLE[1] + RIGHT[2] * POLE[2];
export const UP = unit(POLE);
export const ACROSS = unit(RIGHT.map((c, k) => c - lean * POLE[k]) as V3);
const ASIDE: V3 = [ACROSS[1] * UP[2] - ACROSS[2] * UP[1], ACROSS[2] * UP[0] - ACROSS[0] * UP[2], ACROSS[0] * UP[1] - ACROSS[1] * UP[0]];

/** From a place laid out like our own galaxy (flat in x and z, its middle where the Milky Way has its own), pc, to
 *  the same place in Andromeda. So everything made for the Milky Way can be used there too. */
export function toAndromeda(p: readonly number[]): V3 {
  const [x, y, z] = [0, 1, 2].map((k) => p[k] - GALACTIC_CENTER_SCENE[k]);
  return [0, 1, 2].map((k) => MIDDLE[k] + ACROSS[k] * x + UP[k] * y + ASIDE[k] * z) as V3;
}
export function fromAndromeda(p: readonly number[]): V3 {
  const d = [0, 1, 2].map((k) => p[k] - MIDDLE[k]);
  const along = (a: V3): number => a[0] * d[0] + a[1] * d[1] + a[2] * d[2];
  return [ACROSS, UP, ASIDE].map((a, k) => along(a) + GALACTIC_CENTER_SCENE[k]) as V3;
}

/** distance from the middle and turn (degrees) in the disc, and height above it */
export const inDisc = (R: number, deg: number, up: number): V3 => {
  const a = (deg * Math.PI) / 180;
  const [x, y, z] = GALACTIC_CENTER_SCENE;
  return toAndromeda([x + R * Math.cos(a), y + up, z - R * Math.sin(a)]);
};

/** name, radius and mass (Earth = 1), distance from the star (AU), orbit's stretch */
type Row = [string, number, number, number, number];
function planets(star: { teff: number; massSun: number; radiusSun: number }, rows: Row[]): GenPlanet[] {
  return rows.map(([name, radiusE, massE, aAU, ecc]) => ({
    name, radiusE, massE, aAU, ecc,
    periodD: Number((365.25 * Math.sqrt(aAU ** 3 / star.massSun)).toPrecision(4)),
    teqK: Math.round(star.teff * Math.sqrt((star.radiusSun * 0.00465) / (2 * aAU)) * 0.7 ** 0.25),
    method: null, year: null, est: [...GEN_PLANET_FIELDS],
  }));
}

const gold = { teff: 4950, massSun: 0.8, radiusSun: 0.77 };
const white = { teff: 6750, massSun: 1.45, radiusSun: 1.55 };

/** Named after the parents of Andromeda in the old story, Cassiopeia and Cepheus. */
export const ANDROMEDA_STARS: readonly GenStar[] = [
  {
    // high above the disc: the whole galaxy lies spread out below it
    id: 'M31-cassia', name: 'Cassia', galaxy: ANDROMEDA, pos: inDisc(9500, 205, 6200), massSun: gold.massSun, teff: gold.teff, absMag: 6.1, bpRp: bpRpFromTeff(gold.teff), spect: 'K2V',
    about: 'It stands high above Andromeda, so the whole galaxy hangs in the sky of its planets.',
    planets: planets(gold, [['Ember', 0.9, 0.7, 0.031, 0.01], ['Halcyon', 1.35, 2.3, 0.52, 0.02], ['Verda', 0.97, 0.9, 0.69, 0.03], ['Goliath', 11.2, 320, 3.4, 0.04], ['Rime', 0.6, 0.17, 7.5, 0.1]]),
  },
  {
    id: 'M31-cephea', name: 'Cephea', galaxy: ANDROMEDA, pos: inDisc(10400, 48, 35), massSun: white.massSun, teff: white.teff, absMag: 2.9, bpRp: bpRpFromTeff(white.teff), spect: 'F3V',
    about: 'It sits in the blue ring where Andromeda makes its new stars. From its planets the galaxy is a bright band across the night.',
    planets: planets(white, [['Cinder', 0.7, 0.3, 0.33, 0.06], ['Sirocco', 1.05, 1.1, 0.85, 0.03], ['Azure', 1.45, 2.9, 1.75, 0.02], ['Colossus', 12.1, 540, 5.6, 0.05], ['Mistral', 4.2, 18, 12.5, 0.06]]),
  },
];

export const andromedaStar = (id: string): GenStar | undefined => ANDROMEDA_STARS.find((s) => s.id === id);
