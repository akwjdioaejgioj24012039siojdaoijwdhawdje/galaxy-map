/** Planet type from what is known (radius, mass, equilibrium temperature). Pure, never throws. */

export type PlanetClass =
  | 'lava'
  | 'hot-rocky'
  | 'desert'
  | 'temperate-rocky'
  | 'ocean'
  | 'ice'
  | 'sub-neptune'
  | 'ice-giant'
  | 'gas-giant'
  | 'hot-jupiter'
  | 'unknown-rocky';

export const PLANET_CLASS_LABELS: Record<PlanetClass, string> = {
  lava: 'Lava world',
  'hot-rocky': 'Hot rocky planet',
  desert: 'Desert world',
  'temperate-rocky': 'Temperate rocky planet',
  ocean: 'Ocean world',
  ice: 'Ice world',
  'sub-neptune': 'Sub-Neptune',
  'ice-giant': 'Ice giant',
  'gas-giant': 'Gas giant',
  'hot-jupiter': 'Hot Jupiter',
  'unknown-rocky': 'Rocky planet (little known)',
};

const SOLAR_TYPES: Record<string, string> = {
  Mercury: 'Terrestrial planet', Venus: 'Terrestrial planet', Earth: 'Terrestrial planet', Mars: 'Terrestrial planet',
  Jupiter: 'Gas giant', Saturn: 'Gas giant', Uranus: 'Ice giant', Neptune: 'Ice giant', Pluto: 'Dwarf planet',
};

/** Fixed factual type of a Solar System body (no "est."); null for anything else. */
export function solarTypeLabel(name: string): string | null {
  return Object.hasOwn(SOLAR_TYPES, name) ? SOLAR_TYPES[name] : null;
}

export interface PlanetFacts {
  radiusE: number | null;
  massE: number | null;
  teqK: number | null;
}

const known = (v: number | null | undefined): v is number => v !== null && v !== undefined && Number.isFinite(v) && v > 0;

/** Radius (Earth radii) from mass (Earth masses), after Chen & Kipping (2017, "Probabilistic Forecasting of
 *  the Masses and Radii of Other Worlds"): Terran, Neptunian and Jovian power laws. */
export function radiusFromMass(massE: number): number {
  if (massE < 2.04) return massE ** 0.279;
  if (massE < 132) return 0.808 * massE ** 0.589;
  return 17.739 * massE ** -0.044;
}

function rockyByTemperature(teq: number, size: number | null): PlanetClass {
  if (teq > 1000) return 'lava';
  if (teq >= 500) return 'hot-rocky';
  if (teq >= 320) return 'desert';
  if (teq >= 230) return size !== null && size >= 1.2 ? 'ocean' : 'temperate-rocky';
  return 'ice';
}

/** Class rules: size = radius, else radius from mass. >= 6 R⊕ giant (hot Jupiter above 1000 K); 2.5-6 R⊕
 *  ice giant below 200 K else sub-Neptune; 1.6-2.5 R⊕ ocean below 350 K else sub-Neptune; smaller (or size
 *  unknown) rocky by temperature. Missing temperature: giants and Neptunes keep their cold default, rocky
 *  planets are "unknown-rocky". */
export function classifyPlanet(p: PlanetFacts): PlanetClass {
  const size = known(p.radiusE) ? p.radiusE : known(p.massE) ? radiusFromMass(p.massE) : null;
  const teq = known(p.teqK) ? p.teqK : null;
  if (size !== null && size >= 6) return teq !== null && teq > 1000 ? 'hot-jupiter' : 'gas-giant';
  if (size !== null && size >= 2.5) return teq !== null && teq < 200 ? 'ice-giant' : 'sub-neptune';
  if (size !== null && size >= 1.6) return teq !== null && teq < 350 ? 'ocean' : 'sub-neptune';
  if (teq === null) return 'unknown-rocky';
  return rockyByTemperature(teq, size);
}

/** 32-bit FNV-1a hash of a planet name: the seed of its generated look. */
export function planetSeed(name: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) {
    h ^= name.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
