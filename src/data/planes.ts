import { fetchTable } from './binary';

/**
 * Real flights: airline, number, from, to (vradarserver/standing-data, CC0). Nobody tells a website where planes are right now
 * for free, so when each one leaves, how fast and how high it flies are worked out here: the same for everyone, every day.
 */

const RAD = Math.PI / 180;
const EARTH_KM = 6371;
/** Sizes: small ones for short hops, most of them, and wide ones for long ways. */
export const [REGIONAL, NARROW, WIDE] = [0, 1, 2];
/** Speed up high, km a minute. */
const PACE = [10.5, 13.8, 14.9];
/** Share of its full speed that a plane takes off and lands with. */
const SLOW = 0.3;
/** Minutes it climbs, and comes down. */
const CLIMB = 22;
const MIST = 0.5 * (1 - SLOW); // what a minute of getting faster falls short of one at full speed

export interface Airport {
  code: string;
  city: string;
  land: string;
  lat: number;
  lon: number;
  /** height above the sea, m */
  m: number;
  /** from the middle of the Earth; x toward 0° E, y north */
  at: readonly [number, number, number];
}
export interface Airline {
  name: string;
  iata: string;
  icao: string;
}
export interface Flights {
  count: number;
  airlines: Airline[];
  airports: Airport[];
  airline: Uint16Array;
  from: Uint16Array;
  to: Uint16Array;
  /** '' where it only has a name on the radio */
  number: string[];
  km: Float32Array;
  /** minutes after midnight, UTC */
  leaves: Float32Array;
  /** minutes in the air */
  lasts: Float32Array;
  size: Uint8Array;
}
export interface FlightTable {
  airline: { name: string[]; iata: string[]; icao: string[] };
  iata: string;
  city: string;
  land: string;
  lat: number[];
  lon: number[];
  feet: number[];
  counts: number[];
  froms: number[];
  tos: number[];
  numbers: string;
}

