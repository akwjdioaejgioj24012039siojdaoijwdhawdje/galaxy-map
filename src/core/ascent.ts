/** Apollo 11's way up, from the numbers NASA measured (SP-4029, Apollo by the Numbers, "Ascent Phase"). Metres and seconds after lift-off. */

type Row = readonly [t: number, v: number, slope: number];
type Node = readonly [number, number];
const KN = 1852;
const FT = 0.3048;

/** [second, height in nautical miles, way along the ground in nautical miles, speed over the ground in ft/s, speed in space in ft/s, its angle upward in degrees] */
const MEASURED: readonly (readonly number[])[] = [
  [66.3, 4.236, 1.044, 1054.1, 2023.9, 27.88],
  [83, 7.326, 3.012, 1653.4, 2671.9, 29.23],
  [135.2, 23.761, 25.067, 5320.8, 6492.8, 22.957],
  [161.63, 35.701, 50.529, 7851.9, 9068.6, 19.114],
  [460.62, 97.28, 601.678, 17404.8, 18725.5, 0.897],
  [548.22, 101.142, 873.886, 21368.2, 22690.8, 0.619],
  [699.33, 103.202, 1421.959, 24237.6, 25561.6, 0.011],
  [709.33, 103.176, 1460.697, 24243.9, 25567.9, 0.012],
];
const START: readonly Row[] = [[0.6, 0, 0], [10, 96, 21], [20, 460, 50]];
const rise = ([, , , , v, a]: readonly number[]): number => v * FT * Math.sin((a * Math.PI) / 180);
const HEIGHT: readonly Row[] = [...START, ...MEASURED.map((m): Row => [m[0], m[1] * KN, rise(m)])];
const WAY: readonly Row[] = [[13, 0, 0], ...MEASURED.map((m): Row => [m[0], m[2] * KN, Math.sqrt((m[3] * FT) ** 2 - rise(m) ** 2)])];
const SPEED: readonly Node[] = [[0.6, 0], [10, 21], [20, 50], ...MEASURED.map((m): Node => [m[0], m[3] * FT])];

/** What the crew feels, in g: each stage gets lighter as it burns. */
const FORCE: readonly Node[] = [[-1, 1], [0.6, 1.2], [83, 2.1], [135.1, 3.9], [135.4, 3.1], [161.6, 3.94], [162, 0], [164.5, 0], [167, 0.66], [460.5, 1.82], [460.9, 1.45], [548.2, 1.7], [548.6, 0], [552.5, 0], [556, 0.53], [699.3, 0.69], [699.8, 0]];
/** How far the nose leans over from straight up, in degrees. */
const LEAN: readonly Node[] = [[13, 0], [35, 9], [66, 26], [83, 37], [135, 61], [162, 67], [200, 66], [460, 81], [548, 87], [700, 90]];

/** The times of what happens, in seconds after lift-off. */
export const WHEN = { ignition: -8.9, tower: 12, roll: 13.2, sound: 66.3, inboard: 135.2, cutoff: 161.63, apart: 162.3, second: 164, skirt: 192.3, escape: 197.9, inboard2: 460.62, cutoff2: 548.22, apart2: 549, third: 552.2, cutoff3: 699.33, orbit: 709.33 } as const;

const between = (list: readonly Node[], x: number): number => {
  if (x <= list[0][0]) return list[0][1];
  for (let i = 1; i < list.length; i++) {
    const [a, b] = [list[i - 1], list[i]];
    if (x <= b[0]) return a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]);
  }
  return list[list.length - 1][1];
};
/** A smooth curve through the rows, with the right slope at each. */
function curve(list: readonly Row[], x: number): number {
  if (x <= list[0][0]) return list[0][1];
  for (let i = 1; i < list.length; i++) {
    const [a, b] = [list[i - 1], list[i]];
    if (x > b[0]) continue;
    const h = b[0] - a[0];
    const s = (x - a[0]) / h;
    const d = (b[1] - a[1]) / h;
    const [m, n] = [Math.min(a[2], 3 * d), Math.min(b[2], 3 * d)]; // never over the top
    return a[1] * (1 + 2 * s) * (1 - s) ** 2 + m * h * s * (1 - s) ** 2 + b[1] * s * s * (3 - 2 * s) + n * h * s * s * (s - 1);
  }
  const last = list[list.length - 1];
  return last[1] + Math.max(0, last[2]) * (x - last[0]);
}

export interface Flight {
  /** metres over the pad */
  height: number;
  /** metres along the ground */
  way: number;
  /** m/s over the ground */
  speed: number;
  force: number;
  /** radians from straight up */
  lean: number;
}
const ORBIT = MEASURED[MEASURED.length - 1];
export function flightAt(g: number): Flight {
  return {
    height: g >= ORBIT[0] ? ORBIT[1] * KN : curve(HEIGHT, g),
    way: curve(WAY, g),
    speed: between(SPEED, g),
    force: between(FORCE, g),
    lean: (between(LEAN, g) * Math.PI) / 180,
  };
}

/** [second of the show, second of the flight]. What matters runs at its true speed, the long burns go by fast. */
const PACE: readonly Node[] = [[0, -10.5], [34, 23.5], [58, 128], [66, 139], [73, 156], [85, 168], [92, 189], [103, 201], [122, 535], [134, 556], [147, 690], [156, 712], [184, 2230], [190, 2330]];
export const SECONDS = PACE[PACE.length - 1][0];
const steep = PACE.slice(1).map((b, i) => (b[1] - PACE[i][1]) / (b[0] - PACE[i][0]));
/** The pace changes smoothly (a curve that never turns back). */
const PACED: readonly Row[] = PACE.map(([t, g], i) => [t, g, i === 0 ? steep[0] : i === PACE.length - 1 ? steep[i - 1] : (2 * steep[i - 1] * steep[i]) / (steep[i - 1] + steep[i])]);
/** Seconds after lift-off at this second of the show. */
export const flownAt = (t: number): number => curve(PACED, t);
/** The second of the show for a second of the flight. */
export function secondAt(g: number): number {
  let [a, b] = [0, SECONDS];
  for (let i = 0; i < 40; i++) {
    const m = (a + b) / 2;
    if (flownAt(m) < g) a = m;
    else b = m;
  }
  return (a + b) / 2;
}
/** "T−00:08", "T+02:42". */
export function clockText(g: number): string {
  const s = Math.floor(Math.abs(g) + (g < 0 ? 0.999 : 0));
  const two = (n: number): string => String(n).padStart(2, '0');
  return `T${g < 0 ? '−' : '+'}${two(Math.floor(s / 60))}:${two(s % 60)}`;
}

const rad = Math.PI / 180;
export const PAD = { lat: 28.60839, lon: -80.60433 } as const;
/** It flew off toward the east-north-east, this many degrees from north. */
export const HEADING = 72.06;
/** Where the Sun stood at the pad (east, up, south), 16 July 1969, 13:32 UTC and `g` seconds later. */
export function sunAt(g: number): [number, number, number] {
  const tilt = 21.4 * rad;
  const turn = (PAD.lon - -(1.533 - 0.1 + g / 3600) * 15) * rad;
  const lat = PAD.lat * rad;
  return [-Math.cos(tilt) * Math.sin(turn), Math.sin(lat) * Math.sin(tilt) + Math.cos(lat) * Math.cos(tilt) * Math.cos(turn), -(Math.cos(lat) * Math.sin(tilt) - Math.sin(lat) * Math.cos(tilt) * Math.cos(turn))];
}
