/** Leaving the Sun with the light: seconds of light to everything you pass. */
export const PASSES: readonly { name: string; at: number }[] = [
  { name: 'Mercury', at: 193 }, { name: 'Venus', at: 361 }, { name: 'Earth', at: 499 }, { name: 'Mars', at: 760 }, { name: 'Jupiter', at: 2595 },
  { name: 'Saturn', at: 4759 }, { name: 'Uranus', at: 9575 }, { name: 'Neptune', at: 15_006 }, { name: 'Voyager 1', at: 86_230 }, { name: 'Proxima Centauri', at: 4.246 * 31_557_600 },
];
/** the Sun's radius, in seconds of light */
export const SUN_LS = 2.32;
/** seconds of the show between one and the next */
const EACH = 6.5;
const LEAD = 6;
export const RIDE_S = LEAD + PASSES.length * EACH + 4;
export const passAt = (i: number): number => LEAD + i * EACH;

/** Seconds of light travelled, `t` seconds into the quick version: slow at each stop, fast in between. */
export function lightAt(t: number): number {
  const u = (t - LEAD) / EACH;
  if (u < 0) return SUN_LS + 1 + (PASSES[0].at - SUN_LS - 1) * Math.max(0, t / LEAD) ** 2.2;
  const i = Math.min(PASSES.length - 1, Math.floor(u));
  if (i === PASSES.length - 1) return PASSES[i].at;
  const [a, b] = [PASSES[i].at, PASSES[i + 1].at];
  const k = u - i;
  // creep past the one, rush, and slow down for the next
  const near = Math.min(24, (b - a) * 0.2);
  if (k < 0.45) return a + near * (k / 0.45);
  if (k > 0.8) return b - near * ((1 - k) / 0.2);
  const s = (k - 0.45) / 0.35;
  return a + near + (b - a - 2 * near) * s * s * (3 - 2 * s);
}

const some = (n: number, what: string): string => `${n} ${what}${n === 1 ? '' : 's'}`;
export function sinceText(s: number): string {
  if (s < 90) return `${Math.round(s)} seconds`;
  if (s < 3600) return `${some(Math.floor(s / 60), 'minute')} ${some(Math.floor(s % 60), 'second')}`;
  if (s < 86_400) return `${some(Math.floor(s / 3600), 'hour')} ${some(Math.floor((s % 3600) / 60), 'minute')}`;
  if (s < 86_400 * 60) return some(Math.round(s / 86_400), 'day');
  return s < 31_557_600 ? some(Math.floor(s / 2_629_800), 'month') : `${(s / 31_557_600).toFixed(1)} years`;
}
