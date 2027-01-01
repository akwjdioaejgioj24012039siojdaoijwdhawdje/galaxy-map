/** Dwarf planets, asteroids, comets and interstellar visitors shown in the Solar System view.
 *  Orbits: osculating elements (JPL, as collected in Stellarium's minor-body file), ecliptic J2000. */
export type SmallKind = 'dwarf' | 'asteroid' | 'comet' | 'visitor' | 'craft';

import { isVoyager, voyage } from '../core/voyage';
import { CRAFT_M, SPACECRAFT, type CraftFacts } from './spacecraft';

export interface SmallBody {
  /** made by people */
  craft?: CraftFacts;
  name: string;
  alt?: string[];
  kind: SmallKind;
  /** closest distance to the Sun (AU) and eccentricity (above 1: passing through once) */
  q: number;
  e: number;
  /** degrees: inclination, longitude of the ascending node, argument of perihelion */
  inc: number;
  node: number;
  peri: number;
  /** where it starts, days from its closest approach */
  t0: number;
  /** size as text */
  size: string;
  /** axis ratios (y = the axis it spins on) */
  shape?: [number, number, number];
  /** round enough to draw like a moon; others are drawn as rocks */
  round?: boolean;
  /** rock outline: made of two lumps [x, radius] along its length, or a spinning top */
  form?: 'two-lobes' | 'top';
  colour: [number, number, number];
  found: string;
  about: string;
}

const day = (y: number): number => y * 365.25;

