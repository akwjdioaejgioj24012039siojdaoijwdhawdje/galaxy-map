import type { DecodedStars } from './decode';
import { absMagFromQ } from './decode';
import type { HygNameEntry } from './hyg';
import { MIDDLE } from '../gen/andromeda';
import { SHAPES } from './constellationShapes';

export type Vec = [number, number, number];
export interface SkyStar {
  name: string;
  /** unit vector, in the axes of the galaxy */
  dir: Vec;
  /** how bright it looks: the lower the brighter, 6 is the faintest that eyes can see */
  mag: number;
  ly: number;
  sun?: boolean;
}
export interface SkyGuide {
  stars: SkyStar[];
  /** the outlines we know from Earth, as they look from here: directions in pairs */
  shapes: { name: string; lines: [Vec, Vec][] }[];
  sun: SkyStar | null;
  /** where to look first; without it, to the Sun */
  sight?: Vec;
}

/** Hipparcos numbers to places in the catalogue. */
export function hipIndex(names: ReadonlyMap<number, Pick<HygNameEntry, 'name' | 'altNames'>>, wanted: ReadonlySet<number>): Map<number, number> {
  const index = new Map<number, number>();
  for (const [i, n] of names) {
    const hip = /(?:^|; )HIP (\d+)/.exec(n.altNames) ?? /^HIP (\d+)$/.exec(n.name);
    if (hip && wanted.has(Number(hip[1]))) index.set(Number(hip[1]), i);
  }
  return index;
}

const LY = 3.26156;
/** A name people use, not a number in a catalogue or a letter in a constellation. */
const proper = (name: string): boolean => /^[A-Z][a-z’'-]+( [A-Z][a-z’'-]+)*$/.test(name);

/** What there is to point out in the sky of a place `at` (pc). */
export function nightSky(at: Vec, stars: DecodedStars, names: ReadonlyMap<number, Pick<HygNameEntry, 'name' | 'altNames'>>, most = 26): SkyGuide {
  const seen = (i: number): { dir: Vec; mag: number; ly: number } | null => {
    const d = [0, 1, 2].map((k) => stars.pos[i * 3 + k] - at[k]) as Vec;
    const r = Math.hypot(...d);
    const M = i ? absMagFromQ(stars.absMagQ[i]) : 4.83;
    if (r < 0.01 || M === null) return null;
    return { dir: d.map((v) => v / r) as Vec, mag: M + 5 * Math.log10(r / 10), ly: r * LY };
  };
  const all: SkyStar[] = [];
  for (const [i, { name }] of names) {
    if (!i || !proper(name)) continue;
    const s = seen(i);
    if (s && s.mag < 4.5) all.push({ name, ...s });
  }
  all.sort((a, b) => a.mag - b.mag);
  const home = seen(0);
  // from another galaxy the whole Milky Way is one small cloud
  const abroad = Math.hypot(...at) > 200_000;
  const sun = home && { name: abroad ? 'The Milky Way, our home' : 'Our Sun', sun: true, ...home };
  if (abroad) {
    const d = MIDDLE.map((v, k) => v - at[k]);
    const r = Math.hypot(...d);
    return { stars: [], shapes: [], sun, sight: d.map((v) => v / r) as Vec };
  }
  const index = hipIndex(names, new Set(SHAPES.flatMap((s) => s.lines.flat())));
  const shapes = SHAPES.map(({ name, lines }) => ({
    name,
    lines: lines.flatMap((line) =>
      line.slice(1).flatMap((b, k): [Vec, Vec][] => {
        const [p, q] = [index.get(line[k]), index.get(b)].map((i) => (i === undefined ? null : seen(i)));
        return p && q ? [[p.dir, q.dir]] : [];
      }),
    ),
  }));
  return { stars: all.slice(0, most), shapes, sun };
}
