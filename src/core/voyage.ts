import { SPACECRAFT } from '../data/spacecraft';

/** The routes of the two Voyagers, worked out from where the planets were on the days they were passed: between two
 *  planets a spacecraft only falls round the Sun, so the two places and the time between them fix the path. Close to a
 *  planet the path is the bend it makes there, at the real distance.
 *  Units: AU and days. Axes: x toward the equinox, y north of the Earth's orbit, z = -ecliptic y (as `smallBodyAt`). */
export type P3 = [number, number, number];

const RAD = Math.PI / 180;
export const AU_KM = 149_597_870.7;
/** pull of the Sun, AU³/day² */
const MU = 0.01720209895 ** 2;
/** AU a day in km/s */
export const KM_S = AU_KM / 86_400;
/** Julian day of a moment (UTC). */
export const jdOf = (iso: string): number => Date.parse(iso) / 86_400_000 + 2_440_587.5;

/** Orbits on 1 January 2000 and their change in a century: size, stretch, tilt, place, nearest point, node (JPL's
 *  approximate elements for 1800 to 2050). */
const ORBITS: Record<string, [number[], number[]]> = {
  Mercury: [[0.38709927, 0.20563593, 7.00497902, 252.2503235, 77.45779628, 48.33076593], [0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081]],
  Venus: [[0.72333566, 0.00677672, 3.39467605, 181.9790995, 131.60246718, 76.67984255], [0.0000039, -0.00004107, -0.0007889, 58517.81538729, 0.00268329, -0.27769418]],
  Earth: [[1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0], [0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0]],
  Mars: [[1.52371034, 0.0933941, 1.84969142, -4.55343205, -23.94362959, 49.55953891], [0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343]],
  Jupiter: [[5.202887, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909], [-0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106]],
  Saturn: [[9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448], [-0.0012506, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794]],
  Uranus: [[19.18916464, 0.04725744, 0.77263783, 313.23810451, 170.9542763, 74.01692503], [-0.00196176, -0.00004397, -0.00242939, 428.48202785, 0.40805281, 0.04240589]],
  Neptune: [[30.06992276, 0.00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574], [0.00026291, 0.00005105, 0.00035372, 218.45945325, -0.32241464, -0.00508664]],
};
export const VOYAGE_PLANETS = Object.keys(ORBITS);

/** Where a planet is at a moment, or (`round`, 0..1) a point of its orbit. */
export function planetPlace(name: string, jd: number, round?: number): P3 {
  const T = (jd - 2_451_545) / 36_525;
  const [a, e, inc, L, long, node] = ORBITS[name][0].map((v, i) => v + ORBITS[name][1][i] * T);
  let E = round === undefined ? 0 : round * 2 * Math.PI;
  if (round === undefined) {
    const M = (((L - long) % 360) + 360) % 360 * RAD;
    E = M;
    for (let i = 0; i < 8; i++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
  }
  const [x, y] = [a * (Math.cos(E) - e), a * Math.sqrt(1 - e * e) * Math.sin(E)];
  const w = (long - node) * RAD;
  const [u, v] = [x * Math.cos(w) - y * Math.sin(w), x * Math.sin(w) + y * Math.cos(w)];
  const [cn, sn, ci, si] = [Math.cos(node * RAD), Math.sin(node * RAD), Math.cos(inc * RAD), Math.sin(inc * RAD)];
  return [u * cn - v * ci * sn, v * si, -(u * sn + v * ci * cn)];
}

const add = (a: P3, b: P3, k = 1): P3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const mul = (a: P3, k: number): P3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: P3, b: P3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const far = (a: P3): number => Math.hypot(...a);
const unit = (a: P3): P3 => mul(a, 1 / far(a));

/** Stumpff functions */
const C = (z: number): number => (z > 1e-6 ? (1 - Math.cos(Math.sqrt(z))) / z : z < -1e-6 ? (Math.cosh(Math.sqrt(-z)) - 1) / -z : 0.5 - z / 24);
const S = (z: number): number => (z > 1e-6 ? (Math.sqrt(z) - Math.sin(Math.sqrt(z))) / Math.sqrt(z) ** 3 : z < -1e-6 ? (Math.sinh(Math.sqrt(-z)) - Math.sqrt(-z)) / Math.sqrt(-z) ** 3 : 1 / 6 - z / 120);

/** Lambert's problem: the velocities at both ends of the way from `a` to `b` that takes `days`, less than half round the Sun
 *  or more, going the way the planets go. */
export function between(a: P3, b: P3, days: number): [P3, P3] {
  const [ra, rb] = [far(a), far(b)];
  // the planets go round toward -z from x: their axis is +y
  const onward = a[2] * b[0] - a[0] * b[2] > 0;
  const turn = Math.acos(Math.max(-1, Math.min(1, dot(a, b) / ra / rb)));
  const th = onward ? turn : 2 * Math.PI - turn;
  const A = Math.sin(th) * Math.sqrt((ra * rb) / (1 - Math.cos(th)));
  const y = (z: number): number => ra + rb + (A * (z * S(z) - 1)) / Math.sqrt(C(z));
  const time = (z: number): number => {
    const v = y(z);
    return v < 0 ? -1 : ((v / C(z)) ** 1.5 * S(z) + A * Math.sqrt(v)) / Math.sqrt(MU);
  };
  let [lo, hi] = [-600, 4 * Math.PI ** 2 - 1e-6];
  for (let i = 0; i < 90; i++) {
    const mid = (lo + hi) / 2;
    if (time(mid) < days) lo = mid;
    else hi = mid;
  }
  const v = y(lo);
  const [f, g, gd] = [1 - v / ra, A * Math.sqrt(v / MU), 1 - v / rb];
  return [mul(add(b, a, -f), 1 / g), mul(add(mul(b, gd), a, -1), 1 / g)];
}

/** Falling round the Sun for `days` from a place with a velocity. */
export function falling(r0: P3, v0: P3, days: number): P3 {
  const r = far(r0);
  const vr = dot(r0, v0) / r;
  const al = 2 / r - dot(v0, v0) / MU;
  const root = Math.sqrt(MU);
  const F = (x: number): number => {
    const z = al * x * x;
    return ((r * vr) / root) * x * x * C(z) + (1 - al * r) * x ** 3 * S(z) + r * x - root * days;
  };
  let hi = 1;
  while (F(hi) < 0 && hi < 1e4) hi *= 1.6;
  let lo = 0;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (F(mid) < 0) lo = mid;
    else hi = mid;
  }
  const x = (lo + hi) / 2;
  const z = al * x * x;
  return add(mul(r0, 1 - ((x * x) / r) * C(z)), v0, days - (x ** 3 / root) * S(z));
}