export const SMALL_BODIES: readonly SmallBody[] = [
  { name: 'Ceres', kind: 'dwarf', q: 2.5455, e: 0.0796, inc: 10.588, node: 80.25, peri: 73.3, t0: 900, size: '940 km wide', round: true, colour: [0.42, 0.4, 0.38], found: '1801, by Giuseppe Piazzi',
    about: 'The biggest thing in the asteroid belt, and the only dwarf planet this side of Neptune. Its bright spots are salt.' },
  { name: 'Vesta', kind: 'asteroid', q: 2.1486, e: 0.0902, inc: 7.144, node: 103.7, peri: 151.54, t0: 100, size: '525 km wide', round: true, shape: [1.08, 0.86, 1.05], colour: [0.6, 0.57, 0.52], found: '1807, by Heinrich Olbers',
    about: 'The brightest asteroid. A crash near its south pole blew off pieces that still land on Earth as meteorites.' },
  { name: 'Pallas', kind: 'asteroid', q: 2.1311, e: 0.2306, inc: 34.928, node: 172.89, peri: 310.93, t0: 990, size: '510 km wide', shape: [1.08, 0.92, 1], colour: [0.5, 0.5, 0.52], found: '1802, by Heinrich Olbers',
    about: 'Its path is tilted so steeply that spacecraft have never visited. It is covered in craters.' },
  { name: 'Hygiea', kind: 'asteroid', q: 2.807, e: 0.1082, inc: 3.833, node: 283.12, peri: 312.61, t0: 1230, size: '430 km wide', shape: [1.02, 0.97, 1], colour: [0.33, 0.32, 0.31], found: '1849, by Annibale de Gasparis',
    about: 'Dark and almost perfectly round. It may be promoted to dwarf planet one day.' },
  { name: 'Psyche', kind: 'asteroid', q: 2.5306, e: 0.1343, inc: 3.097, node: 150.01, peri: 229.75, t0: 206, size: '280 km long', shape: [1.24, 0.78, 1.02], colour: [0.62, 0.57, 0.52], found: '1852, by Annibale de Gasparis',
    about: 'Rich in metal, maybe part of the core of a planet that never finished. A NASA spacecraft with the same name is on its way there.' },
  { name: 'Eros', kind: 'asteroid', q: 1.1332, e: 0.2228, inc: 10.828, node: 304.27, peri: 178.93, t0: -88, size: '34 km long', shape: [1.75, 0.58, 0.6], colour: [0.66, 0.52, 0.4], found: '1898, by Gustav Witt',
    about: 'The first asteroid a spacecraft orbited and landed on: NEAR Shoemaker, in 2001.' },
  { name: 'Bennu', kind: 'asteroid', q: 0.8966, e: 0.2037, inc: 6.033, node: 1.99, peri: 66.37, t0: 160, size: '490 m wide', form: 'top', colour: [0.3, 0.31, 0.33], found: '1999, by the LINEAR survey',
    about: 'A pile of rubble shaped like a spinning top. NASA brought a piece of it to Earth in 2023.' },
  { name: 'Apophis', kind: 'asteroid', q: 0.7461, e: 0.1911, inc: 3.341, node: 203.9, peri: 126.67, t0: -119, size: '340 m wide', shape: [1.35, 0.8, 0.85], colour: [0.58, 0.52, 0.44], found: '2004, at Kitt Peak',
    about: 'On 13 April 2029 it will pass closer to Earth than some satellites. It will miss.' },
  { name: 'Eris', kind: 'dwarf', q: 38.526, e: 0.4343, inc: 43.778, node: 36.06, peri: 150.72, t0: -day(233), size: '2,330 km wide', round: true, colour: [0.86, 0.86, 0.86], found: '2005, by Mike Brown’s team',
    about: 'Heavier than Pluto. Finding it is the reason Pluto stopped being called a planet.' },
  { name: 'Haumea', kind: 'dwarf', q: 34.408, e: 0.1983, inc: 28.208, node: 121.87, peri: 241, t0: -day(109), size: '2,100 km long', round: true, shape: [1.35, 0.68, 1.05], colour: [0.84, 0.86, 0.88], found: '2004, announced in 2005',
    about: 'It spins once in four hours, so fast that it is stretched into an egg.' },
  { name: 'Makemake', kind: 'dwarf', q: 37.963, e: 0.1635, inc: 29.034, node: 79.26, peri: 296.76, t0: day(143), size: '1,430 km wide', round: true, colour: [0.8, 0.62, 0.5], found: '2005, by Mike Brown’s team',
    about: 'A reddish ice world, bright enough to be the easiest to see out there after Pluto.' },
  { name: 'Halley’s Comet', alt: ["Halley's Comet", '1P/Halley', 'Halley'], kind: 'comet', q: 0.5871, e: 0.96728, inc: 162.242, node: 58.86, peri: 111.87, t0: -75, size: '15 km long', shape: [1.55, 0.78, 0.8], colour: [0.2, 0.19, 0.18], found: 'seen since at least 240 BC',
    about: 'It comes back about every 76 years. The last time was 1986, the next is 2061.' },
  { name: '67P/Churyumov–Gerasimenko', alt: ['67P', 'Churyumov-Gerasimenko', 'Rosetta comet'], kind: 'comet', q: 1.21, e: 0.64989, inc: 3.872, node: 36.33, peri: 22.15, t0: -120, size: '4.3 km long', form: 'two-lobes', colour: [0.24, 0.22, 0.2], found: '1969, by Klim Churyumov and Svetlana Gerasimenko',
    about: 'The duck-shaped comet. The Rosetta spacecraft put a lander called Philae on it in 2014.' },
  { name: 'Comet Encke', alt: ['2P/Encke', 'Encke'], kind: 'comet', q: 0.339, e: 0.84711, inc: 11.344, node: 334.01, peri: 187.28, t0: -45, size: '4.8 km wide', shape: [1.2, 0.85, 0.9], colour: [0.2, 0.19, 0.18], found: '1786, by Pierre Méchain',
    about: 'It rounds the Sun every 3.3 years, quicker than any other bright comet.' },
  { name: 'Hale–Bopp', alt: ['Hale-Bopp', 'C/1995 O1'], kind: 'comet', q: 0.9141, e: 0.99508, inc: 89.43, node: 282.47, peri: 130.59, t0: -110, size: '60 km wide', shape: [1.15, 0.9, 1], colour: [0.24, 0.23, 0.22], found: '1995, by Alan Hale and Thomas Bopp',
    about: 'People could see it without a telescope for 18 months. It will be back in about 2,400 years.' },
  { name: 'ʻOumuamua', alt: ['Oumuamua', "'Oumuamua", '1I/ʻOumuamua', '1I'], kind: 'visitor', q: 0.2559, e: 1.2011, inc: 122.74, node: 24.6, peri: 241.81, t0: -60, size: 'about 115 m across', shape: [1.25, 0.24, 1.18], colour: [0.5, 0.33, 0.25], found: '2017, by Robert Weryk with Pan-STARRS 1',
    about: 'The first thing ever seen passing through from another star. It was gone within weeks, and nobody ever saw its shape. A flat pancake fits best.' },
  { name: '2I/Borisov', alt: ['Borisov', 'C/2019 Q4'], kind: 'visitor', q: 2.0065, e: 3.3565, inc: 44.05, node: 308.15, peri: 209.12, t0: -150, size: 'under 500 m wide', shape: [1.1, 0.9, 1], colour: [0.24, 0.22, 0.2], found: '2019, by Gennadiy Borisov',
    about: 'The first comet from another star. An amateur astronomer found it with a telescope he built himself.' },
  { name: '3I/ATLAS', alt: ['ATLAS', 'C/2025 N1', '3I'], kind: 'visitor', q: 1.356, e: 6.14, inc: 175.11, node: 322.15, peri: 128.01, t0: -130, size: 'probably under 1 km wide', shape: [1.1, 0.92, 0.95], colour: [0.26, 0.23, 0.2], found: '2025, by the ATLAS telescope in Chile',
    about: 'The third visitor, and the fastest: over 210,000 km/h relative to the Sun. It may be older than the Solar System.' },
];

/** Everything round the Sun that isn't a planet or a moon, spacecraft too. */
export const LITTLE_ONES: readonly SmallBody[] = [...SMALL_BODIES, ...SPACECRAFT];

export const smallBody = (name: string): SmallBody | undefined => LITTLE_ONES.find((b) => b.name === name);

