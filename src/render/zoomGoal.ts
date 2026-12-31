/** Where a body is on the screen, px. */
export interface OnScreen {
  x: number;
  y: number;
  r: number;
  front: boolean;
  /** a moonlet, comet or spacecraft: only meant when pointed at */
  small: boolean;
}

export interface ZoomState {
  /** what the zoom is heading for already, or -1 */
  aimed: number;
  /** picked before the zoom began: nothing else is meant, wherever the pointer goes; -1 for none */
  fixed: number;
  /** where to go when nothing is near the pointer */
  fallback: number;
  /** the pointer is still where a zoom toward the star began, or on the star */
  atStar: boolean;
}

/** how near the pointer must be to a planet for a zoom that begins there, px */
const NEAR = 110;
/** and right on it to change the goal on the way */
const onIt = (b: OnScreen): number => Math.max(14, b.r + 6);

/** The body that zooming in with the pointer at (x, y) is meant for: its index, or -1 to change nothing.
 *  A zoom that is under way keeps its goal unless the pointer is put right on something else. The goal itself slides to
 *  the middle meanwhile, away from the pointer, so being nearer to another planet says nothing. */
export function zoomGoal(bodies: OnScreen[], x: number, y: number, { aimed, fixed, fallback, atStar }: ZoomState): number {
  if (fixed >= 0) return fixed;
  if (aimed < 0 && atStar) return fallback;
  let best = aimed < 0 ? fallback : -1;
  let least = Infinity;
  bodies.forEach((b, i) => {
    if (!b.front || (aimed >= 0 && b.small)) return; // (small ones drift past under the pointer on the way)
    const d = Math.hypot(b.x - x, b.y - y);
    if (d > (b.small || aimed >= 0 ? onIt(b) : Math.max(NEAR, b.r)) || d >= least) return;
    [best, least] = [i, d];
  });
  return best;
}