/** 0 to 1, always the same for the same number. */
function chance(i: number, salt: number): number {
  let t = (i * 0x9e3779b1 + salt * 0x6d2b79f5) | 0;
  t = Math.imul(t ^ (t >>> 15), 1 | t);
  t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
/** How busy an airport is from hour to hour, by the clock there. */
const BUSY = [1, 0.5, 0.3, 0.3, 0.6, 2, 5, 7, 6.5, 6, 6, 6, 6, 6, 6, 6, 6.2, 6.6, 6.6, 6, 5, 4, 3, 1.8];
/** Long flights leave at night too. */
const BUSY_FAR = [3.4, 2.6, 2, 1.6, 1.6, 2, 3, 4, 5, 6, 6, 6, 5.4, 5, 4.6, 4.6, 5, 5, 5, 5, 5.4, 6, 6, 5];
function hourOf(k: number, busy: readonly number[]): number {
  let left = k * busy.reduce((a, b) => a + b);
  for (let h = 0; h < 24; h++) {
    if (left < busy[h]) return h + left / busy[h];
    left -= busy[h];
  }
  return 0;
}

const day = (m: number): number => ((m % 1440) + 1440) % 1440;
/** Minutes after midnight, UTC. */
export const minuteOf = (ms: number): number => day(ms / 60000);

export function decodeFlights(d: FlightTable): Flights {
  const cities = d.city.split('\n');
  const airports = d.lat.map((la, i): Airport => {
    const [lat, lon] = [la / 50, d.lon[i] / 50];
    const c = Math.cos(lat * RAD);
    return { code: d.iata.slice(i * 3, i * 3 + 3), city: cities[i], land: d.land.slice(i * 2, i * 2 + 2), lat, lon, m: d.feet[i] * 30.48, at: [c * Math.cos(lon * RAD), Math.sin(lat * RAD), -c * Math.sin(lon * RAD)] };
  });
  const airlines = d.airline.name.map((name, i) => ({ name, iata: d.airline.iata[i], icao: d.airline.icao[i] }));
  const number = d.numbers.split(',');
  const count = d.tos.length;
  const f: Flights = { count, airlines, airports, number, airline: new Uint16Array(count), from: new Uint16Array(count), to: new Uint16Array(count), km: new Float32Array(count), leaves: new Float32Array(count), lasts: new Float32Array(count), size: new Uint8Array(count) };
  let [i, k] = [0, 0];
  airlines.forEach((_, line) => {
    let from = 0;
    for (let n = d.counts[line * 2 + 1]; n > 0; n--) {
      from += d.froms[k++];
      let to = 0;
      for (let m = d.froms[k++]; m > 0; m--, i++) {
        to += d.tos[i];
        [f.airline[i], f.from[i], f.to[i]] = [line, from, to];
      }
    }
  });
  for (i = 0; i < count; i++) {
    const [a, b] = [airports[f.from[i]], airports[f.to[i]]];
    const km = EARTH_KM * angle(a, b);
    const size = km > 6500 || (km > 2600 && chance(i, 1) < (km - 2600) / 3900) ? WIDE : km < 1400 && chance(i, 1) < 0.62 - km / 2500 ? REGIONAL : NARROW;
    f.km[i] = km;
    f.size[i] = size;
    // the wind up there blows east
    const east = Math.sin((b.lon - a.lon) * RAD) * (Math.abs(a.lat + b.lat) > 50 ? 1 : 0);
    const pace = PACE[size] * (1 + 0.05 * Math.sign(east));
    f.lasts[i] = km / pace > 2 * CLIMB * (1 - MIST) ? km / pace + 2 * CLIMB * MIST : km / pace / (1 - MIST);
    f.leaves[i] = day((hourOf(chance(i, 2), km > 4000 ? BUSY_FAR : BUSY) - a.lon / 15) * 60);
  }
  return f;
}
const angle = (a: Airport, b: Airport): number => Math.acos(Math.max(-1, Math.min(1, a.at[0] * b.at[0] + a.at[1] * b.at[1] + a.at[2] * b.at[2])));

export const loadFlights = async (): Promise<Flights> => decodeFlights(await fetchTable<FlightTable>('planes'));

/** Minutes since it took off, or -1 while it isn't in the air. */
export function airborne(f: Flights, i: number, minute: number): number {
  const t = minute - f.leaves[i];
  const since = t < 0 ? t + 1440 : t;
  return since < f.lasts[i] ? since : -1;
}

/** Share of the way done after `since` minutes: slower while it climbs and while it comes down. */
export function wayDone(lasts: number, since: number): number {
  const climb = Math.min(CLIMB, lasts / 2);
  const all = lasts - 2 * climb * MIST;
  const start = (t: number): number => SLOW * t + (MIST * t * t) / climb;
  if (since < climb) return start(since) / all;
  if (since > lasts - climb) return 1 - start(lasts - since) / all;
  return (start(climb) + since - climb) / all;
}
/** The same for the graphics card. */
export const WAY_DONE = /* glsl */ `
float climbStart(float t, float c) { return ${SLOW.toFixed(3)} * t + ${MIST.toFixed(4)} * t * t / c; }
float wayDone(float lasts, float since) {
  float c = min(${CLIMB.toFixed(1)}, lasts * 0.5);
  float all = lasts - ${(2 * MIST).toFixed(4)} * c;
  if (since < c) return climbStart(since, c) / all;
  if (since > lasts - c) return 1.0 - climbStart(lasts - since, c) / all;
  return (climbStart(c, c) + since - c) / all;
}
`;

/** km/h after `since` minutes. */
export function speedAt(f: Flights, i: number, since: number): number {
  const lasts = f.lasts[i];
  const step = Math.min(0.25, lasts / 40);
  const a = Math.max(0, since - step);
  const b = Math.min(lasts, since + step);
  return ((wayDone(lasts, b) - wayDone(lasts, a)) * f.km[i] * 60) / (b - a);
}

/** How high it flies once it's up, m: by flight levels, as the rules want, odd ones east and even ones west. */
export function cruiseAt(f: Flights, i: number): number {
  const km = f.km[i];
  const [a, b] = [f.airports[f.from[i]], f.airports[f.to[i]]];
  const east = Math.sin((b.lon - a.lon) * RAD) > 0 ? 1 : 0;
  const level = km < 250 ? 140 : km < 420 ? 200 : f.size[i] === REGIONAL ? 220 : km < 800 ? 300 : 340 + 20 * Math.floor(chance(i, 3) * 3);
  return (level + 10 * east) * 30.48;
}
/** Metres above the sea after `since` minutes. */
export function heightAt(f: Flights, i: number, since: number): number {
  const lasts = f.lasts[i];
  const top = cruiseAt(f, i);
  const [up, down] = [Math.min(CLIMB, lasts * 0.45), Math.min(CLIMB + 3, lasts * 0.45)];
  const smooth = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : 1 - (1 - t) ** 1.7);
  const a = f.airports[f.from[i]].m + smooth(since / up) * (top - f.airports[f.from[i]].m);
  const b = f.airports[f.to[i]].m + smooth((lasts - since) / down) * (top - f.airports[f.to[i]].m);
  return Math.min(a, b);
}

