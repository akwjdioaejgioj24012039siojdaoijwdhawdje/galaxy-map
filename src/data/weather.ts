import type { PlanetClass } from '../core/planetClass';
import type { Air, RGB } from './ground';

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

export type WeatherMode = 'changing' | 'calm' | 'storm';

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
