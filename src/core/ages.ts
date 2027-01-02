/** The Earth through time: which moment is shown when. Ages are in millions of years ago. */

/** Maps of the old continents, one every five million years. */
export const STEP = 5;
export const OLDEST = 540;
/** Maps of the last ice age, in thousands of years ago. */
export const ICE_AGES: readonly number[] = [0, 2.5, 5, 7.5, 10, 12.5, 15, 17.5, 20, 22.5, 25, 30, 40, 60, 80];

/** [second, age]. Where little changes it goes fast; the day of the asteroid stands still. */
const PACE: readonly (readonly [number, number])[] = [[0, 540], [43, 257], [49, 248], [80, 66], [96, 66], [113, 1], [115, 0.08], [135, 0], [141, 0]];
export const SECONDS = PACE[PACE.length - 1][0];
/** The asteroid comes in from this second on; `HIT` seconds later it is there. */
export const DOOM = 80;
export const HIT = 2.6;
export const DOOM_LONG = 16;

export function ageAt(t: number): number {
  for (let i = 1; i < PACE.length; i++) {
    const [a, b] = [PACE[i - 1], PACE[i]];
    if (t <= b[0]) return a[1] + ((b[1] - a[1]) * Math.max(0, t - a[0])) / (b[0] - a[0]);
  }
  return 0;
}
/** The first second at which it is that age. */
export function secondOf(age: number): number {
  for (let i = 1; i < PACE.length; i++) {
    const [a, b] = [PACE[i - 1], PACE[i]];
    if (age >= b[1]) return a[1] === b[1] ? a[0] : a[0] + ((b[0] - a[0]) * (a[1] - Math.min(a[1], age))) / (a[1] - b[1]);
  }
  return SECONDS;
}

/** The two maps to mix: numbers of layers, old continents first, then the ice age. `move` is the picture of how the ground
 *  moves from one to the other (-1: it doesn't), `ice` how much the ice comes from the maps. */
export function layersAt(age: number): { a: number; b: number; part: number; move: number; ice: number } {
  const first = OLDEST / STEP + 1;
  const old = ICE_AGES[ICE_AGES.length - 1] / 1000;
  if (age <= old) {
    const k = age * 1000;
    let i = 0;
    while (i + 2 < ICE_AGES.length && ICE_AGES[i + 1] < k) i++;
    return { a: first + i, b: first + i + 1, part: Math.min(1, (k - ICE_AGES[i]) / (ICE_AGES[i + 1] - ICE_AGES[i])), move: -1, ice: 1 };
  }
  // the newest of the old maps melts into the first of the ice age
  if (age < 1) return { a: first + ICE_AGES.length - 1, b: 0, part: (age - old) / (1 - old), move: -1, ice: 1 - (age - old) / (1 - old) };
  const n = Math.min(OLDEST / STEP - 1, Math.floor(age / STEP));
  return { a: n, b: n + 1, part: Math.min(1, age / STEP - n), move: n, ice: 0 };
}

/** Between the points of a line [x, y], sorted by x. */
export function along(line: readonly (readonly [number, number])[], x: number): number {
  if (x <= line[0][0]) return line[0][1];
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    if (x <= b[0]) return a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]);
  }
  return line[line.length - 1][1];
}

/** How far from the poles the ice reaches, in degrees of latitude: north and south. After what the rocks tell; rough. */
const NORTH: [number, number][] = [[0, 72], [3, 74], [6, 84], [30, 91], [540, 91]];
const SOUTH: [number, number][] = [[0, 66], [14, 67], [30, 70], [35, 84], [38, 91], [262, 91], [275, 72], [290, 58], [305, 52], [325, 58], [340, 74], [352, 91], [356, 82], [362, 82], [366, 91], [436, 91], [441, 64], [446, 62], [452, 80], [458, 91], [540, 91]];
export const iceReach = (age: number): [number, number] => [along(NORTH, age), along(SOUTH, age)];

/** 0..1: how much of the land is green. */
export const plantsAt = (age: number): number => along([[0, 1], [345, 1], [375, 0.72], [400, 0.3], [425, 0.1], [465, 0.03], [475, 0], [540, 0]], age);

/** Where something was (degrees), from a line of tenths of degrees every five million years; null before its ground was there. */
export function placeAt(track: readonly number[], age: number): [number, number] | null {
  const n = Math.floor(age / STEP);
  const last = track.length / 2 - 1;
  if (age > last * STEP) return null;
  const m = Math.min(last, n + 1);
  const [u, v] = [n, m].map((i) => {
    const [la, lo] = [(track[i * 2] * Math.PI) / 1800, (track[i * 2 + 1] * Math.PI) / 1800];
    return [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)];
  });
  const k = age / STEP - n;
  const p = u.map((x, i) => x + (v[i] - x) * k);
  return [(Math.atan2(p[2], Math.hypot(p[0], p[1])) * 180) / Math.PI, (Math.atan2(p[1], p[0]) * 180) / Math.PI];
}

/** "252 million years ago", "21,000 years ago", "Today". */
export function agoText(age: number): string {
  if (age >= 1) return `${Math.round(age)} million years ago`;
  const years = Math.round(age * 1e6);
  if (years < 150) return 'Today';
  const step = years >= 200_000 ? 50_000 : 500;
  return `${(Math.round(years / step) * step || years).toLocaleString('en-US')} years ago`;
}

/** What the clock says around the asteroid, `s` seconds after it is first seen. */
export function doomText(s: number): string {
  if (s < HIT) return '66 million years ago, the last seconds';
  if (s < 4.2) return '66 million years ago, the first minutes';
  if (s < 7.5) return '66 million years ago, the first hours';
  if (s < 10.5) return '66 million years ago, weeks later';
  return '66 million years ago, years later';
}