/** Planet radii, km */
export const RADIUS_KM: Record<string, number> = { Earth: 6371, Jupiter: 69_911, Saturn: 58_232, Uranus: 25_362, Neptune: 24_622 };

export interface Pass {
  planet: string;
  jd: number;
  /** nearest it came to the middle of the planet, km */
  km: number;
}
interface Bend extends Pass {
  /** the hyperbola: size (AU), stretch, days in a radian of mean anomaly, and the directions to its nearest point and along it */
  a: number;
  e: number;
  n: number;
  p: P3;
  q: P3;
  vin: P3;
  vout: P3;
}

/** For this long (days) on either side of a planet the path is drawn as it bends there. */
const NEAR = 1.5;
const APART = 24;
const near = (d: number): number => {
  const t = Math.min(1, Math.max(0, (APART - Math.abs(d)) / (APART - NEAR)));
  return t * t * (3 - 2 * t);
};

export class Voyage {
  /** where each leg starts and how fast */
  private readonly legs: { jd: number; r: P3; v: P3 }[] = [];
  readonly bends: Bend[] = [];
  /** speed at the end, km/s */
  readonly lastSpeed: number;

  constructor(readonly start: number, readonly passes: readonly Pass[], readonly end: number, readonly last: P3) {
    const stops: [number, P3][] = [[start, planetPlace('Earth', start)], ...passes.map((p): [number, P3] => [p.jd, planetPlace(p.planet, p.jd)]), [end, last]];
    let vin: P3 = [0, 0, 0];
    for (let i = 0; i + 1 < stops.length; i++) {
      const [t, r] = stops[i];
      const [v, w] = between(r, stops[i + 1][1], stops[i + 1][0] - t);
      this.legs.push({ jd: t, r, v });
      if (i) {
        const { planet, km } = passes[i - 1];
        const drift = mul(add(planetPlace(planet, t + 0.5), planetPlace(planet, t - 0.5), -1), 1);
        const [a1, a2] = [add(vin, drift, -1), add(v, drift, -1)];
        const speed = (far(a1) + far(a2)) / 2;
        const turn = Math.acos(dot(a1, a2) / far(a1) / far(a2));
        const e = 1 / Math.sin(turn / 2);
        const a = km / AU_KM / (e - 1);
        this.bends.push({ ...passes[i - 1], a, e, n: speed / a, p: unit(add(unit(a1), unit(a2), -1)), q: unit(add(unit(a1), unit(a2))), vin: a1, vout: a2 });
      }
      vin = w;
    }
    this.lastSpeed = far(vin) * KM_S;
  }