/** A point of its way, the shortest over the globe, from the middle of the Earth; `k`: 0 at the start, 1 at the end. */
export function pointAt(f: Flights, i: number, k: number, out: number[] | Float32Array = [0, 0, 0]): number[] | Float32Array {
  const [a, b] = [f.airports[f.from[i]], f.airports[f.to[i]]];
  const w = angle(a, b);
  const s = Math.sin(w);
  const [p, q] = [Math.sin((1 - k) * w) / s, Math.sin(k * w) / s];
  for (let n = 0; n < 3; n++) out[n] = a.at[n] * p + b.at[n] * q;
  return out;
}
export const geoOf = (v: ArrayLike<number>): { lat: number; lon: number } => ({ lat: Math.asin(Math.max(-1, Math.min(1, v[1]))) / RAD, lon: Math.atan2(-v[2], v[0]) / RAD });

/** "BA117". */
export const flightName = (f: Flights, i: number): string => {
  const line = f.airlines[f.airline[i]];
  return f.number[i] ? `${line.iata}${f.number[i]}` : line.name;
};
/** "London → New York". */
export const flightWay = (f: Flights, i: number): string => `${f.airports[f.from[i]].city} → ${f.airports[f.to[i]].city}`;
export const SIZE_NAMES = ['A small one, like an ATR 72 or Embraer', 'A mid-size jet, like an Airbus A320 or Boeing 737', 'A big one, like a Boeing 777 or Airbus A350'];

const plain = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Flights that fit what was typed: a number, a city, an airport's letters or an airline. Those in the air come first. */
export function findFlights(f: Flights, typed: string, minute: number, most = 8): number[] {
  const q = plain(typed.trim());
  if (q.length < 2) return [];
  const tight = q.replace(/[\s-]/g, '');
  const two = q.split(/\s*(?:→|->|\bto\b|-)\s*|\s{2,}/).filter((w) => w.length > 1);
  // "delhi" finds New Delhi too
  const called = (city: string, w: string): boolean => ` ${plain(city)}`.includes(` ${w}`);
  const cities = new Set(f.airports.flatMap((a, i) => (a.code.toLowerCase() === q || called(a.city, q) ? [i] : [])));
  const lines = new Set(f.airlines.flatMap((a, i) => (a.iata.toLowerCase() === q || a.icao.toLowerCase() === q || (q.length > 2 && plain(a.name).startsWith(q)) ? [i] : [])));
  // "new york london": every way to cut it in two cities
  const words = q.split(' ');
  const cutUps = two.length === 2 ? [two] : words.slice(1).map((_, n) => [words.slice(0, n + 1).join(' '), words.slice(n + 1).join(' ')]);
  const starts = (w: string): Set<number> => new Set(f.airports.flatMap((a, i) => (a.code.toLowerCase() === w || called(a.city, w) ? [i] : [])));
  const pairs = cutUps.filter(([a, b]) => a.length > 1 && b.length > 1).map(([a, b]) => [starts(a), starts(b)]).filter(([a, b]) => a.size && b.size);
  const score = (i: number): number => {
    const line = f.airlines[f.airline[i]];
    const number = f.number[i];
    if (number && /\d/.test(tight)) {
      const [a, b] = [(line.iata + number).toLowerCase(), (line.icao + number).toLowerCase()];
      return a === tight || b === tight ? 0 : a.startsWith(tight) || b.startsWith(tight) ? 2 : 9;
    }
    if (pairs.some(([a, b]) => a.has(f.from[i]) && b.has(f.to[i]))) return 1;
    if (pairs.some(([a, b]) => b.has(f.from[i]) && a.has(f.to[i]))) return 2;
    if (q.length < 3) return lines.has(f.airline[i]) ? 1 : 9;
    return cities.has(f.from[i]) || cities.has(f.to[i]) ? 1 : lines.has(f.airline[i]) ? 3 : 9;
  };
  const hits: [number, number, number][] = [];
  for (let i = 0; i < f.count; i++) {
    const s = score(i);
    if (s > 8) continue;
    const since = airborne(f, i, minute);
    hits.push([i, s ? (since < 0 ? 10 : 0) + s : 0, -f.km[i]]);
  }
  return hits.sort((a, b) => a[1] - b[1] || a[2] - b[2]).slice(0, most).map((h) => h[0]);
}
