import type { Geo } from '../data/earth';

/** The weather at a place right now, from Open-Meteo (weather models that are fed with measurements; free, without a key). */
export interface Now {
  at: Geo;
  /** °C */
  warm: number;
  /** 0..1 of the sky */
  clouds: number;
  /** WMO code: https://open-meteo.com/en/docs */
  code: number;
  /** m/s, and where the wind comes from (degrees from north) */
  wind: number;
  from: number;
  /** snow lying on the ground, m */
  snow: number;
  /** seconds ahead of Greenwich on the clocks there */
  offset: number;
}

const ASK = 'temperature_2m,cloud_cover,weather_code,wind_speed_10m,wind_direction_10m,snow_depth';
/** Only roughly where you are: weather is the same a few kilometres on, and nobody needs to know more. */
export const askFor = (at: Geo): string => `https://api.open-meteo.com/v1/forecast?latitude=${at.lat.toFixed(1)}&longitude=${at.lon.toFixed(1)}&current=${ASK}&wind_speed_unit=ms&timezone=auto`;

export function readNow(at: Geo, got: unknown): Now | null {
  const { current: c, utc_offset_seconds: offset } = (got ?? {}) as { current?: Record<string, unknown>; utc_offset_seconds?: number };
  const n = (k: string, or: number): number => (typeof c?.[k] === 'number' ? (c[k] as number) : or);
  if (!c || typeof c.temperature_2m !== 'number') return null;
  return { at, warm: n('temperature_2m', 10), clouds: n('cloud_cover', 30) / 100, code: n('weather_code', 0), wind: n('wind_speed_10m', 2), from: n('wind_direction_10m', 270), snow: n('snow_depth', 0), offset: offset ?? 0 };
}

const km = (a: Geo, b: Geo): number => Math.hypot(a.lat - b.lat, (((a.lon - b.lon + 540) % 360) - 180) * Math.cos((a.lat * Math.PI) / 180)) * 111.2;

/** km: what is true here says nothing about a place further away */
const FAR = 300;

/** Keeps the news fresh while you fly: asks again after 50 km or a quarter of an hour, but never twice within half a minute. */
export class Newsroom {
  now: Now | null = null;
  /** the last try failed */
  failed = false;
  private asked = -1e9;
  private where: Geo | null = null;
  private busy = false;
  constructor(private readonly get: (url: string) => Promise<unknown> = async (url) => {
    const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`weather: HTTP ${r.status}`);
    return r.json();
  }) {}

  /** The last answer, if it says anything about this place. */
  here(at: Geo): Now | null {
    return this.now && km(at, this.now.at) < FAR ? this.now : null;
  }

  /** `t`: seconds that have gone by. */
  follow(at: Geo, t: number): void {
    const moved = this.where ? km(at, this.where) : Infinity;
    // in another country the old answer is no use at all
    if (this.busy || t - this.asked < (moved > FAR ? 3 : 30)) return;
    if (!this.failed && moved < 50 && t - this.asked < 900) return;
    this.busy = true;
    this.asked = t;
    this.where = at;
    this.get(askFor(at))
      .then((r) => readNow(at, r))
      .catch(() => null)
      .then((n) => {
        this.failed = !n;
        // what was true 300 km ago says nothing here
        if (n || (this.now && km(at, this.now.at) > FAR)) this.now = n;
        this.busy = false;
      });
  }
}

/** How far the sky has turned over this place: radians since the sun stood in the south (or north) here. */
export function sunHour(lon: number, date: Date): number {
  const day = (Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) - Date.UTC(date.getUTCFullYear(), 0, 1)) / 864e5;
  const b = (2 * Math.PI * (day - 80)) / 365;
  // the sun runs up to 16 minutes early or late through the year
  const early = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b);
  const min = date.getUTCHours() * 60 + date.getUTCMinutes() + date.getUTCSeconds() / 60 + early;
  return ((min / 1440) * 2 - 1) * Math.PI + (lon * Math.PI) / 180;
}

const WORDS: readonly (readonly [number, string])[] = [[0, 'clear sky'], [1, 'mostly clear'], [2, 'some clouds'], [3, 'overcast'], [45, 'fog'], [51, 'drizzle'], [56, 'freezing drizzle'], [61, 'light rain'], [63, 'rain'], [65, 'heavy rain'], [66, 'freezing rain'], [71, 'light snow'], [73, 'snow'], [75, 'heavy snow'], [77, 'snow grains'], [80, 'rain showers'], [82, 'heavy showers'], [85, 'snow showers'], [95, 'thunderstorm']];
export const wordFor = (code: number): string => [...WORDS].reverse().find(([c]) => c <= code)?.[1] ?? 'clear sky';
