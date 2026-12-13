import { GALACTIC_CENTER_SCENE } from '../core/coords';

/** Approximate stellar-density model of the Milky Way used by the generated galaxy.
 *
 *  Frame: galactocentric, built from the scene frame (scene X=x, Y=z, Z=-y; Sun at origin):
 *    gx = X - 8178, gy = -Z, z = Y - 20.8 (pc), R = hypot(gx, gy), phi = atan2(gy, gx).
 *  The Sun sits at R = 8178, phi = pi. Rotation is clockwise seen from the north galactic pole
 *  (phi decreases with time), so trailing arms reach larger phi as R grows.
 *
 *  Components (stars/pc^3, all stars, i.e. before VISIBLE_FRACTION):
 *    thin disc   0.1   * exp(-(R-8178)/2600) * exp(-|z|/300)
 *    thick disc  0.012 * exp(-(R-8178)/3600) * exp(-|z|/900)
 *    bulge/bar   10    * exp(-r_bar/700), r_bar = ellipsoidal radius in a bar frame rotated 27 deg from
 *                the Sun-GC line (near end at positive longitude), axis ratios 1 : 0.5 : 0.4. This is the
 *                plan's "10*exp(-r_gc/700)" stretched into a bar; it is a visual approximation.
 *    total = (thin + thick + bulge) * (1 + 0.6 * arm), arm in [0, 1].
 *
 *  Arms: 4 logarithmic spirals, pitch 12 deg: phi_k(R) = pi + k*pi/2 + ln(R/7000)/tan(12 deg).
 *  The phase makes arm k=0 (Sagittarius-Carina role) cross the Sun's azimuth at R = 7.0 kpc and arm k=3
 *  (Perseus role) at R = 7.0 * exp(pi/2 * tan 12 deg) = 9.77 kpc, with the Sun between them.
 *  Arms are Gaussian across their width (sigma = 300 + 0.015 R pc) and fade in between R = 2.8 and
 *  4.5 kpc (the bar region). A weaker local "Orion spur" segment (amplitude 0.55) passes R = 8.35 kpc
 *  at the Sun's azimuth, so the Sun sits on its inner edge. Dust lanes follow the inner (concave) edge of
 *  each main arm. */

export type Vec3 = readonly [number, number, number];

export const R_SUN = 8178;
const Z_GC = GALACTIC_CENTER_SCENE[1];

export const ARM_COUNT = 4;
export const ARM_PITCH_DEG = 12;
const TAN_PITCH = Math.tan((ARM_PITCH_DEG * Math.PI) / 180);
const SIN_PITCH = Math.sin((ARM_PITCH_DEG * Math.PI) / 180);
/** Arm k=0 crosses phi = pi (the Sun's azimuth) at this radius. */
export const ARM_REF_R = 7000;
const ARM_STEP = (2 * Math.PI) / ARM_COUNT;

const SPUR_R = 8350;
const SPUR_AMP = 0.55;
const SPUR_SIGMA = 180;
const SPUR_HALF_ANGLE = 0.35; // rad, Gaussian window in azimuth around the Sun

/** Bar long axis: unit vector from the GC to the bar's near end (27 deg from the GC->Sun direction, toward +y). */
export const BAR_ANGLE_DEG = 27;
const BAR_UX = -Math.cos((BAR_ANGLE_DEG * Math.PI) / 180);
const BAR_UY = Math.sin((BAR_ANGLE_DEG * Math.PI) / 180);

export interface Galactocentric {
  R: number;
  phi: number;
  z: number;
}

export function sceneToGalactocentric(p: Vec3): Galactocentric {
  const gx = p[0] - GALACTIC_CENTER_SCENE[0];
  const gy = -p[2];
  return { R: Math.hypot(gx, gy), phi: Math.atan2(gy, gx), z: p[1] - Z_GC };
}

export function galactocentricToScene(R: number, phi: number, z: number): [number, number, number] {
  return [R * Math.cos(phi) + GALACTIC_CENTER_SCENE[0], z + Z_GC, -R * Math.sin(phi) + 0];
}

const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Wrap to (-h, h] for period 2h. */
const wrap = (x: number, h: number): number => x - 2 * h * Math.floor((x + h) / (2 * h));

/** Spiral-arm strength (0..1) and inner-edge dust-lane strength (0..1) at galactocentric (R, phi). */
export function armInfo(R: number, phi: number): { arm: number; dust: number } {
  if (!(R > 1)) return { arm: 0, dust: 0 };
  const env = smoothstep(2800, 4500, R);
  const sigma = 300 + 0.015 * R;
  // azimuth offset to the nearest of the 4 arms at this radius; > 0 means the point lies on the arm's inner side
  const d = wrap(phi - Math.PI - Math.log(R / ARM_REF_R) / TAN_PITCH, ARM_STEP / 2);
  const s = R * d * SIN_PITCH; // perpendicular distance to the arm (pc), positive inward
  const main = env * Math.exp(-(s * s) / (2 * sigma * sigma));
  const ds = s - 0.75 * sigma;
  const dw = 0.35 * sigma;
  const dust = env * Math.exp(-(ds * ds) / (2 * dw * dw));
  const dSpur = R - SPUR_R;
  const dPhi = wrap(phi - Math.PI, Math.PI);
  const spur =
    SPUR_AMP *
    Math.exp(-(dSpur * dSpur) / (2 * SPUR_SIGMA * SPUR_SIGMA)) *
    Math.exp(-(dPhi * dPhi) / (2 * SPUR_HALF_ANGLE * SPUR_HALF_ANGLE));
  return { arm: Math.max(main, spur), dust };
}

export interface DensityComponents {
  thin: number;
  thick: number;
  bulge: number;
  /** spiral-arm factor 0..1 */
  arm: number;
  /** dust-lane factor 0..1 (not part of the stellar density; used for looks) */
  dust: number;
}

/** Bar-frame ellipsoidal radius used for the bulge/bar component. */
export function barRadius(gx: number, gy: number, z: number): number {
  const a = gx * BAR_UX + gy * BAR_UY;
  const b = -gx * BAR_UY + gy * BAR_UX;
  return Math.hypot(a, b / 0.5, z / 0.4);
}

export function densityComponents(p: Vec3): DensityComponents {
  const gx = p[0] - GALACTIC_CENTER_SCENE[0];
  const gy = -p[2];
  const z = p[1] - Z_GC;
  const R = Math.hypot(gx, gy);
  const az = Math.abs(z);
  const { arm, dust } = armInfo(R, Math.atan2(gy, gx));
  return {
    thin: 0.1 * Math.exp(-(R - R_SUN) / 2600 - az / 300),
    thick: 0.012 * Math.exp(-(R - R_SUN) / 3600 - az / 900),
    bulge: 10 * Math.exp(-barRadius(gx, gy, z) / 700),
    arm,
    dust,
  };
}

/** Stars per pc^3 (all stars) at a scene position. Finite everywhere, ~0 far outside the galaxy. */
export function stellarDensity(p: Vec3): number {
  const c = densityComponents(p);
  const d = (c.thin + c.thick + c.bulge) * (1 + 0.6 * c.arm);
  return Number.isFinite(d) ? d : 0;
}
