import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Points,
  ShaderMaterial,
  Sphere,
  Vector3,
} from 'three';
import { bpRpToRGB } from '../core/starColor';
import { bpRpFromQ, Q_UNKNOWN } from '../data/decode';
import { DRIFT, DRIFT_GLSL, type Velocities } from '../core/time';

export interface StarData {
  pos: Float32Array;
  bpRpQ: Uint8Array;
  absMagQ: Uint8Array;
  vel?: Velocities;
}

export interface StarPointsOptions {
  /** Apparent magnitude at which a star shrinks to 1 px (fainter stars keep a dim floor). */
  magLimit?: number;
  /** Alpha floor for stars fainter than magLimit, so distant populations read as a haze. */
  minAlpha?: number;
  pixelRatio?: number;
  /** Subtract this (float64) origin from positions and place the Points there, so the GPU only
   *  sees small local coordinates. Needed for far-away data (Gaia reaches ~19 kpc). */
  origin?: [number, number, number];
  /** all stars are within this distance of the origin: lets those off screen be skipped */
  radius?: number;
  /** use this one (from another set of stars drawn alike) instead of making a new one */
  material?: ShaderMaterial;
}

/** Default magLimit (HYG layer). Picking uses the same limit: fainter stars only form the dim haze. */
export const DEFAULT_MAG_LIMIT = 8;
/** magLimit of the streamed layers (Gaia octree nodes, generated sectors). */
export const STREAM_MAG_LIMIT = 9;

/** Camera distance from the Sun (pc) where the real-star layers (HYG, Gaia) start / finish fading out. */
export const REAL_FADE_START = 1000;
export const REAL_FADE_END = 5000;

/** Opacity of the real-star layers for a camera `distPc` from the Sun: 1 up to 1 kpc, smoothly 0 by 5 kpc,
 *  so in far views the generated galaxy reads cleanly instead of the Sun's neighbourhood forming a bright
 *  smudge (the star shader keeps a minimum alpha at any distance). Non-finite distances count as far. */
export function realStarFade(distPc: number): number {
  if (!(distPc < Infinity)) return 0;
  const t = Math.min(1, Math.max(0, (distPc - REAL_FADE_START) / (REAL_FADE_END - REAL_FADE_START)));
  return 1 - t * t * (3 - 2 * t);
}

/** Absolute magnitude assumed when the catalog has none (roughly Sun-like). */
export const FALLBACK_ABS_MAG = 5;

/** Stars closer to the camera than this (pc) are left out: in a system's own view, its star is there already. */
export const HIDE = { value: 0 };

const vertexShader = /* glsl */ `
#include <common>
/* colour, and the absolute magnitude as (M + 10) / 25.5 */
attribute vec4 look;
${DRIFT_GLSL}uniform float uMagLimit;
uniform float uHide;
uniform float uMinAlpha;
uniform float uPixelRatio;
uniform float uFade;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec4 mvPosition = modelViewMatrix * vec4(drifted(position), 1.0);
  float d = max(length(mvPosition.xyz), 1e-9);
  // apparent magnitude: m = M + 5 log10(d / 10 pc)
  float m = look.a * 25.5 - 10.0 + 5.0 * (log2(d) * 0.30103 - 1.0);
  float b = uMagLimit - m;
  // a star that you're about to reach grows from a point into a small sun
  float near = 1.0 - smoothstep(0.012, 0.35, d);
  gl_PointSize = (clamp(1.2 + b * 1.5, 1.0, 12.0) + 30.0 * near * near) * uPixelRatio;
  vAlpha = clamp(0.35 + b * 0.22, uMinAlpha, 1.0) * uFade;
  vColor = look.rgb;
  gl_Position = d < uHide ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mvPosition;
}
`;

const fragmentShader = /* glsl */ `
#include <common>
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(p, p);
  if (r2 > 1.0) discard;
  float core = exp(-r2 * 14.0);
  float halo = exp(-r2 * 3.5) * 0.45 * (1.0 - r2);
  vec3 col = mix(vColor, vec3(1.0), core * 0.38);
  gl_FragColor = vec4(col, vAlpha * clamp(core + halo, 0.0, 1.0));
}
`;

export function createStarPoints(data: StarData, opts: StarPointsOptions = {}): Points {
  const n = data.bpRpQ.length;
  const look = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const [r, g, b] = bpRpToRGB(bpRpFromQ(data.bpRpQ[i]));
    look[i * 4] = Math.round(r * 255);
    look[i * 4 + 1] = Math.round(g * 255);
    look[i * 4 + 2] = Math.round(b * 255);
    look[i * 4 + 3] = data.absMagQ[i] === Q_UNKNOWN ? (FALLBACK_ABS_MAG + 10) * 10 : data.absMagQ[i];
  }
  const geom = new BufferGeometry();
  let pos = data.pos;
  if (opts.origin) {
    const [ox, oy, oz] = opts.origin;
    pos = new Float32Array(data.pos.length);
    for (let i = 0; i < data.pos.length; i += 3) {
      pos[i] = data.pos[i] - ox;
      pos[i + 1] = data.pos[i + 1] - oy;
      pos[i + 2] = data.pos[i + 2] - oz;
    }
  }
  geom.setAttribute('position', new BufferAttribute(pos, 3));
  geom.setAttribute('look', new BufferAttribute(look, 4, true));
  if (data.vel) setMotion(geom, data.vel);
  if (opts.radius) geom.boundingSphere = new Sphere(new Vector3(), opts.radius);
  else geom.computeBoundingSphere();
  // the graphics card has its own copy after the first draw: with millions of stars, a second one here is too much
  for (const a of [geom.attributes.position, geom.attributes.look] as BufferAttribute[]) a.onUpload(() => (a.array = new Float32Array(0)));

  const points = new Points(geom, opts.material ?? starMaterial(opts));
  points.frustumCulled = opts.radius !== undefined;
  if (opts.origin) points.position.set(...opts.origin);
  return points;
}

/** Gives stars their velocities; without them they stay where they are. */
export function setMotion(geom: BufferGeometry, vel: Velocities): void {
  geom.setAttribute('vel', new BufferAttribute(vel, 3, !(vel instanceof Float32Array)));
}

/** Nothing in the galaxy view hides stars, so they skip the depth test: that lets the graphics card draw them faster. */
export function starMaterial(opts: StarPointsOptions = {}): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      uMagLimit: { value: opts.magLimit ?? DEFAULT_MAG_LIMIT },
      uMinAlpha: { value: opts.minAlpha ?? 0.12 },
      uPixelRatio: { value: opts.pixelRatio ?? 1 },
      // layer opacity (far-view fade of the real-star layers, see realStarFade)
      uFade: { value: 1 },
      uDrift: DRIFT,
      uHide: HIDE,
    },
    blending: AdditiveBlending,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
}
