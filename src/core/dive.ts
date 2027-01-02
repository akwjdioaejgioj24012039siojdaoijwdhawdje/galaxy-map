/** Two dives to the sea floor: how deep the submersible is at each second of the show, and what it is like down there. Metres. */

export type DiveId = 'mariana' | 'titanic';
type Node = readonly [at: number, value: number];

export interface Dive {
  id: DiveId;
  seconds: number;
  /** second of the show, depth */
  down: readonly Node[];
  /** where the sea floor is */
  floor: number;
  /** depth, degrees */
  warmth: readonly Node[];
  /** the second at which it has arrived */
  arrives: number;
}

export const DIVES: Record<DiveId, Dive> = {
  mariana: {
    // the deepest place as measured again in 2021: 10,935 m, give or take 6
    id: 'mariana', seconds: 186, floor: 10_935, arrives: 156,
    down: [[0, 0], [8, 0], [13, 6], [24, 16], [33, 46], [44, 205], [54, 332], [64, 700], [74, 860], [84, 1400], [95, 3800], [104, 4150], [113, 6500], [122, 8060], [133, 8178], [144, 10_700], [156, 10_933], [186, 10_933]],
    warmth: [[0, 29], [60, 28.5], [150, 23], [300, 13], [500, 8], [1000, 4.4], [2000, 2.2], [4000, 1.5], [7000, 1.7], [10_935, 2.5]],
  },
  titanic: {
    id: 'titanic', seconds: 208, floor: 3800, arrives: 84,
    down: [[0, 0], [7, 0], [12, 7], [20, 22], [30, 200], [42, 640], [54, 1050], [66, 2400], [76, 3600], [84, 3779], [208, 3779]],
    warmth: [[0, 12], [50, 10], [200, 6], [600, 4.5], [1500, 3.6], [3800, 1.5]],
  },
};

const between = (list: readonly Node[], x: number): number => {
  if (x <= list[0][0]) return list[0][1];
  for (let i = 1; i < list.length; i++) {
    const [a, b] = [list[i - 1], list[i]];
    if (x <= b[0]) return a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]);
  }
  return list[list.length - 1][1];
};

/** A smooth way through the nodes that never turns back between two of them. */
export function smoothWay(list: readonly Node[], x: number): number {
  if (x <= list[0][0]) return list[0][1];
  for (let i = 1; i < list.length; i++) {
    const [a, b] = [list[i - 1], list[i]];
    if (x > b[0]) continue;
    const slope = (j: number): number => (j < 1 || j >= list.length ? 0 : (list[j][1] - list[j - 1][1]) / (list[j][0] - list[j - 1][0]));
    const turn = (j: number): number => {
      const [p, q] = [slope(j), slope(j + 1)];
      return p * q <= 0 ? 0 : (2 * p * q) / (p + q);
    };
    const h = b[0] - a[0];
    const s = (x - a[0]) / h;
    return a[1] * (1 + 2 * s) * (1 - s) ** 2 + turn(i - 1) * h * s * (1 - s) ** 2 + b[1] * s * s * (3 - 2 * s) + turn(i) * h * s * s * (s - 1);
  }
  return list[list.length - 1][1];
}

export const depthAt = (d: Dive, t: number): number => smoothWay(d.down, t);
export const warmthAt = (d: Dive, depth: number): number => between(d.warmth, depth);
/** Pressure in bar, the air's own on top. Water gets a little denser on the way down. */
export const pressureAt = (depth: number): number => 1.013 + (depth * (1.0075 + 2.26e-6 * depth)) / 10;
/** What is left of the daylight in the clearest sea, 0..1. */
export const daylightAt = (depth: number): number => Math.exp(-0.023 * depth);
/** Such a submersible sinks at about 0.9 m a second. */
export function wayDown(depth: number): string {
  const minutes = Math.round(depth / 0.9 / 60);
  if (depth < 1) return 'At the surface';
  if (minutes < 1) return 'Less than a minute down';
  const [h, m] = [Math.floor(minutes / 60), minutes % 60];
  return `About ${[h && `${h} h`, (m || !h) && `${m} min`].filter(Boolean).join(' ')} down`;
}
