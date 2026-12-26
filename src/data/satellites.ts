/** Satellites round the Earth: where they are, and what is known about them. */

const TAU = Math.PI * 2;
const RAD = Math.PI / 180;
export const EARTH_KM = 6378.137;
const MU = 398600.4418;
const J2 = 1.08262668e-3;
/** numbers per satellite in `el` */
export const STRIDE = 6;

export interface Satellites {
  count: number;
  /** ms */
  epoch: number;
  /** index into GROUPS */
  group: number[];
  names: string[];
  owner: string[];
  /** yyyymmdd */
  launch: number[];
  id: number[];
  /** tilt, node, eccentricity, low point, mean anomaly (rad), turns (rad a day) */
  el: Float64Array;
}

export interface SatGroup {
  name: string;
  colour: [number, number, number];
}
export const GROUPS: readonly SatGroup[] = [
  { name: 'Starlink', colour: [0.62, 0.8, 1] },
  { name: 'Other internet and phones', colour: [0.42, 0.95, 0.85] },
  { name: 'Finding your way (GPS and others)', colour: [1, 0.86, 0.4] },
  { name: 'TV and other high ones', colour: [1, 0.6, 0.85] },
  { name: 'Watching the Earth and the sky', colour: [0.55, 1, 0.5] },
  { name: 'Space stations and visiting ships', colour: [1, 1, 1] },
  { name: 'Everything else that works', colour: [0.8, 0.76, 0.7] },
  { name: 'Old rockets you can see at night', colour: [1, 0.62, 0.3] },
  { name: 'Famous junk', colour: [1, 0.4, 0.34] },
];
export const STATIONS = 5;
export const JUNK = 8;

export async function loadSatellites(): Promise<Satellites> {
  const res = await fetch('data/satellites.json');
  if (!res.ok) throw new Error(`satellites.json: HTTP ${res.status}`);
  const d = (await res.json()) as { epoch: number; owners: string[]; id: number[]; group: number[]; name: string; owner: number[]; launch: number[]; orbit: number[] };
  const el = Float64Array.from(d.orbit, (v, k) => (k % STRIDE === 2 ? v : k % STRIDE === 5 ? v * TAU : v * RAD));
  return { count: d.id.length, epoch: d.epoch * 1000, group: d.group, names: d.name.split('\n').map(plainName), owner: d.owner.map((i) => d.owners[i]), launch: d.launch, id: d.id, el };
}

const NAMES: Record<string, string> = { 'ISS (ZARYA)': 'International Space Station', 'ISS (NAUKA)': 'Nauka (part of the ISS)', POISK: 'Poisk (part of the ISS)', 'CSS (TIANHE)': 'Tiangong', 'CSS (WENTIAN)': 'Wentian (part of Tiangong)', 'CSS (MENGTIAN)': 'Mengtian (part of Tiangong)', HST: 'Hubble Space Telescope' };
/** "STARLINK-1007" → "Starlink-1007"; "FENGYUN 1C DEB" → "Piece of Fengyun 1C". */
export function plainName(raw: string): string {
  if (NAMES[raw]) return NAMES[raw];
  const deb = / DEB\b.*$/.test(raw);
  const rocket = / R\/B\b.*$/.test(raw);
  const n = raw.replace(/ (DEB|R\/B)\b.*$/, '');
  // short ones are letters that stand for something
  const text = /[a-z]/.test(n) ? n : n.replace(/[A-Z]{5,}/g, (w) => w[0] + w.slice(1).toLowerCase());
  return deb ? `Piece of ${text}` : rocket ? `Rocket (${text})` : text;
}