export const SMALL_KIND: Record<SmallKind, string> = { dwarf: 'Dwarf planet', asteroid: 'Asteroid', comet: 'Comet', visitor: 'Visitor from another star', craft: 'Spacecraft' };

/** Has a tail near the Sun. */
export const hasTail = (b: SmallBody): boolean => b.kind === 'comet' || (b.kind === 'visitor' && b.name !== 'ʻOumuamua');

/** Gaussian gravitational constant: mean motion (rad/day) of a body at 1 AU */
const K = 0.01720209895;
/** AU from the Sun where a visitor's path starts and ends here */
export const VISITOR_EDGE_AU = 32;

const semiMajor = (b: SmallBody): number => Math.abs(b.q / (1 - b.e));

/** Days for one trip round, or null for a visitor. */
export function periodDays(b: SmallBody): number | null {
  return b.e < 1 ? (2 * Math.PI * semiMajor(b) ** 1.5) / K : null;
}

/** Eccentric (or hyperbolic) anomaly for a mean anomaly, by bisection: safe even for e close to 1. */
function solve(e: number, M: number): number {
  const f = e < 1 ? (x: number) => x - e * Math.sin(x) : (x: number) => e * Math.sinh(x) - x;
  let lo = 0;
  let hi = e < 1 ? Math.PI : 12;
  const m = Math.abs(M);
  for (let i = 0; i < 46; i++) {
    const mid = (lo + hi) / 2;
    if (f(mid) < m) lo = mid;
    else hi = mid;
  }
  return Math.sign(M) * lo;
}

/** Position (AU) for eccentric anomaly E, in scene axes: x toward the equinox, y north, z = -ecliptic y. */
function at(b: SmallBody, E: number): [number, number, number] {
  const a = semiMajor(b);
  const [x, y] = b.e < 1
    ? [a * (Math.cos(E) - b.e), a * Math.sqrt(1 - b.e * b.e) * Math.sin(E)]
    : [a * (b.e - Math.cosh(E)), a * Math.sqrt(b.e * b.e - 1) * Math.sinh(E)];
  const rad = Math.PI / 180;
  const [cw, sw] = [Math.cos(b.peri * rad), Math.sin(b.peri * rad)];
  const [cn, sn] = [Math.cos(b.node * rad), Math.sin(b.node * rad)];
  const [ci, si] = [Math.cos(b.inc * rad), Math.sin(b.inc * rad)];
  const u = x * cw - y * sw;
  const v = x * sw + y * cw;
  return [u * cn - v * ci * sn, v * si, -(u * sn + v * ci * cn)];
}

const edge = (b: SmallBody): number => Math.acosh((VISITOR_EDGE_AU / semiMajor(b) + 1) / b.e);

/** A place `au` away toward this point of the sky, in the axes of `at`. */
function heading(ra: number, dec: number, au: number): [number, number, number] {
  const [a, d, o] = [ra, dec, 23.4393].map((v) => (v * Math.PI) / 180);
  const [x, y, z] = [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)];
  return [x * au, (z * Math.cos(o) - y * Math.sin(o)) * au, -(y * Math.cos(o) + z * Math.sin(o)) * au];
}

/** Position (AU) `days` after the view was opened. A visitor that has left comes in again. */
export function smallBodyAt(b: SmallBody, days: number): [number, number, number] {
  if (b.craft?.away) {
    const { ra, dec, au, kmS } = b.craft.away;
    return heading(ra, dec, au + days * kmS * (86400 / 149_597_870.7));
  }
  const n = K / semiMajor(b) ** 1.5;
  const half = b.e < 1 ? Math.PI : b.e * Math.sinh(edge(b)) - edge(b);
  let M = n * (b.t0 + days) + half;
  M = M - 2 * half * Math.floor(M / (2 * half)) - half;
  return at(b, solve(b.e, M));
}

/** The whole path as points (AU), closely spaced near the Sun. */
export function smallBodyPath(b: SmallBody, n = 300): [number, number, number][] {
  if (isVoyager(b.name)) {
    const v = voyage(b.name);
    return v.moments().map((jd) => v.at(jd));
  }
  if (b.craft?.away) return Array.from({ length: 41 }, (_, i) => heading(b.craft!.away!.ra, b.craft!.away!.dec, (b.craft!.away!.au * (i + 0.5)) / 40));
  if (b.craft?.nearEarthKm) return [];
  const max = b.e < 1 ? Math.PI : edge(b);
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = (i / n) * 2 - 1;
    return at(b, max * t);
  });
}

/** Half its size, km: from the words in `size`, or for spacecraft their own. */
export function smallKm(b: SmallBody): number {
  if (b.craft) return CRAFT_M[b.craft.model] / 1000;
  const [, n, unit] = /([\d.,]+) (km|m)\b/.exec(b.size) ?? ['', '1', 'km'];
  return (Number(n.replace(/,/g, '')) / 2) * (unit === 'm' ? 0.001 : 1);
}