  /** How strongly the Sun's pull alone, without that of the planet, would have it turn there: degrees. */
  turned(i: number): number {
    return (2 * Math.asin(1 / this.bends[i].e)) / RAD;
  }

  /** Place relative to the planet near a pass. */
  private round(b: Bend, d: number): P3 {
    const M = Math.abs(d) * b.n;
    let H = Math.asinh(M / b.e);
    for (let i = 0; i < 12; i++) H -= (b.e * Math.sinh(H) - H - M) / (b.e * Math.cosh(H) - 1);
    return add(mul(b.p, b.a * (b.e - Math.cosh(H))), b.q, Math.sign(d) * b.a * Math.sqrt(b.e * b.e - 1) * Math.sinh(H));
  }

  at(jd: number): P3 {
    let i = this.legs.length - 1;
    while (i > 0 && this.legs[i].jd > jd) i--;
    const { jd: from, r, v } = this.legs[i];
    let p = falling(r, v, Math.max(0, jd - from));
    for (const b of this.bends) {
      const d = jd - b.jd;
      const k = near(d);
      if (!k) continue;
      // the leg runs through the middle of the planet; the bend goes round it
      const planet = planetPlace(b.planet, jd);
      const straight = add(p, planet, -1);
      p = add(add(planet, straight, 1 - k), this.round(b, d), k);
    }
    return p;
  }

  /** km/s, seen from the Sun */
  speed(jd: number): number {
    const h = this.passes.reduce((m, p) => Math.min(m, Math.max(0.002, Math.abs(jd - p.jd) / 40)), 1);
    const [a, b] = [Math.max(this.start, jd - h), Math.min(this.end, jd + h)];
    return (far(add(this.at(b), this.at(a), -1)) / (b - a)) * KM_S;
  }

  /** Moments along the way, close together where it bends. */
  moments(): number[] {
    const marks = [this.start, ...this.passes.map((p) => p.jd), this.end];
    const out = new Set<number>(marks);
    for (let i = 0; i + 1 < marks.length; i++) {
      const half = (marks[i + 1] - marks[i]) / 2;
      const n = 80;
      for (let k = 0; k <= n; k++) {
        const d = 0.0025 * (half / 0.0025) ** (k / n);
        out.add(marks[i] + d);
        out.add(marks[i + 1] - d);
      }
    }
    return [...out].sort((a, b) => a - b);
  }
}

/** The day the known place of the far ones is for. */
const NOW = jdOf('2026-12-26T00:00:00Z');
export const VOYAGES = {
  'Voyager 1': (): Voyage => new Voyage(jdOf('1977-09-05T12:56:00Z'), [
    { planet: 'Jupiter', jd: jdOf('1979-03-05T12:05:00Z'), km: 348_890 },
    { planet: 'Saturn', jd: jdOf('1980-11-12T23:46:00Z'), km: 184_300 },
  ], NOW, today('Voyager 1')),
  'Voyager 2': (): Voyage => new Voyage(jdOf('1977-08-20T14:29:00Z'), [
    { planet: 'Jupiter', jd: jdOf('1979-07-09T22:29:00Z'), km: 721_670 },
    { planet: 'Saturn', jd: jdOf('1981-08-26T03:24:00Z'), km: 161_000 },
    { planet: 'Uranus', jd: jdOf('1986-01-24T17:59:00Z'), km: 107_000 },
    { planet: 'Neptune', jd: jdOf('1989-08-25T03:56:00Z'), km: 29_240 },
  ], NOW, today('Voyager 2')),
};
export type Voyager = keyof typeof VOYAGES;
export const isVoyager = (name: string): name is Voyager => name in VOYAGES;

const TILT = 23.4393 * RAD;
function today(name: string): P3 {
  const { ra, dec, au } = SPACECRAFT.find((c) => c.name === name)!.craft.away!;
  const [a, d] = [ra * RAD, dec * RAD];
  const [x, y, z] = [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)];
  return [x * au, (z * Math.cos(TILT) - y * Math.sin(TILT)) * au, -(y * Math.cos(TILT) + z * Math.sin(TILT)) * au];
}

/** Right ascension and declination (degrees) and distance of a place. */
export function inSky([x, y, z]: P3): [number, number, number] {
  const r = Math.hypot(x, y, z);
  const [ey, ez] = [-z * Math.cos(TILT) - y * Math.sin(TILT), -z * Math.sin(TILT) + y * Math.cos(TILT)];
  return [(Math.atan2(ey, x) / RAD + 360) % 360, Math.asin(ez / r) / RAD, r];
}

const made = new Map<string, Voyage>();
export function voyage(name: Voyager): Voyage {
  let v = made.get(name);
  if (!v) made.set(name, (v = VOYAGES[name]()));
  return v;
}
