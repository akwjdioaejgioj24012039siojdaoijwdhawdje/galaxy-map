import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Points,
  ShaderMaterial,
} from 'three';
import { bpRpToRGB } from '../core/starColor';
import { absMagFromQ, bpRpFromQ } from '../data/decode';

export interface StarData {
  pos: Float32Array;
  bpRpQ: Uint8Array;
  absMagQ: Uint8Array;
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
}

/** Default magLimit (HYG layer). Picking uses the same limit: fainter stars only form the dim haze. */
export const DEFAULT_MAG_LIMIT = 8;
/** magLimit of the streamed layers (Gaia octree nodes, generated sectors). */
export const STREAM_MAG_LIMIT = 9;

/** Camera distance from the Sun (pc) where the real-star layers (HYG, Gaia) start / finish fading out. */
export const REAL_FADE_START = 6000;
export const REAL_FADE_END = 20000;

/** Opacity of the real-star layers for a camera `distPc` from the Sun: 1 up to 6 kpc, smoothly 0 by 20 kpc,
 *  so in far views the generated galaxy reads cleanly instead of the Sun's neighbourhood forming a bright
 *  smudge (the star shader keeps a minimum alpha at any distance). Non-finite distances count as far. */
export function realStarFade(distPc: number): number {
  if (!(distPc < Infinity)) return 0;
  const t = Math.min(1, Math.max(0, (distPc - REAL_FADE_START) / (REAL_FADE_END - REAL_FADE_START)));
  return 1 - t * t * (3 - 2 * t);
}

/** Absolute magnitude assumed when the catalog has none (roughly Sun-like). */
export const FALLBACK_ABS_MAG = 5;

const vertexShader = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute float absMag;
attribute vec3 color;
uniform float uMagLimit;
uniform float uMinAlpha;
uniform float uPixelRatio;
uniform float uFade;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  float d = max(length(mvPosition.xyz), 1e-9);
  // apparent magnitude: m = M + 5 log10(d / 10 pc)
  float m = absMag + 5.0 * (log2(d) * 0.30103 - 1.0);
  float b = uMagLimit - m;
  gl_PointSize = clamp(1.2 + b * 1.5, 1.0, 12.0) * uPixelRatio;
  vAlpha = clamp(0.35 + b * 0.22, uMinAlpha, 1.0) * uFade;
  vColor = color;
  gl_Position = projectionMatrix * mvPosition;
  #include <logdepthbuf_vertex>
}
`;

const fragmentShader = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(p, p);
  if (r2 > 1.0) discard;
  float core = exp(-r2 * 14.0);
  float halo = exp(-r2 * 3.5) * 0.45 * (1.0 - r2);
  vec3 col = mix(vColor, vec3(1.0), core * 0.55);
  gl_FragColor = vec4(col, vAlpha * clamp(core + halo, 0.0, 1.0));
  #include <logdepthbuf_fragment>
}
`;

export function createStarPoints(data: StarData, opts: StarPointsOptions = {}): Points {
  const n = data.bpRpQ.length;
  const color = new Float32Array(n * 3);
  const absMag = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const [r, g, b] = bpRpToRGB(bpRpFromQ(data.bpRpQ[i]));
    color[i * 3] = r;
    color[i * 3 + 1] = g;
    color[i * 3 + 2] = b;
    absMag[i] = absMagFromQ(data.absMagQ[i]) ?? FALLBACK_ABS_MAG;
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
  geom.setAttribute('color', new BufferAttribute(color, 3));
  geom.setAttribute('absMag', new BufferAttribute(absMag, 1));
  geom.computeBoundingSphere();

  const material = new ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      uMagLimit: { value: opts.magLimit ?? DEFAULT_MAG_LIMIT },
      uMinAlpha: { value: opts.minAlpha ?? 0.12 },
      uPixelRatio: { value: opts.pixelRatio ?? 1 },
      // layer opacity (far-view fade of the real-star layers, see realStarFade)
      uFade: { value: 1 },
    },
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false,
  });
  const points = new Points(geom, material);
  points.frustumCulled = false;
  if (opts.origin) points.position.set(...opts.origin);
  return points;
}
