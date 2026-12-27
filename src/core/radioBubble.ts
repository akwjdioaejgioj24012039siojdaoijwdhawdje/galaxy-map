/** Our broadcasts in space: a ball that grows by a light-year every year. */
export const FIRST_VOICE = 1906.98;
export const NOW_YEAR = 2026.99;
/** stars in a cubic light-year around here, from Gaia's count of everything within 100 parsecs */
const STARS_PER_LY3 = 331_312 / ((4 / 3) * Math.PI * (100 * 3.26156) ** 3);

/** How far something sent in `year` has come by `now`, in light-years. */
export const travelled = (year: number, now: number): number => Math.max(0, now - year);
/** About how many stars lie within `ly`. */
export const starsWithin = (ly: number): number => (4 / 3) * Math.PI * ly ** 3 * STARS_PER_LY3;
/** Two figures, as text. */
export const roughly = (n: number): string => (n < 1.5 ? '1' : Number(n.toPrecision(n < 100 ? 1 : 2)).toLocaleString('en-US'));