const OWNERS: Record<string, string> = {
  US: 'United States', PRC: 'China', CIS: 'Russia or the Soviet Union', UK: 'United Kingdom', JPN: 'Japan', FR: 'France', IT: 'Italy', IND: 'India', SKOR: 'South Korea', ESA: 'European Space Agency', GER: 'Germany', SPN: 'Spain',
  CA: 'Canada', TURK: 'Türkiye', SES: 'SES', ITSO: 'Intelsat', O3B: 'O3b', AUS: 'Australia', FIN: 'Finland', ARGN: 'Argentina', EUTE: 'Eutelsat', GLOB: 'Globalstar', ROC: 'Taiwan', GREC: 'Greece', UAE: 'United Arab Emirates', NOR: 'Norway',
  ISRA: 'Israel', POL: 'Poland', SAUD: 'Saudi Arabia', ORB: 'Orbcomm', IM: 'Inmarsat', BRAZ: 'Brazil', SING: 'Singapore', IRAN: 'Iran', LUXE: 'Luxembourg', POR: 'Portugal', EGYP: 'Egypt', BEL: 'Belgium', INDO: 'Indonesia', EUME: 'Eumetsat',
  NETH: 'Netherlands', SWTZ: 'Switzerland', MALA: 'Malaysia', PAKI: 'Pakistan', THAI: 'Thailand', KAZ: 'Kazakhstan', BUL: 'Bulgaria', ALG: 'Algeria', DEN: 'Denmark', ISS: 'Shared by 15 countries', MEX: 'Mexico', SWED: 'Sweden', NIG: 'Nigeria',
};
export const ownerName = (code: string): string | null => OWNERS[code] ?? null;

/** Half the length of its path, km. */
export const semiMajorKm = (radPerDay: number): number => Math.cbrt(MU / (radPerDay / 86400) ** 2);

/** How fast its path turns (node) and its low point moves, rad a day: the Earth isn't quite round. */
export function turning(inc: number, ecc: number, n: number): [number, number] {
  const k = 1.5 * J2 * (EARTH_KM / (semiMajorKm(n) * (1 - ecc * ecc))) ** 2 * n;
  const c = Math.cos(inc);
  return [-k * c, k * (2 - 2.5 * (1 - c * c))];
}

/** The elements of satellite `i`, `days` after the epoch. */
export function elementsAt(s: Satellites, i: number, days: number, out: number[] | Float32Array = [], at = 0): number[] | Float32Array {
  const [inc, node, ecc, peri, m, n] = s.el.subarray(i * STRIDE, i * STRIDE + STRIDE);
  const [dn, dp] = turning(inc, ecc, n);
  const wrap = (v: number): number => v - TAU * Math.floor(v / TAU);
  out[at] = inc;
  out[at + 1] = wrap(node + dn * days);
  out[at + 2] = ecc;
  out[at + 3] = wrap(peri + dp * days);
  out[at + 4] = wrap(m + n * days);
  out[at + 5] = n;
  return out;
}

/** Place on an orbit, in Earth radii: x toward RA 0, y north, z = -(RA 90°). */
export function placeOn(e: ArrayLike<number>, m: number): [number, number, number] {
  const [inc, node, ecc, peri] = [e[0], e[1], e[2], e[3]];
  let E = m;
  for (let k = 0; k < 8; k++) E -= (E - ecc * Math.sin(E) - m) / (1 - ecc * Math.cos(E));
  const a = semiMajorKm(e[5]) / EARTH_KM;
  const [x, y] = [a * (Math.cos(E) - ecc), a * Math.sqrt(1 - ecc * ecc) * Math.sin(E)];
  const [cw, sw, cn, sn, ci] = [Math.cos(peri), Math.sin(peri), Math.cos(node), Math.sin(node), Math.cos(inc)];
  const [u, v] = [x * cw - y * sw, x * sw + y * cw];
  return [u * cn - v * ci * sn, v * Math.sin(inc), -(u * sn + v * ci * cn)];
}

const DAY0 = Date.UTC(2000, 0, 1, 12);
/** How far the Earth has turned at `ms` (rad): the sky's zero over Greenwich. */
export function earthTurn(ms: number): number {
  const d = (ms - DAY0) / 86_400_000;
  return ((280.46061837 + 360.98564736629 * d) % 360) * RAD;
}

/** Toward the Sun at `ms`, in the axes of `placeOn`. */
export function sunAt(ms: number): [number, number, number] {
  const d = (ms - DAY0) / 86_400_000;
  const g = (357.529 + 0.98560028 * d) * RAD;
  const l = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
  const o = 23.4393 * RAD;
  return [Math.cos(l), Math.sin(o) * Math.sin(l), -Math.cos(o) * Math.sin(l)];
}
