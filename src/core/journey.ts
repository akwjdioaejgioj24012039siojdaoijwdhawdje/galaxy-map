/** Zooming from the galaxy to a planet passes through three scenes, each with its own scale. These say where one takes
 *  over from the other, so that what is on screen stays the same size in the same place. */

/** Closer to a star than this (pc), its own system takes over, */
export const ENTER_PC = 0.012;
/** seen from this far away in the system's own units: there it is a point of light too. */
export const FAR_OUT = 340;

export const toSystem = (pc: number): number => (pc / ENTER_PC) * FAR_OUT;
export const toGalaxy = (units: number): number => (units / FAR_OUT) * ENTER_PC;

const smooth = (t: number): number => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};

/** Part of the way from what is being zoomed in on back to the middle of the view, at camera distance `d`: 1 from `far`
 *  on, 0 from `near` inwards. It falls at least as fast as the distance, so what you head for never leaves the screen. */
export function sideways(d: number, near: number, far: number): number {
  if (d >= far) return 1;
  if (d <= near) return 0;
  return (d / far) * smooth(Math.log(d / near) / Math.log(far / near));
}

/** 0 close to `near`, 1 at `far` and beyond, evenly over the zoom. */
export const between = (d: number, near: number, far: number): number => smooth(Math.log(Math.max(d, 1e-9) / near) / Math.log(far / near));

/** The part of a turn to make with a zoom step from `d` to `next`, so that it is done on arrival at `end`. */
export function turnShare(d: number, next: number, end: number): number {
  const left = Math.log(d / end);
  return left > 1e-3 ? Math.min(1, Math.max(0, Math.log(d / next) / left)) : 1;
}

/** How clearly a system's planets, paths and names show from `d` away: all of it until the whole system is in view, then
 *  less the smaller it gets, and nothing once it is a mere point of light. `overview`: where it fills the view. */
export const clarity = (d: number, overview: number): number => 1 - between(d, overview * 1.5, Math.min(FAR_OUT * 0.8, overview * 5));

/** Radius to draw a world with at distance `away`: its own, but never under `least` (the size of a pixel dot one unit
 *  away). Past the whole system in view, the dot shrinks along with the system, or the planets would end up as a heap. */
export const dotRadius = (size: number, least: number, away: number, overview: number, clear: number): number => Math.max(size, least * Math.min(away, overview * 1.5) * clear);

/** How bright the stars behind a system are, next to what they are out in the galaxy: they step back as you come in, so
 *  that planets and names stand out. */
export const STARLIGHT = 0.32;
export const starlight = (d: number, overview: number): number => STARLIGHT + (1 - STARLIGHT) * between(d, overview * 0.9, FAR_OUT);
