import { smoothWay } from './dive';

/** Jupiter's size (mean radius) in km. */
export const JUPITER_R = 69_911;
type Node = readonly [at: number, value: number];

/** Height over the level where the air is as dense as at sea level on Earth (1 bar), km, second by second. Much faster than in real life. */
const FALL: readonly Node[] = [
  [0, 210_000], [10, 60_000], [15, 3200], [17, 950], [19, 580], [22, 390], [25, 260], [30, 120], [38, 62], [46, 42], [56, 23], [66, 6], [78, -13], [90, -31], [102, -47], [116, -68], [128, -102], [138, -132],
  [146, -290], [160, -640], [167, -850], [176, -2100], [186, -7000], [196, -16_000], [206, -32_000], [214, -50_000], [222, -66_000],
];
export const FALL_S = 248;
/** The moments that the pictures and the words share. */
export const MOMENTS = { fire: 17, air: 27, quiet: 138, crush: 167, metal: 192, core: 210, cut: 226 } as const;
/** km under the 1 bar level at which the ship gives in */
export const CRUSH_KM = 850;

export const heightAt = (t: number): number => smoothWay(FALL, t);

/** Kelvin at a depth (km under the 1 bar level). To 130 km down as the Galileo probe measured it; below that worked out. */
const DEEP: readonly Node[] = [[1000, 2150], [2500, 3300], [5000, 4300], [10_000, 5800], [20_000, 8200], [35_000, 11_500], [55_000, 16_500], [JUPITER_R, 20_000]];
export function warmthIn(depth: number): number {
  if (depth < -24) return 118;
  if (depth <= 1000) return 166 + 1.984 * depth;
  return smoothWay(DEEP, depth);
}
/** bar */
export function pressureIn(depth: number): number {
  if (depth < -24) return 0.33 * Math.exp((depth + 24) / 17.3);
  const gas = (Math.max(118, 166 + 1.984 * Math.min(depth, 4000)) / 166) ** 3.264;
  if (depth < 800) return gas;
  // deep down a ball of gas whose pressure goes with the square of its density
  const x = Math.PI * Math.max(1e-6, 1 - depth / JUPITER_R);
  const ball = 3.95e7 * (Math.sin(x) / x) ** 2;
  const k = Math.min(1, Math.log(depth / 800) / Math.log(4));
  return gas ** (1 - k) * ball ** k;
}
/** km an hour, near the equator: what the probe was blown along with. Far down the winds die away. */
export function windIn(depth: number): number {
  if (depth < -300) return 0;
  return smoothWay([[-300, 0], [-40, 290], [0, 360], [55, 610], [200, 610], [3000, 30], [4000, 0]], depth);
}
/** What is left of the sunlight, 0..1, guessed from what the probe saw: clouds first, then thick air. */
export const sunIn = (depth: number): number => smoothWay([[-60, 1], [-22, 0.9], [0, 0.55], [30, 0.3], [60, 0.11], [100, 0.02], [140, 0.002], [200, 0]], depth);
