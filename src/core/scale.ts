/** How big worlds are drawn, and how far apart. True sizes would leave every moon a speck, so sizes are drawn closer
 *  together than they are and moons stand close to their planets. The order stays: what is bigger for real is bigger here. */

const BEND = 0.45;
/** Drawn size of a world of `earths` Earth radii, with the Earth as 1. */
export const worldSize = (earths: number): number => Math.max(1e-6, earths) ** BEND;

/** Drawn distance of a moon from the middle of its planet, in the planet's radii as drawn. `real`: the true one, in true radii; `edge`: where the planet's rings end.
 *  A moon as far off as ours gets extra room, or the two would fill each other's sky. */
export const moonWay = (real: number, edge = 1): number => 
  edge + 0.95 + (edge > 1.3 ? 0.42 : 0.52) * Math.log(Math.max(1, real / 2.5)) + (edge > 1.3 ? 0 : 1.5 * Math.log(Math.max(1, real / 30)));

const LOW = 1.3;
const TIGHT = 1.6;
/** The same for satellites, so that the far ones stay inside the Moon's path, never beyond LOW + TIGHT; low ones are where they belong. */
export const craftWay = (real: number): number => (real <= LOW ? real : LOW + (TIGHT * (real - LOW)) / (real - LOW + TIGHT));
/** And back: how far off something drawn at `way` really is. */
export const trueWay = (way: number): number => (way <= LOW ? way : LOW + (TIGHT * Math.min(way - LOW, TIGHT * 0.97)) / (TIGHT - Math.min(way - LOW, TIGHT * 0.97)));
/** the same for the graphics card */
export const CRAFT_WAY = `float craftWay(float r) { return r <= ${LOW.toFixed(2)} ? r : ${LOW.toFixed(2)} + ${TIGHT.toFixed(2)} * (r - ${LOW.toFixed(2)}) / (r - ${LOW.toFixed(2)} + ${TIGHT.toFixed(2)}); }`;

/** Radii of the planets' paths, from the inside out: `want` unless two neighbours (radii `sizes`) or the star would come too close to each other. `oval`: how
 *  oval each path is (0 to 1); the nearest point of a very oval one keeps clear of the star as far as that takes at most twice the room. */
export function roomy(want: readonly number[], sizes: readonly number[], star: number, oval: readonly number[] = []): number[] {
  const order = want.map((_, i) => i).sort((a, b) => want[a] - want[b]);
  const out = [...want];
  let edge = star * 1.5;
  for (const i of order) {
    const clear = Math.min(want[i] * 2, (star * 1.1 + sizes[i]) / (1 - Math.min(0.95, oval[i] ?? 0)));
    out[i] = Math.max(want[i], clear, edge + sizes[i] * 1.7);
    edge = out[i] + sizes[i] * 1.7;
  }
  return out;
}

/** How large (rad, half its width) a world stands in the sky over the ground. Moons come close in this map, and right under one it would fill the
 *  whole sky: past half of `most` it grows less and less, and never beyond it. */
export function inSky(angle: number, most: number): number {
  const half = most / 2;
  return angle <= half ? angle : half + half * Math.tanh((angle - half) / half);
}
