import type { Vector3 } from 'three';

/** Time travel in the galaxy: every star moves in a straight line, relative to the Sun, from where it is today. Over a
 *  hundred thousand years the bend of its path round the galaxy is far too small to see. */

/** Range of the time slider, years before and after today. */
export const MOST_YEARS = 100_000;
const PC_PER_KMS_YEAR = 1.0227e-6;
/** km/s; pipeline/motion.py has the same */
const TOP_SPEED = 600;
/** Farthest a star can drift from its place (pc). */
export const MOST_DRIFT = TOP_SPEED * PC_PER_KMS_YEAR * MOST_YEARS;

/** A velocity is stored as sign * sqrt(speed / TOP_SPEED), so that slow stars keep more detail. This is the distance (pc)
 *  a star with the value 1 has gone. It is the uniform itself, shared by every star material. */
export const DRIFT = { value: 0 };
let now = 0;
export const years = (): number => now;
export function setYears(y: number): void {
  now = Math.max(-MOST_YEARS, Math.min(MOST_YEARS, y)) || 0;
  DRIFT.value = TOP_SPEED * PC_PER_KMS_YEAR * now;
}

/** Shader code: a point's place at the chosen time. */
export const DRIFT_GLSL = /* glsl */ `
attribute vec3 vel;
uniform float uDrift;
vec3 drifted(vec3 p) { return p + vel * abs(vel) * uDrift; }
`;

/** Velocities of a set of stars, three to a star, as stored. */
export type Velocities = Int8Array | Int16Array | Float32Array;
const most = (v: Velocities): number => (v instanceof Int8Array ? 127 : v instanceof Int16Array ? 32767 : 1);

/** How far value `i` of `vel` has taken its star along that axis (pc). */
export function driftOf(vel: Velocities | undefined, i: number): number {
  if (!vel || !DRIFT.value) return 0;
  const q = vel[i] / most(vel);
  return q * Math.abs(q) * DRIFT.value;
}

/** Where star `i` is at the chosen time. */
export function starAt(pos: ArrayLike<number>, vel: Velocities | undefined, i: number, out: Vector3): Vector3 {
  const k = i * 3;
  return out.set(pos[k] + driftOf(vel, k), pos[k + 1] + driftOf(vel, k + 1), pos[k + 2] + driftOf(vel, k + 2));
}

/** km/s to the stored form. */
export const storeSpeed = (kms: number): number => Math.sign(kms) * Math.sqrt(Math.min(1, Math.abs(kms) / TOP_SPEED));

/** "50,000 years from now" */
export function whenText(y: number): string {
  const r = Math.round(y / 100) * 100;
  if (!r) return 'Today';
  return `${Math.abs(r).toLocaleString('en-US')} years ${r > 0 ? 'from now' : 'ago'}`;
}
