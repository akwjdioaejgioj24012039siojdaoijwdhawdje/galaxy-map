import { smallBodyAt, type SmallBody } from '../data/smallBodies';

const RAD = Math.PI / 180;
/** Julian day of a calendar day, noon */
export const julian = (iso: string): number => Date.parse(`${iso}T12:00:00Z`) / 86_400_000 + 2_440_587.5;
export const dayText = (jd: number): string => new Date((jd - 2_440_587.5) * 86_400_000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** Size of the orbit (AU), place along it on 1 January 2000 and at perihelion (degrees), and how stretched it is. */
const PLANETS: Record<string, [number, number, number, number]> = {
  Mercury: [0.3871, 252.25, 77.46, 0.2056], Venus: [0.7233, 181.98, 131.56, 0.0068], Earth: [1, 100.46, 102.94, 0.0167], Mars: [1.5237, 355.45, 336.06, 0.0934],
  Jupiter: [5.2029, 34.4, 14.73, 0.0484], Saturn: [9.537, 49.94, 92.6, 0.0539], Uranus: [19.19, 313.23, 170.95, 0.0473], Neptune: [30.07, 304.88, 44.96, 0.0086],
};
export const RIDE_PLANETS = Object.keys(PLANETS);

/** Where a planet is on a day (AU, the axes of `smallBodyAt`; the small tilts of the orbits are left out). */
export function planetAt(name: string, jd: number): [number, number, number] {
  const [a, l, w, e] = PLANETS[name];
  const M = (l + ((360 / 365.25636) * (jd - 2_451_545)) / a ** 1.5 - w) * RAD;
  const v = M + 2 * e * Math.sin(M) + 1.25 * e * e * Math.sin(2 * M);
  const r = (a * (1 - e * e)) / (1 + e * Math.cos(v));
  return [r * Math.cos(v + w * RAD), 0, -r * Math.sin(v + w * RAD)];
}

/** Place of a comet `days` from its nearest point to the Sun, and its speed in km/s. */
export function rideAt(b: SmallBody, days: number): { at: [number, number, number]; au: number; kmS: number } {
  const at = smallBodyAt({ ...b, t0: 0 }, days);
  const au = Math.hypot(...at);
  return { at, au, kmS: 29.785 * Math.sqrt(2 / au - (1 - b.e) / b.q) };
}
