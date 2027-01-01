import type { PlanetClass } from '../core/planetClass';
import type { Air, RGB } from './ground';
import type { Now } from '../live/now';

export type WeatherKind = 'rain' | 'snow' | 'dust' | 'ash';

/** What the weather does on a world, from calm to its worst. */
export interface Climate {
  kind: WeatherKind;
  /** what a bad spell is called */
  storm: string;
  /** colour of the sky in a full storm */
  sky: RGB;
  /** how far you can see in a full storm, m */
  view: number;
  /** wind in a full storm, m/s as drawn */
  wind: number;
  /** how fast it falls, m/s */
  fall: number;
  lightning: boolean;
  /** what is known about the real weather here, or null when it is a guess */
  known: string | null;
}

const RAIN: Climate = { kind: 'rain', storm: 'Thunderstorm', sky: [0.5, 0.56, 0.62], view: 1900, wind: 9, fall: 9, lightning: true, known: null };
const DUST: Climate = { kind: 'dust', storm: 'Dust storm', sky: [0.66, 0.44, 0.25], view: 260, wind: 22, fall: 0.3, lightning: false, known: null };

const SNOW: Climate = { kind: 'snow', storm: 'Snowstorm', sky: [0.62, 0.66, 0.71], view: 620, wind: 8, fall: 1.5, lightning: false, known: null };
const SAND: Climate = { ...DUST, storm: 'Sandstorm', sky: [0.72, 0.55, 0.36], view: 420, wind: 18 };

/** Is this desert, going by the colour from space (linear, 0..1) and how green it is? Giza lies by the green Nile, and Dubai's sand is pale. */
export function isDesert(c: RGB, green: number): boolean {
  const pale = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
  return (pale > 0.36 && green < 0.1 && c[0] > c[2] * 1.4) || (pale > 0.46 && green < 0.6 && c[0] > c[2] * 1.25 && c[0] > c[1] * 1.05);
}

/** What bad weather brings at a place on the Earth: snow where it is cold, sand in the desert. `low`: height above the sea, m. */
export function earthClimate(lat: number, low: number, desert: boolean, month: number): Climate {
  const s = Math.sin((Math.abs(lat) * Math.PI) / 180);
  const season = -Math.cos(((month - 0.5) / 12) * 2 * Math.PI) * (lat < 0 ? -1 : 1);
  const warm = 28 - 38 * s * s + 10 * s * season - 0.0062 * Math.max(0, low);
  return warm < -3.5 ? SNOW : desert ? SAND : RAIN;
}

/** The real weather, as it is drawn. */
export interface Actual {
  kind: WeatherKind;
  /** 0..1: how hard it falls */
  fall: number;
  lightning: boolean;
  clouds: number;
  /** 0..1: how grey the day is */
  grey: number;
  /** how far you can see through fog, m; 0: no fog */
  fog: number;
  /** m/s */
  wind: number;
  /** snow on the ground, 0..1 */
  white: number;
}
export function actual(n: Now): Actual {
  const c = n.code;
  const snow = (c >= 71 && c <= 77) || c === 85 || c === 86;
  const fall = c >= 95 ? 1 : c >= 80 ? [0.4, 0.6, 0.85][c % 5 % 3] : snow ? (c === 77 ? 0.3 : 0.3 + 0.17 * (c - 71)) : c >= 61 ? 0.35 + 0.12 * Math.min(4, c - 61) : c >= 51 ? 0.24 : 0;
  return { kind: snow ? 'snow' : 'rain', fall, lightning: c >= 95, clouds: n.clouds, grey: c === 45 || c === 48 ? 0.9 : smooth(0.75, 1, n.clouds) * 0.5, fog: c === 45 || c === 48 ? 350 : 0, wind: n.wind, white: smooth(0.005, 0.08, n.snow) };
}
export const climateFor = (kind: WeatherKind): Climate => (kind === 'snow' ? SNOW : kind === 'dust' ? SAND : RAIN);

const SOLAR: Record<string, Climate> = {
  Earth: { ...RAIN, known: 'Rain like at home.' },
  Mars: { ...DUST, sky: [0.63, 0.43, 0.28], view: 330, known: 'Dust storms on Mars are real, and every few years one wraps the whole planet. The air is so thin that even the fastest wind would feel like a breeze.' },
  Titan: { ...RAIN, storm: 'Methane rain', sky: [0.47, 0.29, 0.1], view: 1500, wind: 1.5, fall: 1.6, lightning: false, known: 'It really rains on Titan, but liquid methane, in big drops that drift down about as slowly as snow.' },
};

/** The weather of a world, or null where there is no air to carry any. */
export function climateOf(cls: PlanetClass, air: Pick<Air, 'density' | 'horizon'>, solarName: string | null): Climate | null {
  if (solarName) return SOLAR[solarName] ?? null;
  if (air.density < 0.15) return null;
  // the dust is the colour of the haze, a little darker
  const own = air.horizon.map((v) => v * 0.8) as RGB;
  if (cls === 'temperate-rocky') return RAIN;
  if (cls === 'ocean') return { ...RAIN, wind: 14, view: 1300 };
  if (cls === 'ice') return { kind: 'snow', storm: 'Blizzard', sky: [0.68, 0.74, 0.8], view: 170, wind: 13, fall: 1.6, lightning: false, known: null };
  if (cls === 'lava') return { kind: 'ash', storm: 'Ash storm', sky: [0.2, 0.13, 0.1], view: 420, wind: 7, fall: 0.8, lightning: true, known: null };
  if (cls === 'desert' || cls === 'hot-rocky') return { ...DUST, sky: own };
  return null;
}

/** real: as it is there right now */
export type WeatherMode = 'changing' | 'calm' | 'storm' | 'real';

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** How bad the weather is (0..1) `t` seconds after landing, when left to itself: calm at first, then spells of a minute or two. */
export function spell(t: number, seed: number): number {
  const s = (seed % 1000) / 1000;
  const a = 0.5 - 0.5 * Math.cos((t / (150 + 60 * s)) * Math.PI * 2);
  const b = 0.75 + 0.25 * Math.sin(t / 37 + s * 6);
  return smooth(0.42, 0.85, a * b);
}
