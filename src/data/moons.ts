import { moonWay, worldSize } from '../core/scale';

/** The moons that can be visited, innermost first for each planet. Radius (mean) and orbit in km, mass in Earth's Moons, period in days (NASA fact sheets). */
export interface Moon {
  name: string;
  planet: string;
  radiusKm: number;
  massMoons: number;
  orbitKm: number;
  periodD: number;
  /** e.g. "1610, by Galileo Galilei"; null: always known */
  found: string | null;
  /** axis ratios for a moon too small to be round */
  shape?: [number, number, number];
  /** what the map does not show honestly by itself */
  note?: string;
}

const GREY = 'The spacecraft images are black and white; the overall colour is added.';

export const MOONS: readonly Moon[] = [
  { name: 'Moon', planet: 'Earth', radiusKm: 1737.4, massMoons: 1, orbitKm: 384400, periodD: 27.322, found: null },
  { name: 'Phobos', planet: 'Mars', radiusKm: 11.1, massMoons: 1.45e-7, orbitKm: 9376, periodD: 0.319, found: '1877, by Asaph Hall', shape: [1.17, 0.82, 1.03], note: `${GREY} Its lumpy shape is simplified.` },
  { name: 'Deimos', planet: 'Mars', radiusKm: 6.2, massMoons: 2e-8, orbitKm: 23463, periodD: 1.262, found: '1877, by Asaph Hall', shape: [1.2, 0.83, 0.98] },
  { name: 'Io', planet: 'Jupiter', radiusKm: 1821.6, massMoons: 1.22, orbitKm: 421700, periodD: 1.769, found: '1610, by Galileo Galilei' },
  { name: 'Europa', planet: 'Jupiter', radiusKm: 1560.8, massMoons: 0.654, orbitKm: 670900, periodD: 3.551, found: '1610, by Galileo Galilei', note: GREY },
  { name: 'Ganymede', planet: 'Jupiter', radiusKm: 2634.1, massMoons: 2.02, orbitKm: 1070400, periodD: 7.155, found: '1610, by Galileo Galilei' },
  { name: 'Callisto', planet: 'Jupiter', radiusKm: 2410.3, massMoons: 1.47, orbitKm: 1882700, periodD: 16.689, found: '1610, by Galileo Galilei', note: GREY },
  { name: 'Mimas', planet: 'Saturn', radiusKm: 198.2, massMoons: 0.00051, orbitKm: 185539, periodD: 0.942, found: '1789, by William Herschel' },
  { name: 'Enceladus', planet: 'Saturn', radiusKm: 252.1, massMoons: 0.00147, orbitKm: 237948, periodD: 1.37, found: '1789, by William Herschel', note: GREY },
  { name: 'Tethys', planet: 'Saturn', radiusKm: 531.1, massMoons: 0.00841, orbitKm: 294619, periodD: 1.888, found: '1684, by Giovanni Cassini', note: GREY },
  { name: 'Dione', planet: 'Saturn', radiusKm: 561.4, massMoons: 0.0149, orbitKm: 377396, periodD: 2.737, found: '1684, by Giovanni Cassini', note: GREY },
  { name: 'Rhea', planet: 'Saturn', radiusKm: 763.8, massMoons: 0.0314, orbitKm: 527108, periodD: 4.518, found: '1672, by Giovanni Cassini', note: GREY },
  { name: 'Titan', planet: 'Saturn', radiusKm: 2574.7, massMoons: 1.83, orbitKm: 1221870, periodD: 15.945, found: '1655, by Christiaan Huygens', note: 'This is the ground seen in infrared, with colour added. To the eye, Titan is a blank orange haze.' },
  { name: 'Iapetus', planet: 'Saturn', radiusKm: 734.5, massMoons: 0.0246, orbitKm: 3560820, periodD: 79.32, found: '1671, by Giovanni Cassini', note: GREY },
  { name: 'Miranda', planet: 'Uranus', radiusKm: 235.8, massMoons: 0.0009, orbitKm: 129900, periodD: 1.413, found: '1948, by Gerard Kuiper' },
  { name: 'Ariel', planet: 'Uranus', radiusKm: 578.9, massMoons: 0.017, orbitKm: 190900, periodD: 2.52, found: '1851, by William Lassell' },
  { name: 'Umbriel', planet: 'Uranus', radiusKm: 584.7, massMoons: 0.0174, orbitKm: 266000, periodD: 4.144, found: '1851, by William Lassell' },
  { name: 'Titania', planet: 'Uranus', radiusKm: 788.9, massMoons: 0.0463, orbitKm: 436300, periodD: 8.706, found: '1787, by William Herschel' },
  { name: 'Oberon', planet: 'Uranus', radiusKm: 761.4, massMoons: 0.0419, orbitKm: 583500, periodD: 13.463, found: '1787, by William Herschel' },
  { name: 'Proteus', planet: 'Neptune', radiusKm: 210, massMoons: 0.0006, orbitKm: 117647, periodD: 1.122, found: '1989, by Voyager 2', shape: [1.04, 0.95, 1.01] },
  { name: 'Triton', planet: 'Neptune', radiusKm: 1353.4, massMoons: 0.291, orbitKm: 354759, periodD: 5.877, found: '1846, by William Lassell', note: 'Voyager 2 only photographed part of Triton; the rest is filled in.' },
  { name: 'Charon', planet: 'Pluto', radiusKm: 606, massMoons: 0.0216, orbitKm: 19591, periodD: 6.387, found: '1978, by James Christy', note: `${GREY} The far south was in darkness during the flyby and is filled in.` },
];

export const moonsOf = (planet: string): Moon[] => MOONS.filter((m) => m.planet === planet);

/** How many moons each planet has in all (known so far, rounded down where new ones keep being found). */
const TOTAL: Record<string, string> = {
  Mercury: 'none', Venus: 'none', Earth: '1', Mars: '2', Jupiter: 'over 90', Saturn: 'over 270', Uranus: 'over 25', Neptune: 'over 15', Pluto: '5',
};

/** e.g. "over 90, 4 shown"; null for a planet outside the Solar System */
export function moonCountText(planet: string): string | null {
  const total = TOTAL[planet];
  if (!total) return null;
  const n = moonsOf(planet).length;
  return total === 'none' || total === String(n) ? total : `${total}, ${n} shown`;
}

/** Outer edge of Saturn's rings as drawn, in its radii. */
export const SATURN_RINGS = 2.35;

export interface MoonOrbit {
  moon: Moon;
  /** in planet radii */
  orbit: number;
  size: number;
  /** drawn speed, radians per second */
  rate: number;
  phase: number;
}

/** How far moon orbits lean: with the planet's equator, except for ours, which keeps close to the plane of the planets. */
export const moonTilt = (planet: string, tilt: number): number => (planet === 'Earth' ? 0.09 : tilt);

/** A planet's moons, measured by the planet as it is drawn: bigger and closer than they are, but in their true order. How fast they go round is ours too. */
export function moonOrbits(planet: string, planetKm: number): MoonOrbit[] {
  const moons = moonsOf(planet);
  let edge = 0;
  return moons.map((moon, i) => {
    const size = worldSize(moon.radiusKm / planetKm);
    // never so close that two of them could touch
    const orbit = Math.max(edge + size * 1.15, moonWay(moon.orbitKm / planetKm, planet === 'Saturn' ? SATURN_RINGS : 1));
    edge = orbit + size * 1.15;
    return { moon, orbit, size, rate: ((2 * Math.PI) / 240) * (moons[0].periodD / moon.periodD) ** 0.5, phase: i * 2.4 };
  });
}
