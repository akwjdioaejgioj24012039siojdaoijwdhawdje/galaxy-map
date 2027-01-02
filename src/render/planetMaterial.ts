import { isBarred } from '../gen/hidden';
import { warFrag, WAR_LOOK } from './warWorld';
import {
  AdditiveBlending,
  BackSide,
  Color,
  DoubleSide,
  Group,
  Mesh,
  RingGeometry,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  Vector4,
  type IUniform, type Quaternion, type Texture } from 'three';
import type { PlanetClass } from '../core/planetClass';
import { mulberry32 } from '../gen/rng';
import { fineTexture, FINE_GLSL } from './fineTexture';
import { solarMap, type SolarMap } from './solarMaps';

type RGB = [number, number, number];

/** How a planet class is drawn. Pure data (see planetLook); every look is generated, never an image. */
export interface PlanetLook {
  /** 0 = solid surface (heightfield), 1 = banded gas/ice envelope */
  mode: 0 | 1;
  /** surface: low, mid, high, peak; banded: four band colours */
  palette: [RGB, RGB, RGB, RGB];
  /** water (or lava sea) colours, deep and shallow */
  deep: RGB;
  shallow: RGB;
  /** height below which the surface is liquid; -9 = no liquid */
  seaLevel: number;
  /** 1 = the "sea" is molten (emissive), 0 = water */
  lavaSea: number;
  /** polar cap extent (0 none .. 1 whole planet) */
  ice: number;
  /** cloud cover 0..1 (0: no cloud layer) */
  clouds: number;
  cloudColor: RGB;
  /** emissive colour: lava cracks (surface) or thermal night-side glow (banded) */
  emissive: RGB;
  /** 0 none, 1 lava cracks, 2 night-side glow */
  emissiveMode: 0 | 1 | 2;
  atmosphere: RGB;
  /** atmosphere rim strength 0..1.5 */
  atmStrength: number;
  /** surface features 0..1 */
  craters: number;
  dunes: number;
  crevasses: number;
  /** land vegetation tint (temperate/ocean worlds) */
  biome: number;
  /** banded: band count scale, band contrast, turbulence, storm size (0 none) */
  bandFreq: number;
  bandContrast: number;
  turbulence: number;
  storm: number;
  stormColor: RGB;
  /** high-altitude haze that softens the surface (sub-Neptunes, Venus) */
  haze: number;
  /** rings (inner, outer radius in planet radii) or null */
  rings: { inner: number; outer: number; color: RGB } | null;
  /** axial tilt (rad) */
  tilt: number;
  /** real map: tint, and how much of its colour is kept. Many published maps are coloured far too strongly. */
  mapTone?: [number, number, number, number];
  /** domain-warp strength and base noise frequency of the surface */
  warp: number;
  freq: number;
}

const jitter = (c: RGB, r: () => number, amt: number): RGB =>
  c.map((v) => Math.min(1, Math.max(0, v * (1 + (r() - 0.5) * amt)))) as RGB;

/** Generated look of a planet of class `cls`. `solarName` nudges the palette of Solar System planets
 *  (Earth blue/green, Mars red, ...) without changing their class. Deterministic in (cls, seed, name). */
export function planetLook(cls: PlanetClass, seed: number, solarName?: string): PlanetLook {
  const r = mulberry32(seed ^ 0x9e3779b9);
  const L: PlanetLook = {
    mode: 0,
    palette: [
      [0.3, 0.3, 0.3],
      [0.5, 0.48, 0.45],
      [0.65, 0.62, 0.58],
      [0.8, 0.78, 0.75],
    ],
    deep: [0.02, 0.06, 0.2],
    shallow: [0.05, 0.28, 0.42],
    seaLevel: -9,
    lavaSea: 0,
    ice: 0,
    clouds: 0,
    cloudColor: [1, 1, 1],
    emissive: [0, 0, 0],
    emissiveMode: 0,
    atmosphere: [0.5, 0.6, 0.8],
    atmStrength: 0,
    craters: 0,
    dunes: 0,
    crevasses: 0,
    biome: 0,
    bandFreq: 10,
    bandContrast: 1,
    turbulence: 0.6,
    storm: 0,
    stormColor: [0.7, 0.35, 0.2],
    haze: 0,
    rings: null,
    tilt: (r() - 0.5) * 0.6,
    warp: 1.2 + r() * 0.8,
    freq: 1.4 + r() * 0.8,
  };
  if (isBarred({ seed })) return Object.assign(L, WAR_LOOK);
  const j = (c: RGB, amt = 0.25): RGB => jitter(c, r, amt);
  switch (cls) {
    case 'lava':
      L.palette = [j([0.05, 0.045, 0.04]), j([0.1, 0.085, 0.075]), j([0.17, 0.14, 0.12]), j([0.26, 0.22, 0.2])];
      L.seaLevel = -0.18 + r() * 0.12;
      L.lavaSea = 1;
      L.deep = [1.0, 0.32, 0.05];
      L.shallow = [1.0, 0.55, 0.12];
      L.emissive = j([1.0, 0.36, 0.06], 0.15);
      L.emissiveMode = 1;
      L.atmosphere = [1.0, 0.45, 0.2];
      L.atmStrength = 0.35;
      break;
    case 'hot-rocky':
      L.palette = [j([0.22, 0.17, 0.14]), j([0.4, 0.31, 0.24]), j([0.55, 0.43, 0.33]), j([0.68, 0.58, 0.48])];
      L.craters = 0.7;
      L.atmosphere = [1.0, 0.7, 0.45];
      L.atmStrength = 0.2;
      break;
    case 'desert':
      L.palette = [j([0.5, 0.3, 0.15]), j([0.78, 0.55, 0.3]), j([0.9, 0.72, 0.45]), j([0.62, 0.38, 0.24])];
      L.dunes = 1;
      L.craters = 0.15;
      L.atmosphere = [0.95, 0.68, 0.42];
      L.atmStrength = 0.45;
      break;
    case 'temperate-rocky':
      L.palette = [j([0.15, 0.32, 0.12]), j([0.4, 0.38, 0.2]), j([0.45, 0.4, 0.36]), [0.95, 0.96, 0.98]];
      L.seaLevel = -0.05 + r() * 0.15;
      L.ice = 0.12 + r() * 0.1;
      L.clouds = 0.38 + r() * 0.12;
      L.biome = 1;
      L.atmosphere = [0.35, 0.6, 1.0];
      L.atmStrength = 0.9;
      break;
    case 'ocean':
      L.palette = [j([0.2, 0.38, 0.16]), j([0.5, 0.46, 0.3]), j([0.5, 0.45, 0.4]), [0.95, 0.96, 0.98]];
      L.deep = j([0.01, 0.05, 0.18]);
      L.shallow = j([0.04, 0.35, 0.48]);
      L.seaLevel = 0.32 + r() * 0.08;
      L.ice = 0.08 + r() * 0.08;
      L.clouds = 0.48 + r() * 0.12;
      L.biome = 0.7;
      L.atmosphere = [0.4, 0.66, 1.0];
      L.atmStrength = 1.0;
      break;
    case 'ice':
      L.palette = [j([0.5, 0.64, 0.78], 0.1), j([0.74, 0.84, 0.93], 0.08), [0.92, 0.95, 0.99], [1, 1, 1]];
      L.crevasses = 1;
      L.craters = 0.3;
      L.atmosphere = [0.6, 0.8, 1.0];
      L.atmStrength = 0.3;
      break;
    case 'unknown-rocky':
      L.craters = 1;
      L.atmStrength = 0.08;
      L.atmosphere = [0.7, 0.72, 0.78];
      break;
    case 'gas-giant': {
      L.mode = 1;
      const alt = r();
      L.palette =
        alt < 0.6
          ? [j([0.86, 0.76, 0.6]), j([0.62, 0.45, 0.3]), j([0.96, 0.92, 0.82]), j([0.56, 0.32, 0.2])]
          : alt < 0.8
            ? [j([0.78, 0.74, 0.66]), j([0.55, 0.52, 0.48]), j([0.92, 0.9, 0.84]), j([0.45, 0.4, 0.35])]
            : [j([0.9, 0.78, 0.5]), j([0.75, 0.55, 0.3]), j([0.98, 0.9, 0.7]), j([0.6, 0.42, 0.25])];
      L.bandFreq = 12 + r() * 10;
      L.turbulence = 0.5 + r() * 0.6;
      L.storm = r() < 0.6 ? 0.7 + r() * 0.5 : 0;
      L.atmosphere = [0.95, 0.85, 0.65];
      L.atmStrength = 0.5;
      if (r() < 0.25) L.rings = { inner: 1.3, outer: 1.9 + r() * 0.5, color: j([0.8, 0.72, 0.6]) };
      break;
    }
    case 'hot-jupiter':
      L.mode = 1;
      L.palette = [j([0.42, 0.16, 0.08]), j([0.72, 0.36, 0.14]), j([0.22, 0.08, 0.05]), j([0.9, 0.58, 0.28])];
      L.bandFreq = 8 + r() * 6;
      L.turbulence = 0.8 + r() * 0.5;
      L.emissive = [1.0, 0.32, 0.06];
      L.emissiveMode = 2;
      L.atmosphere = [1.0, 0.5, 0.25];
      L.atmStrength = 1.0;
      L.tilt = 0;
      break;
    case 'ice-giant':
      L.mode = 1;
      L.palette = [j([0.58, 0.77, 0.84], 0.1), j([0.5, 0.69, 0.8], 0.1), j([0.66, 0.83, 0.88], 0.1), j([0.45, 0.62, 0.76], 0.1)];
      L.bandFreq = 9 + r() * 6;
      L.bandContrast = 0.35;
      L.turbulence = 0.4;
      L.storm = r() < 0.3 ? 0.6 : 0;
      L.stormColor = [0.28, 0.38, 0.52];
      L.atmosphere = [0.58, 0.8, 0.95];
      L.atmStrength = 0.9;
      L.haze = 0.3;
      if (r() < 0.2) L.rings = { inner: 1.6, outer: 2.0, color: [0.45, 0.48, 0.52] };
      break;
    case 'sub-neptune':
      L.mode = 1;
      L.palette = [j([0.74, 0.8, 0.9], 0.12), j([0.86, 0.8, 0.86], 0.12), j([0.7, 0.8, 0.86], 0.12), j([0.82, 0.86, 0.78], 0.12)];
      L.bandFreq = 7 + r() * 5;
      L.bandContrast = 0.7;
      L.turbulence = 0.5;
      L.atmosphere = [0.72, 0.82, 1.0];
      L.atmStrength = 1.2;
      L.haze = 0.55;
      break;
  }
  // airless / dry worlds: calmer warp (less "swirly"), continents for worlds with water
  if (L.biome === 0) L.warp *= 0.45;
  if (solarName) nudgeSolar(L, solarName);
  return L;
}

/** Hand-tuned looks for Solar System planets (still generated approximations, not images). */
function nudgeSolar(L: PlanetLook, name: string): void {
  switch (name) {
    case 'Mercury':
      L.palette = [
        [0.28, 0.27, 0.26],
        [0.46, 0.44, 0.42],
        [0.6, 0.58, 0.56],
        [0.72, 0.7, 0.68],
      ];
      L.dunes = 0;
      L.craters = 1;
      L.atmStrength = 0.02;
      L.tilt = 0.0006;
      break;
    case 'Venus':
      L.mapTone = [1, 0.98, 0.98, 0.62];
      L.clouds = 1;
      L.cloudColor = [0.95, 0.85, 0.62];
      L.haze = 0.8;
      L.atmosphere = [1.0, 0.85, 0.55];
      L.atmStrength = 1.1;
      L.ice = 0;
      L.seaLevel = -9;
      L.tilt = 0.05;
      break;
    case 'Earth':
      L.mapTone = [1.16, 1.12, 1.06, 0.86];
      L.palette = [
        [0.12, 0.3, 0.1],
        [0.42, 0.38, 0.22],
        [0.42, 0.38, 0.34],
        [0.95, 0.96, 0.98],
      ];
      L.deep = [0.015, 0.05, 0.2];
      L.shallow = [0.05, 0.3, 0.45];
      L.seaLevel = 0.08;
      L.ice = 0.16;
      L.clouds = 0.42;
      L.tilt = 0.409;
      break;
    case 'Mars':
      L.mapTone = [1.16, 1.14, 1.12, 0.82];
      L.palette = [
        [0.45, 0.2, 0.1],
        [0.66, 0.33, 0.17],
        [0.78, 0.47, 0.28],
        [0.55, 0.3, 0.2],
      ];
      L.crevasses = 0;
      L.craters = 0.6;
      L.dunes = 0.4;
      L.ice = 0.07;
      L.atmosphere = [0.95, 0.6, 0.45];
      L.atmStrength = 0.25;
      L.tilt = 0.44;
      break;
    case 'Jupiter':
      L.palette = [
        [0.86, 0.76, 0.62],
        [0.64, 0.46, 0.32],
        [0.97, 0.93, 0.84],
        [0.58, 0.34, 0.22],
      ];
      L.bandFreq = 17;
      L.storm = 1;
      L.stormColor = [0.75, 0.36, 0.22];
      L.rings = null;
      L.tilt = 0.055;
      break;
    case 'Saturn':
      L.palette = [
        [0.9, 0.82, 0.62],
        [0.78, 0.66, 0.46],
        [0.95, 0.9, 0.74],
        [0.72, 0.6, 0.42],
      ];
      L.bandFreq = 14;
      L.bandContrast = 0.55;
      L.storm = 0;
      L.rings = { inner: 1.24, outer: 2.27, color: [0.86, 0.78, 0.64] };
      L.tilt = 0.466;
      break;
    case 'Uranus':
      L.mapTone = [0.96, 1.02, 1.02, 0.7];
      L.palette = [
        [0.62, 0.86, 0.9],
        [0.58, 0.83, 0.88],
        [0.66, 0.88, 0.92],
        [0.55, 0.8, 0.86],
      ];
      L.bandContrast = 0.2;
      L.storm = 0;
      L.rings = { inner: 1.94, outer: 2.0, color: [0.4, 0.42, 0.45] };
      L.tilt = 1.706;
      break;
    case 'Neptune':
      // Voyager's famous deep blue was a strengthened picture: it is a pale greenish blue
      L.mapTone = [1.12, 1.3, 1.3, 0.36];
      L.palette = [
        [0.52, 0.71, 0.84],
        [0.48, 0.67, 0.81],
        [0.58, 0.76, 0.88],
        [0.44, 0.62, 0.77],
      ];
      L.bandContrast = 0.45;
      L.storm = 0.7;
      L.stormColor = [0.3, 0.45, 0.62];
      L.atmosphere = [0.55, 0.74, 0.95];
      L.rings = null;
      L.tilt = 0.494;
      break;
    case 'Pluto':
      L.palette = [
        [0.45, 0.32, 0.24],
        [0.7, 0.6, 0.5],
        [0.88, 0.84, 0.78],
        [0.96, 0.94, 0.9],
      ];
      L.crevasses = 0.4;
      L.tilt = 2.14;
      break;
  }
}

// --- GLSL -------------------------------------------------------------------------------------

/** 3D simplex noise (Ashima Arts / Stefan Gustavson, MIT), fBm, ridged noise and a cell hash. */
export const NOISE_GLSL = /* glsl */ `
float sq(float x) { return x * x; }
vec3 n_mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 n_mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 n_permute(vec4 x) { return n_mod289(((x * 34.0) + 1.0) * x); }
vec4 n_taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }
float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = n_mod289(i);
  vec4 p = n_permute(n_permute(n_permute(i.z + vec4(0.0, i1.z, i2.z, 1.0)) + i.y + vec4(0.0, i1.y, i2.y, 1.0))
    + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = n_taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}
float fbm(vec3 p, int oct) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 8; i++) {
    if (i >= oct) break;
    s += a * snoise(p);
    p = p * 2.03 + vec3(1.7, 9.2, 3.1);
    a *= 0.5;
  }
  return s;
}
float ridged(vec3 p, int oct) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 6; i++) {
    if (i >= oct) break;
    float r = 1.0 - abs(snoise(p));
    s += a * r * r;
    p = p * 2.1 + vec3(3.3, 1.1, 7.7);
    a *= 0.5;
  }
  return s;
}
vec3 hash33(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
// crater field: bowls with raised rims (height offset, ~-1..0.3)
float craterField(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  float h = 0.0;
  float rimAcc = 0.0;
  for (int x = -1; x <= 1; x++)
  for (int y = -1; y <= 1; y++)
  for (int z = -1; z <= 1; z++) {
    vec3 g = vec3(float(x), float(y), float(z));
    vec3 o = hash33(i + g);
    if (o.y < 0.45) continue;
    float rad = 0.18 + 0.3 * o.z * o.z;
    float d = length(f - g - o) / rad;
    if (d < 1.6) {
      float bowl = d < 1.0 ? (d * d - 1.0) : 0.0;
      h = min(h, bowl);
      rimAcc = max(rimAcc, 0.35 * exp(-sq((d - 1.0) / 0.22)));
    }
  }
  return h + rimAcc;
}
`;

const LOGDEPTH_VERT_HEAD = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
`;
export const LOGDEPTH_FRAG_HEAD = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
`;

const SPHERE_VERT = /* glsl */ `
${LOGDEPTH_VERT_HEAD}
varying vec3 vObj;
varying vec3 vNormalW;
varying vec3 vPosW;
varying vec2 vMapUv;
varying vec3 vSun; // toward the star, as the turning body sees it
varying float vSize; // its radius in the scene
uniform vec3 uLightDir;
void main() {
  vMapUv = uv;
  vSize = length(modelMatrix[1].xyz);
  vSun = normalize(uLightDir * mat3(modelMatrix));
  vObj = normalize(position);
  vNormalW = normalize(mat3(modelMatrix) * normal);
  vec4 w = modelMatrix * vec4(position, 1.0);
  vPosW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
  #include <logdepthbuf_vertex>
}
`;

const LIGHT_UNIFORMS = /* glsl */ `
uniform vec3 uLightDir;   // world, toward the star
uniform vec3 uLightColor;
uniform float uTime;
uniform vec3 uSeedOff;
`;

// rings, as seen from the planet and by the ring itself
const RING_GLSL = /* glsl */ `
uniform float uInner, uOuter;
uniform float uUseRingMap;
uniform sampler2D uRingMap;
float ringDensity(float r, out float n) {
  float u = (r - uInner) / (uOuter - uInner);
  n = snoise(vec3(u * 38.0, uSeedOff.x, 0.0)) * 0.5 + snoise(vec3(u * 140.0, uSeedOff.y, 1.0)) * 0.3;
  if (uUseRingMap > 0.5) return u > 0.0 && u < 1.0 ? min(texture2D(uRingMap, vec2(u, 0.5)).a * 1.1, 1.0) : 0.0;
  float dens = smoothstep(0.0, 0.06, u) * (1.0 - smoothstep(0.9, 1.0, u)) * (0.55 + 0.45 * n);
  return clamp(dens * (1.0 - 0.85 * exp(-sq((u - 0.63) / 0.025))), 0.0, 1.0); // a Cassini-like gap
}
`;

// slopes read off a picture of the surface: how much more light a place gets than a smooth ball would
const RELIEF_GLSL = /* glsl */ `
float relief(vec3 o, vec3 sun, float here, float east, float north) {
  vec3 e = normalize(vec3(o.z, 1e-5, -o.x));
  return (here - east) * dot(e, sun) + (here - north) * dot(cross(o, e), sun);
}
`;

/** What the maps are too coarse for: finer and finer noise, each step coming in as the camera gets near enough to see it. */
const CLOSE_GLSL = /* glsl */ `
uniform float uGrain; // how many sizes of it there are
// .xyz: which way it rises, the same for every step; .w: how high
vec4 snoiseG(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = n_mod289(i);
  vec4 p = n_permute(n_permute(n_permute(i.z + vec4(0.0, i1.z, i2.z, 1.0)) + i.y + vec4(0.0, i1.y, i2.y, 1.0))
    + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = n_taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  vec4 m2 = m * m, m4 = m2 * m2;
  vec4 along = vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3));
  vec4 t = m2 * m * along;
  vec3 grad = -8.0 * (t.x * x0 + t.y * x1 + t.z * x2 + t.w * x3) + m4.x * p0 + m4.y * p1 + m4.z * p2 + m4.w * p3;
  return 42.0 * vec4(grad, dot(m4, along));
}
vec4 closeUp(vec3 o, float from, float px, float most) {
  vec4 s = vec4(0.0);
  float a = 0.5, f = from;
  for (int i = 0; i < 6; i++) {
    if (float(i) >= min(most, uGrain) || (i > 3 && uDetail < 0.9)) break; // phones
    float seen = 1.0 - smoothstep(0.15, 0.45, f * px);
    if (seen <= 0.0) break;
    s += a * seen * snoiseG(o * f + float(i) * 3.7);
    f *= 2.17;
    a *= 0.72;
  }
  return s;
}
// how much more light a slope gets than flat ground does
float facing(vec3 rise, vec3 o, vec3 sun) { return -dot(rise - o * dot(rise, o), sun); }
vec3 bumpNormal(vec3 n, float h, float strength) {
  // heights are in radii, so places must be too: or a small ball gets slopes many times too steep
  vec3 dpdx = dFdx(vPosW) / vSize, dpdy = dFdy(vPosW) / vSize;
  float dhdx = dFdx(h), dhdy = dFdy(h);
  vec3 r1 = cross(dpdy, n), r2 = cross(n, dpdx);
  float det = dot(dpdx, r1);
  if (abs(det) < 1e-12) return n;
  vec3 grad = sign(det) * (dhdx * r1 + dhdy * r2);
  return normalize(abs(det) * n - strength * grad);
}

`;

/** The Earth's air in front of what it covers: it takes a little of its light and adds its own blue, more the longer the way through it is.
 *  `mu`: how steeply you look at it, `high`: 1 for the ground, less for what stands above part of the air, `day`: -1..1, how high the sun stands. */
const VEIL_GLSL = /* glsl */ `
vec3 veil(vec3 c, float mu, float high, float day) {
  vec3 through = exp(-vec3(0.045, 0.078, 0.128) * high / (mu + 0.075));
  float lit = smoothstep(-0.16, 0.55, day);
  vec3 air = mix(vec3(0.62, 0.42, 0.34), vec3(0.5, 0.68, 0.94) * mix(0.72, 1.0, 1.0 - smoothstep(0.0, 0.35, mu)), smoothstep(-0.05, 0.3, day)) * lit;
  return c * through + air * (1.0 - through);
}
`;

const SURFACE_FRAG = /* glsl */ `
${LOGDEPTH_FRAG_HEAD}
${LIGHT_UNIFORMS}
uniform vec3 uPal0, uPal1, uPal2, uPal3;
uniform vec3 uDeep, uShallow;
uniform float uSea, uLavaSea, uIce, uCraters, uDunes, uCrevasses, uBiome;
uniform vec3 uEmissive;
uniform int uEmissiveMode;
uniform vec3 uAtm;
uniform float uAtmStrength, uHaze;
uniform float uBandFreq, uBandContrast, uTurb, uStorm;
uniform vec3 uStormColor, uStormDir;
uniform float uWarp, uFreq;
uniform sampler2D uMap, uCloudsWater;
uniform vec4 uMapTone;
varying vec2 vMapUv;
uniform float uDetail; // 1 in the planet view, lower for small planets
varying vec3 vObj;
varying vec3 vNormalW;
varying vec3 vPosW;
varying vec3 vSun;
varying float vSize;
uniform vec4 uHits[10]; // wounds: where (as the turning body has it), and how wide (rad)
uniform float uHot[10];
uniform float uHurt;    // 0: whole, 1: about to fall apart
uniform float uDrift; // how far the clouds are ahead of the ground, in turns
${NOISE_GLSL}
${RING_GLSL}
${RELIEF_GLSL}
${VEIL_GLSL}
${FINE_GLSL}
const vec3 LUM = vec3(0.3, 0.59, 0.11);

${CLOSE_GLSL}
vec3 rotateAround(vec3 v, vec3 axis, float a) {
  float c = cos(a), s = sin(a);
  return v * c + cross(axis, v) * s + axis * dot(axis, v) * (1.0 - c);
}

void main() {
  vec3 N0 = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vPosW);
  vec3 L = normalize(uLightDir);
  vec3 o = vObj;
  vec3 col;
  vec3 emis = vec3(0.0);
  float h = 0.0;
  float bump = 0.0;
  float wet = 0.0;
  float slope = 0.0;
  vec3 rise = vec3(0.0); // slopes of what the camera is near enough to see
  float icy = 0.0; // light sinks in and comes out blue; smooth parts shine
  int oct = uDetail > 0.5 ? 6 : 4;
  // how much of the ball one pixel covers: what is finer than that would only flicker
  float px = length(fwidth(vObj));

  if (uUseMap > 0.5) {
    // ---- real map; fine noise only stands in for detail below the map's resolution ----
    vec2 muv = vMapUv;
    float gas = 0.0;
    if (uMode == 1 && uDetail > 0.5) {
      // gas: the map is pulled into threads and eddies, drawn out along the wind
      vec3 g = vec3(o.x * 0.5, o.y * 2.2, o.z * 0.5);
      vec3 slow = vec3(snoise(g * 9.0), snoise(g.zxy * 9.0 + 4.0), snoise(g.yzx * 9.0 + 8.0));
      float near_ = 1.0 - smoothstep(0.0012, 0.007, px);
      float eddy = closeUp(g + slow * 0.05, 14.0, px * 2.0, 6.0).w, other = closeUp(g.zxy + slow * 0.05 + 9.0, 17.0, px * 2.0, 4.0).w;
      vec4 thread = closeUp(g * vec3(0.6, 1.8, 0.6) + vec3(eddy, other, -eddy) * 0.06, 30.0, px * 2.6, 6.0);
      muv += vec2(eddy * 0.010, other * 0.0042) * near_;
      gas = (0.16 * eddy + 0.2 * thread.w) * near_ * min(1.0, uBandContrast * 1.3);
      rise = 0.06 * thread.xyz * near_ * min(1.0, uBandContrast * 1.3);
    }
    col = texture2D(uMap, muv).rgb;
    col *= 1.0 + gas;
    col = max(mix(vec3(dot(col, LUM)), col, uMapTone.a), 0.0) * uMapTone.rgb;
    // the same way on the ground everywhere: toward the poles the map is drawn out
    vec2 off = vec2(0.0008 / max(0.06, length(o.xz)), 0.0016) * mix(1.6, 1.0, uDetail);
    if (uUseMap < 1.5) slope = relief(o, vSun, dot(col, LUM), dot(texture2D(uMap, vMapUv + vec2(off.x, 0.0)).rgb, LUM), dot(texture2D(uMap, vMapUv + vec2(0.0, off.y)).rgb, LUM));
    slope *= uMode == 0 ? 2.2 : 1.1;
    icy = uMode == 0 ? smoothstep(0.62, 0.9, dot(col, LUM)) * smoothstep(-0.02, 0.04, col.b - col.r + 0.03) : 0.0;
    if (uMode == 0) {
      bool real = uUseMap > 1.5;
      float big, small;
      vec4 wide = fineAt(o, 3.1, px, big), ground = fineAt(o, 27.0, px, small);
      float near_ = 1.0 - smoothstep(0.0008, 0.005, px);
      if (real) {
        // a coast that is a blur on the map becomes a line with bays and capes
        wet = texture2D(uCloudsWater, vMapUv).g;
        float was = wet;
        wet = mix(wet, smoothstep(0.4, 0.6, wet + 0.16 * ground.w + 0.1 * wide.w), near_);
        // deep water: nearly black, a little greener where it is rich in life
        col = mix(col, mix(vec3(0.016, 0.05, 0.112), vec3(0.018, 0.066, 0.105), smoothstep(0.5, 0.8, abs(o.y))) * (1.0 + 0.12 * big), wet);
        col = mix(col, vec3(0.16, 0.17, 0.09), clamp(was - wet, 0.0, 1.0) * near_ * 0.8);
      }
      // the maps carry their own shading: this only breaks up the blur
      col *= 1.0 + (0.16 * ground.w + 0.1 * wide.w + 0.16 * small) * near_ * (1.0 - wet);
      col = mix(col, col * vec3(1.08, 1.0, 0.88), clamp(big, -0.7, 0.7) * 0.2 * (1.0 - wet) * near_);
      rise = (uCraters > 0.0 ? 0.55 : real ? 0.2 : 0.35) * (ground.xyz + 0.4 * wide.xyz) * (1.0 - wet) * near_;
    }
  } else if (uMode == 0) {
    // ---- solid surface: domain-warped fBm continents ----
    vec3 p = o * uFreq + uSeedOff;
    vec3 q = vec3(fbm(p, 3), fbm(p + vec3(5.2, 1.3, 2.8), 3), fbm(p + vec3(1.7, 9.2, 3.1), 3));
    vec3 pw = p + uWarp * q;
    // continents (smooth, drives the lighting relief) + finer terrain
    float hLow = fbm(pw, 3);
    float fineSeen = 1.0 - smoothstep(0.012, 0.05, px * uFreq);
    h = hLow + 0.125 * fineSeen * fbm(pw * 8.4 + vec3(3.1, 7.4, 1.9), oct - 3);
    float detail = fbm(o * 9.0 + uSeedOff * 1.3, uDetail > 0.5 ? 4 : 2) * (1.0 - smoothstep(0.02, 0.07, px));
    float lat = abs(o.y);
    float hl = h + 0.04 * detail;
    float crShade = 0.0;
    bump = hLow + 0.3 * (h - hLow);
    if (uCraters > 0.0) {
      float cr = craterField(o * 4.0 + uSeedOff) * 0.6 + craterField(o * 9.0 + uSeedOff.zxy) * 0.3;
      cr *= 1.0 - smoothstep(0.02, 0.08, px);
      hl += cr * 0.12 * uCraters;
      bump += cr * 1.2 * uCraters;
      crShade = cr * uCraters;
    }
    float e = clamp((hl - uSea) / max(0.7 - uSea, 0.2), 0.0, 1.0);
    float strata = fbm(vec3(o.x * 2.0, o.y * 2.0 + h * 6.0, o.z * 2.0) + uSeedOff.yzx, 3);
    // land
    col = mix(uPal0, uPal1, smoothstep(0.1, 0.5, e));
    col = mix(col, uPal2, smoothstep(0.45, 0.85, e));
    col *= 0.85 + 0.3 * detail;
    // regional albedo variation (maria, plains, layered terrain) and crater floors/rims
    col *= 0.82 + 0.36 * smoothstep(-0.4, 0.4, strata);
    col *= 1.0 + 0.35 * crShade;
    if (uBiome > 0.0) {
      float moist = fbm(o * 1.7 + uSeedOff.yzx + 0.5 * q, 3) - 0.25 * smoothstep(0.15, 0.4, lat) * (1.0 - smoothstep(0.4, 0.6, lat));
      vec3 desertC = vec3(0.72, 0.6, 0.4);
      vec3 forest = uPal0 * vec3(0.7, 0.85, 0.7);
      vec3 tundra = vec3(0.45, 0.43, 0.38);
      vec3 b = mix(desertC, uPal0, smoothstep(-0.3, -0.08, moist));
      b = mix(b, forest, smoothstep(0.15, 0.35, moist) * (1.0 - e));
      b = mix(b, tundra, smoothstep(0.45, 0.65, lat));
      col = mix(col, b * (0.85 + 0.3 * detail), uBiome * (1.0 - smoothstep(0.35, 0.7, e)));
      // beaches
      col = mix(col, vec3(0.78, 0.72, 0.55), (1.0 - smoothstep(0.0, 0.02, (h - uSea) / 0.7)) * uBiome * 0.5);
      // snow on high ground
      col = mix(col, uPal3, smoothstep(0.72, 0.85, e + 0.1 * detail));
    } else {
      col = mix(col, uPal3, smoothstep(0.8, 1.0, e) * 0.6);
    }
    if (uDunes > 0.0) {
      vec3 dir = normalize(vec3(0.8, 0.2, 0.55) + 0.4 * q);
      float d = sin(dot(o, dir) * 160.0 + 10.0 * fbm(o * 3.0 + uSeedOff, 3));
      d *= 1.0 - smoothstep(0.004, 0.015, px); // 25 to a radius
      float dunes = d * smoothstep(0.1, 0.5, 0.5 + 0.5 * fbm(o * 2.0 + uSeedOff.zyx, 2));
      bump += 0.012 * dunes * uDunes;
      col *= 1.0 + 0.06 * dunes * uDunes;
      col = mix(col, uPal2 * 1.05, 0.25 * uDunes * smoothstep(0.2, 0.9, 0.5 + 0.5 * q.x));
    }
    if (uCrevasses > 0.0) {
      float r = ridged(o * 5.0 + 1.5 * q + uSeedOff, 3);
      float crev = smoothstep(0.62, 0.8, r);
      col = mix(col, vec3(0.22, 0.42, 0.62), crev * 0.75 * uCrevasses);
      bump -= crev * 0.05 * uCrevasses;
      icy = uCrevasses * (1.0 - 0.5 * crev);
      // faint blue subsurface tint in lowlands
      col = mix(col, vec3(0.55, 0.72, 0.9), (1.0 - e) * 0.3 * uCrevasses);
    }
    if (uEmissiveMode == 1) {
      float r = ridged(o * 3.2 + 1.2 * q + uSeedOff.yxz, 4);
      float crack = smoothstep(0.58, 0.72, r) * (0.6 + 0.4 * (1.0 - smoothstep(0.0, 0.6, e)));
      float pulse = 0.85 + 0.15 * sin(uTime * 0.8 + 20.0 * detail);
      emis += uEmissive * crack * 1.6 * pulse;
      col *= 1.0 - 0.6 * crack;
    }
    if (uDetail > 0.5) {
      vec4 near_ = closeUp(o + 0.02 * q, 34.0, px, 6.0);
      float blot = closeUp(o.yzx + 3.0, 21.0, px, 4.0).w;
      hl += 0.03 * near_.w;
      rise = 0.16 * near_.xyz;
      col *= 1.0 + 0.2 * near_.w + 0.16 * blot;
    }
    // liquid
    float edge = min(fwidth(hl), 0.25) * 0.7 + 1e-4; // a coast finer than a pixel is a mix of land and water
    float sea = smoothstep(-edge, edge, uSea - hl);
    if (sea > 0.0) {
      float depth = max(uSea - hl, 0.0);
      vec3 water = mix(uShallow, uDeep, smoothstep(0.0, 0.22, depth));
      if (uLavaSea > 0.5) {
        float flow = fbm(o * 7.0 + uSeedOff + vec3(uTime * 0.03, 0.0, 0.0), 3);
        emis += mix(uShallow, uDeep, smoothstep(0.0, 0.12, depth)) * (1.1 + 0.5 * flow) * sea;
        col = mix(col, vec3(0.04, 0.02, 0.01), sea);
        bump = mix(bump, uSea + 0.01 * flow, sea);
      } else {
        col = mix(col, water, sea);
        wet = sea;
        bump = mix(bump, uSea, smoothstep(0.0, 0.04, depth));
        rise *= 1.0 - sea;
      }
    }
    // polar ice
    if (uIce > 0.0) {
      float cap = smoothstep(1.0 - uIce - 0.03, 1.0 - uIce + 0.03, lat + 0.12 * q.y + 0.02 * detail);
      col = mix(col, vec3(0.93, 0.96, 1.0), cap);
      wet *= 1.0 - cap;
      icy = max(icy, cap);
    }
  } else {
    // ---- banded envelope: latitude bands, turbulence, storms ----
    vec3 s = o;
    if (uStorm > 0.0) {
      float d = length(o - uStormDir);
      float r = 0.18 * uStorm;
      s = rotateAround(o, uStormDir, 5.0 * exp(-(d * d) / (r * r)));
    }
    float lat = s.y;
    vec3 tp = vec3(s.x * 1.8, s.y * 7.0, s.z * 1.8) + uSeedOff + vec3(uTime * 0.004, 0.0, 0.0);
    float q1 = fbm(tp, 4);
    float warpv = fbm(tp * 1.7 + vec3(2.0 * q1, 0.4 * q1, 2.0 * q1), oct > 4 ? 5 : 3);
    float fine = fbm(vec3(s.x * 4.0, s.y * 18.0, s.z * 4.0) + uSeedOff.zxy + 0.8 * warpv, 3);
    float t = lat * uBandFreq + uTurb * (0.6 * q1 + 0.8 * warpv) * (1.0 + 0.6 * sin(lat * uBandFreq)) + 0.2 * fine;
    float v1 = 0.5 + 0.5 * sin(t);
    float v2 = 0.5 + 0.5 * sin(t * 1.73 + 2.1 + 0.6 * warpv);
    float v3 = 0.5 + 0.5 * sin(t * 0.47 + 0.7);
    vec3 band = mix(uPal0, uPal1, v1);
    band = mix(band, uPal2, smoothstep(0.55, 1.0, v2) * 0.85);
    band = mix(band, uPal3, smoothstep(0.65, 1.0, v3) * 0.7);
    vec3 avg = 0.25 * (uPal0 + uPal1 + uPal2 + uPal3);
    col = mix(avg, band, uBandContrast) * (0.92 + 0.16 * fine * uBandContrast);
    if (uStorm > 0.0) {
      float d = length(o - uStormDir);
      float r = 0.13 * uStorm;
      float oval = exp(-(d * d) / (r * r));
      col = mix(col, uStormColor, smoothstep(0.25, 0.8, oval) * 0.85);
    }
    // polar darkening
    col *= mix(1.0, 0.75, smoothstep(0.75, 0.98, abs(o.y)));
    bump = 0.02 * fine;
    if (uEmissiveMode == 2) {
      float night = 1.0 - smoothstep(-0.25, 0.25, dot(N0, L));
      emis += uEmissive * night * (0.45 + 0.35 * v1 + 0.2 * warpv) * 1.2;
    }
  }
  // haze softens contrast
  col = mix(col, uAtm * 0.85 + 0.15, uHaze * 0.45);

  // heights are fractions of the radius: relief is a few % at most
  vec3 N = bumpNormal(N0, bump, (uMode == 0 ? 0.035 : 0.004) * mix(1.0, 0.25, smoothstep(0.006, 0.04, px * (uMode == 0 ? uFreq : 1.0))));
  float ndl0 = dot(N0, L);
  // relief shows most where the light comes in low
  float ndl = dot(N, L) + clamp(slope * (1.0 - wet), -0.45, 0.45) * (1.0 - 0.8 * smoothstep(0.1, 0.75, ndl0));
  ndl += facing(rise, o, vSun) * smoothstep(-0.05, 0.12, ndl0);
  // soft terminator, scattered light reddens it on planets with air
  float diff = clamp((ndl + 0.04) / 1.04, 0.0, 1.0) * smoothstep(-0.12, 0.08, ndl0);
  float term = exp(-sq(ndl0 / 0.18)) * min(uAtmStrength, 1.0);
  bool home = uUseMap > 1.5; // the Earth, as cameras in space see it: sunlight is white there
  vec3 sunC = home ? vec3(dot(uLightColor, LUM) * 1.06) : uLightColor;
  vec3 light = sunC * diff * mix(vec3(1.0), vec3(1.0, 0.55, 0.35), term * (home ? 0.4 : 0.6));
  if (home) {
    // the clouds' shadows fall away from the sun
    vec3 s = normalize(o + (vSun - o * ndl0) * 0.014 / max(ndl0, 0.16));
    vec2 at = vMapUv + vec2(dot(s - o, normalize(vec3(o.z, 1e-5, -o.x))) / (6.2832 * max(length(o.xz), 0.05)) - uDrift, (s.y - o.y) / (3.1416 * max(length(o.xz), 0.05)));
    if (ndl0 > 0.0) light *= 1.0 - 0.6 * smoothstep(0.1, 0.8, textureLod(uCloudsWater, at, log2(max(px * float(textureSize(uCloudsWater, 0).x) * 0.16, 1.0))).r) * smoothstep(0.0, 0.2, ndl0);
  }
  if (uOuter > 0.0 && vSun.y * o.y < 0.0) {
    // the rings stand between this place and the sun
    float n;
    vec3 hit = o - vSun * (o.y / vSun.y);
    light *= 1.0 - 0.72 * ringDensity(length(hit.xz), n);
  }
  // light that sank into ice comes out past the edge of day
  light += uLightColor * icy * vec3(0.10, 0.2, 0.34) * smoothstep(-0.28, 0.12, ndl0) * (1.0 - smoothstep(0.12, 0.6, ndl0));
  vec3 lit = col * (light + 0.012);
  if (uUseMap > 1.5) {
    // the lights of cities, as satellites saw them; clouds drift by above
    float town = texture2D(uCloudsWater, vMapUv).b;
    float late = 1.0 - smoothstep(-0.14, 0.04, ndl0);
    float fine1, fine2, grainy = 0.0;
    lit += col * vec3(0.022, 0.03, 0.05) * late; // by the light of the Moon
    // from low down a town is not one bright patch: streets and districts with the dark land between them
    float towns = 1.0, low = (1.0 - smoothstep(0.00008, 0.0006, px)) * step(0.01, town * late);
    if (low > 0.0) {
      float lanes = fineAt(o, 130.0, px, fine1).w, streets = fineAt(o, 410.0, px, fine2).w;
      grainy = lanes;
      float net = pow(1.0 - min(1.0, 1.6 * abs(fine1)), 6.0) + 0.9 * pow(1.0 - min(1.0, 1.6 * abs(streets)), 5.0) * (0.5 + 0.5 * lanes) + 0.3 * sq(max(fine2, 0.0));
      towns = mix(1.0, 0.05 + 0.85 * net * smoothstep(0.05, 0.5, town), low);
    }
    emis += vec3(1.0, 0.72, 0.4) * town * (0.25 + town) * (4.5 + 3.5 * grainy) * late * towns * mix(0.3, 1.0, smoothstep(0.02, 0.5, length(cameraPosition - vPosW) / vSize));
  }
  // water glint
  if (wet > 0.0) {
    vec3 H = normalize(L + V);
    float nh = max(dot(N, H), 0.0);
    float spec = home
      // waves spread the sun into a wide, soft shine, brighter where you look along the water
      ? (0.1 * pow(nh, 22.0) + 0.1 * pow(nh, 75.0)) * (1.0 + 4.0 * pow(1.0 - max(dot(N0, V), 0.0), 4.0))
      : pow(nh, 90.0) * (uUseMap > 0.5 ? 0.45 : 0.9) + pow(nh, 12.0) * 0.08;
    lit += (home ? vec3(1.0, 0.95, 0.86) : uLightColor) * spec * wet * smoothstep(0.0, 0.1, ndl0);
  }
  if (icy > 0.0) {
    vec3 H = normalize(L + V);
    float sleek = 0.5 + 0.5 * snoise(o * 14.0 + uSeedOff);
    float nh = max(dot(N, H), 0.0);
    lit += uLightColor * icy * (0.05 * pow(nh, 10.0) + 0.22 * sleek * pow(nh, 70.0)) * smoothstep(0.0, 0.1, ndl0);
  }
  // limb darkening for envelopes
  float mu = max(dot(N0, V), 0.0);
  if (uMode == 1) lit *= mix(0.55, 1.0, pow(mu, 0.35));
  // atmosphere rim (Fresnel) on the lit side
  float fres = pow(1.0 - mu, 3.0);
  float dayRim = smoothstep(-0.25, 0.4, ndl0);
  if (home) {
    // right above the air it looks as it did from inside: brighter ground, less blue in front of it
    float low = 1.0 - smoothstep(0.012, 0.16, length(cameraPosition - vPosW) / vSize * max(mu, 0.12));
    // and there the eye is used to dusk: the light of the whole sky counts
    lit += col * low * smoothstep(-0.18, 0.2, ndl0) * vec3(0.37, 0.47, 0.58) * (1.0 + 3.4 * wet);
    lit = veil(lit * (1.0 + 0.75 * low * (1.0 - wet)), mu + 0.14 * low, 1.0 - 0.35 * low, ndl0);
  }
  else {
    // a bare world right below you is as bright as its ground is from above
    float low = (1.0 - smoothstep(0.02, 0.2, length(cameraPosition - vPosW) / vSize * max(mu, 0.12))) * (1.0 - smoothstep(0.02, 0.1, uAtmStrength));
    lit += low * (0.5 * lit + col * uLightColor * 0.14 * smoothstep(-0.05, 0.35, ndl0));
    lit += uAtm * uLightColor * fres * uAtmStrength * dayRim * 0.9;
  }
  lit = mix(lit, uAtm * uLightColor * diff, uHaze * 0.25 * (0.4 + 0.6 * fres));
  if (uHurt > 0.0) {
    float pit = 0.0, burn = 0.0, hot = 0.0, near_ = 9.0, tilt = 0.0;
    float rough = snoise(o * 11.0 + uSeedOff) * 0.16 + snoise(o * 29.0) * 0.08;
    for (int i = 0; i < 10; i++) {
      vec4 k = uHits[i];
      if (k.w <= 0.0) continue;
      float along = dot(o, k.xyz), a = acos(clamp(along, -1.0, 1.0)), d = a / k.w + rough;
      pit = max(pit, 1.0 - smoothstep(0.8, 1.0, d));
      burn = max(burn, 1.0 - smoothstep(0.9, 2.5, d));
      hot = max(hot, uHot[i] * (1.0 - smoothstep(0.1, 1.15, d)) + 0.35 * uHot[i] * (1.0 - smoothstep(0.9, 1.9, d)));
      near_ = min(near_, a);
      // the near wall of the hole lies in shade, the far one and the outer rim catch the sun
      vec3 away = (o - k.xyz * along) / max(sin(a), 1e-3);
      tilt += dot(away, vSun) * (smoothstep(0.25, 0.85, d) * (1.0 - smoothstep(0.9, 1.0, d)) * -1.0 + smoothstep(0.95, 1.05, d) * (1.0 - smoothstep(1.05, 1.5, d)) * 0.7);
    }
    float reach = 0.15 + 3.0 * uHurt * uHurt;
    vec3 w = o + 0.16 * vec3(snoise(o * 4.0), snoise(o * 4.0 + 7.0), snoise(o * 4.0 + 13.0));
    float thin = 0.022 + 0.05 * uHurt + px * 1.5;
    float crack = max(1.0 - smoothstep(0.0, thin, abs(snoise(w * 2.1 + uSeedOff))), 0.7 * (1.0 - smoothstep(0.0, thin * 1.5, abs(snoise(w * 5.2)))));
    crack *= (1.0 - smoothstep(reach * 0.6, reach, near_)) * smoothstep(0.0, 0.12, uHurt);
    vec3 basalt = vec3(0.09, 0.075, 0.07) * (1.0 + 1.5 * rough);
    vec3 sunny = uLightColor * (0.03 + clamp(ndl0 + 0.9 * tilt, 0.0, 1.0) * smoothstep(-0.1, 0.1, ndl0));
    lit = mix(lit, lit * 0.28, burn * 0.85);
    lit = mix(lit, basalt * sunny * 3.0, pit);
    lit += uLightColor * max(tilt, 0.0) * smoothstep(-0.05, 0.1, ndl0) * 0.16 * (1.0 - pit);
    float beat = 0.82 + 0.18 * sin(uTime * 2.3 + 9.0 * rough + 4.0 * o.y);
    float lava = clamp(hot * (0.75 + 1.6 * rough) + 0.1 * pit * (0.5 + 3.0 * rough), 0.0, 1.6);
    emis *= 1.0 - burn;
    emis += vec3(1.9, 0.42, 0.05) * lava * beat + vec3(0.9, 0.75, 0.4) * max(lava - 0.72, 0.0) * 1.8;
    emis += vec3(1.7, 0.4, 0.06) * crack * beat * (0.35 + 0.9 * uHurt);
  }
  vec3 outc = lit + emis;
  // let hot emission saturate toward white
  outc += vec3(0.6, 0.5, 0.35) * max(max(outc.r, max(outc.g, outc.b)) - 1.0, 0.0);
  gl_FragColor = vec4(min(outc, vec3(1.0)), 1.0);
  #include <logdepthbuf_fragment>
}
`;

const CLOUD_FRAG = /* glsl */ `
${LOGDEPTH_FRAG_HEAD}
${LIGHT_UNIFORMS}
uniform float uCover;
uniform sampler2D uCloudsWater;
varying vec2 vMapUv;
uniform vec3 uCloudColor;
uniform float uDetail;
uniform mat4 modelMatrix;
varying vec3 vObj;
varying vec3 vNormalW;
varying vec3 vPosW;
varying vec3 vSun;
varying float vSize;
${NOISE_GLSL}
${RELIEF_GLSL}
${CLOSE_GLSL}
${VEIL_GLSL}
${FINE_GLSL}
void main() {
  vec3 o = vObj;
  float slope = 0.0;
  float px = length(fwidth(o));
  vec4 heap = vec4(0.0);
  float c, a;
  if (uUseMap > 1.5) {
    c = texture2D(uCloudsWater, vMapUv).r;
    if (c < 0.03) discard; // clear sky
    // one plain look each is enough for the light on them
    float lod = log2(max(px * float(textureSize(uCloudsWater, 0).x) * 0.16, 1.0));
    vec2 by = vec2(textureLod(uCloudsWater, vMapUv + vec2(0.0012, 0.0), lod).r, textureLod(uCloudsWater, vMapUv + vec2(0.0, 0.0024), lod).r);
    slope = 0.9 * relief(o, vSun, c, by.x, by.y);
    float other, more;
    if (dot(o, vSun) > -0.25) { // nobody sees heaps at night
      vec4 big = fineAt(o, 6.0, px, other);
      heap = fineAt(o + 0.012 * big.xyz, 31.0, px, more);
      heap.w = 0.9 * heap.w + 0.6 * big.w;
    }
    // from close by the blur of the map breaks up into heaps with gaps between them
    float crisp = uDetail * (1.0 - smoothstep(0.0008, 0.004, px));
    c += heap.w * (0.2 + 0.35 * crisp) * smoothstep(0.03, 0.3, c);
    // thin cloud lets the ground through, thick cloud hides it
    a = 1.0 - exp(-4.6 * sq(max(c - mix(0.02, 0.1, crisp), 0.0)) - 0.7 * max(c - mix(0.03, 0.12, crisp), 0.0));
  } else {
    if (uDetail > 0.5) {
      vec3 pull = vec3(snoise(o * 31.0), snoise(o.zxy * 31.0), snoise(o.yzx * 31.0)) * 0.006;
      heap = closeUp(o + pull, 48.0, px, 6.0);
    }
    vec3 p = o * 2.4 + uSeedOff.yzx * 1.7;
    // latitude-dependent drift and swirls
    vec3 w = vec3(fbm(p + vec3(uTime * 0.01, 0.0, 0.0), 3), fbm(p + vec3(4.1, 2.2, uTime * 0.008), 3), 0.0);
    c = fbm(vec3(p.x, p.y * 1.8, p.z) + 0.7 * vec3(w.x, w.y, w.x * w.y), uDetail > 0.5 ? 6 : 4);
    float streak = fbm(vec3(o.x * 3.0, o.y * 18.0, o.z * 3.0) + uSeedOff, 3);
    float thr = (0.5 - uCover) * 0.55;
    a = smoothstep(thr, thr + 0.28, c + 0.15 * streak + 0.3 * heap.w) * 0.92;
  }
  if (uCover >= 0.99) a = 0.92 + 0.08 * c;
  vec3 N = normalize(vNormalW);
  vec3 L = normalize(uLightDir);
  vec3 V = normalize(cameraPosition - vPosW);
  float ndl = dot(N, L);
  slope += (uUseMap > 1.5 ? 0.6 : 0.4) * facing(heap.xyz, o, vSun) * smoothstep(0.1, 0.5, c);
  float diff = clamp((ndl + 0.1) / 1.1, 0.0, 1.0);
  diff *= 1.0 + clamp(slope, -0.5, 0.35) * (1.0 - 0.6 * smoothstep(0.2, 0.9, ndl));
  float shade = 0.8 + 0.2 * c;
  bool home = uUseMap > 1.5;
  vec3 sunC = home ? vec3(dot(uLightColor, vec3(0.3, 0.59, 0.11)) * 1.04) : uLightColor;
  if (home) shade = 0.74 + 0.3 * smoothstep(0.1, 0.8, c);
  vec3 col = (home ? vec3(1.0) : uCloudColor) * sunC * min(diff * 1.25, home ? 1.0 : 0.94) * shade;
  col *= mix(vec3(1.0), vec3(1.0, 0.6, 0.4), exp(-sq(ndl / 0.15)) * (home ? 0.4 : 0.6));
  if (home) col = veil(col, max(dot(N, V), 0.0), 0.3, ndl);
  float edge = smoothstep(0.0, 0.25, dot(N, V));
  // from close above they are as white as over the ground
  float high = length(cameraPosition - modelMatrix[3].xyz) / length(modelMatrix[0].xyz) - 1.0;
  float here = 1.0 - smoothstep(0.02, 0.25, high);
  if (!home) col = mix(col, vec3(0.95, 0.98, 1.03) * dot(col, vec3(0.3, 0.59, 0.11)) * 1.25, 0.8 * here);
  gl_FragColor = vec4(col, a * edge * 0.95);
  #include <logdepthbuf_fragment>
}
`;

const ATMOSPHERE_FRAG = /* glsl */ `
${LOGDEPTH_FRAG_HEAD}
uniform vec3 uLightDir;
uniform vec3 uLightColor;
uniform vec3 uAtm;
uniform float uAtmStrength;
uniform float uK;
uniform float uShell;
uniform mat4 modelMatrix;
varying vec3 vObj;
varying vec3 vNormalW;
varying vec3 vPosW;
void main() {
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vPosW);
  float k = smoothstep(0.0, uK, -dot(V, N));
  float glow = pow(max(k, 0.0), 2.2);
  // close by, the air is a thin bright line on the horizon: how low does this line of sight pass over the ground?
  vec3 eye = (cameraPosition - modelMatrix[3].xyz) * uShell / length(modelMatrix[0].xyz);
  float high = length(eye) - 1.0;
  float close = 1.0 - smoothstep(0.1, 0.9, high), white = 0.0, warm = 0.0;
  float day = smoothstep(-0.35, 0.45, dot(N, normalize(uLightDir)));
  if (close > 0.0) {
    float down = dot(eye, V);
    float low = down > 0.0 ? sqrt(max(dot(eye, eye) - down * down, 0.0)) - 1.0 : high;
    // white where it is thick, blue above, and soon black
    float thin = 0.85 * exp(-max(low, 0.0) / 0.0042) + mix(0.28, 0.55, 1.0 - smoothstep(0.015, 0.2, high)) * exp(-max(low, 0.0) / mix(0.009, 0.013, smoothstep(0.01, 0.08, high)));
    // from just above it, up into the black there is hardly any left: the same fall as in the sky over the ground
    float up = exp(-13.0 * max(0.0, -down / length(eye)));
    thin *= up;
    glow = mix(glow, thin, close);
    white = 0.6 * close * up * exp(-max(low, 0.0) / 0.003);
    // right above the air it is day, dusk or night as it was below, and the sun goes down red
    float by = 1.0 - smoothstep(0.02, 0.25, high);
    vec3 top = normalize(eye), L = normalize(uLightDir), to = -V - top * dot(-V, top), sun = L - top * dot(L, top);
    float e = dot(top, L);
    day = mix(day, smoothstep(-0.2, 0.12, e), by);
    float s = max(e, -0.1) / 0.17;
    warm = by * step(uAtm.r, uAtm.b) * exp(-s * s) * smoothstep(-0.3, -0.02, e) * pow(0.5 + 0.5 * dot(normalize(to + 1e-5), normalize(sun + 1e-5)), 2.5);
  }
  vec3 col = mix(uAtm, vec3(max(uAtm.r, max(uAtm.g, uAtm.b))), white) * mix(vec3(1.0), vec3(1.5, 0.7, 0.4) / max(uAtm, vec3(0.3)) * 0.8, 0.85 * warm) * uLightColor * glow * day * uAtmStrength;
  gl_FragColor = vec4(col, 1.0);
  #include <logdepthbuf_fragment>
}
`;

const RING_VERT = /* glsl */ `
${LOGDEPTH_VERT_HEAD}
varying vec3 vPosW;
varying float vR;
void main() {
  vR = length(position.xy);
  vec4 w = modelMatrix * vec4(position, 1.0);
  vPosW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
  #include <logdepthbuf_vertex>
}
`;

const RING_FRAG = /* glsl */ `
${LOGDEPTH_FRAG_HEAD}
${LIGHT_UNIFORMS}
uniform vec3 uRingColor;
uniform vec3 uCenter;
uniform float uRadius;
uniform vec3 uRingNormal;
varying vec3 vPosW;
varying float vR;
${NOISE_GLSL}
${RING_GLSL}
void main() {
  float u = (vR - uInner) / (uOuter - uInner);
  float n;
  float dens = ringDensity(vR, n);
  vec3 ringCol = uRingColor * (0.75 + 0.35 * n);
  if (uUseRingMap > 0.5) ringCol = texture2D(uRingMap, vec2(u, 0.5)).rgb * vec3(1.75, 1.66, 1.5);
  vec3 L = normalize(uLightDir);
  // planet shadow: does the ray toward the star hit the planet?
  vec3 oc = vPosW - uCenter;
  float b = dot(oc, L);
  float c = dot(oc, oc) - uRadius * uRadius;
  // soft at the edge, softer the farther behind the planet
  float past = sqrt(max(dot(oc, oc) - b * b, 0.0)) / uRadius;
  float shadow = b < 0.0 ? mix(0.06, 1.0, smoothstep(0.985, 1.0 + 0.03 * -b / uRadius, past)) : 1.0;
  vec3 rn = normalize(uRingNormal);
  float lit = 0.35 + 0.65 * abs(dot(rn, L));
  // seen from the dark side the ice shines through where the ring is thin, and glows toward the star
  vec3 V = normalize(cameraPosition - vPosW);
  float under = smoothstep(-0.05, 0.05, -dot(rn, V) * sign(dot(rn, L)));
  lit *= mix(1.0, 0.42 + 0.9 * dens * (1.0 - dens) * 2.0, under);
  lit += (0.25 + 0.75 * under) * 0.9 * pow(max(dot(-V, L), 0.0), 14.0) * (1.0 - 0.6 * dens);
  vec3 col = ringCol * uLightColor * lit * shadow;
  gl_FragColor = vec4(col, dens * 0.85);
  #include <logdepthbuf_fragment>
}
`;

// --- materials ----------------------------------------------------------------------------------

type Uniforms = Record<string, IUniform>;

function seedOffset(seed: number): Vector3 {
  const r = mulberry32(seed);
  return new Vector3(r() * 100 - 50, r() * 100 - 50, r() * 100 - 50);
}

const v3 = (c: RGB): Color => new Color(c[0], c[1], c[2]);

/** Light uniforms shared by every layer of one planet. */
/** How many sizes of fine grain planets show: one setting for all, fewer on a slow machine. */
export const GRAIN = { value: 4 };

export function lightUniforms(seed: number): Uniforms {
  return {
    uLightDir: { value: new Vector3(1, 0.2, 0.4).normalize() },
    uLightColor: { value: new Color(1, 1, 1) },
    uTime: { value: 0 },
    uSeedOff: { value: seedOffset(seed) },
    uGrain: GRAIN,
  };
}

function stormDir(seed: number): Vector3 {
  const r = mulberry32(seed ^ 0x51ed270b);
  const lat = (r() < 0.5 ? -1 : 1) * (0.25 + 0.2 * r());
  const lon = r() * Math.PI * 2;
  return new Vector3(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon));
}

/** What kind of world it is, fixed in its program: the graphics card then only prepares and runs the part for that kind. 1: a real map, 2: with clouds and water too. */
const kindOf = (map: SolarMap | undefined, mode: number): Record<string, string> => ({ uUseMap: map ? (map.cloudsWater ? '2.0' : '1.0') : '0.0', uMode: String(mode) });

/** Real-map uniforms shared by the surface and cloud shaders. */
function mapUniforms(map?: SolarMap, crated = false): Uniforms {
  return {
    uFine: { value: map ? fineTexture(crated ? 'craters' : 'hills') : null },
    uMap: { value: map?.surface ?? null },
    uCloudsWater: { value: map?.cloudsWater ?? null },
  };
}

/** The rings, for themselves and for the shadow they throw; 0 wide where there are none. */
function ringUniforms(L: PlanetLook, map?: SolarMap): Uniforms {
  return {
    uInner: { value: L.rings?.inner ?? 0 },
    uOuter: { value: L.rings?.outer ?? 0 },
    uUseRingMap: { value: map?.ring ? 1 : 0 },
    uRingMap: { value: map?.ring ?? null },
  };
}

/** Surface ShaderMaterial for a planet of class `cls` (generated look, deterministic in seed). */
export function planetMaterial(
  cls: PlanetClass,
  seed: number,
  opts: { solarName?: string; detail?: number; shared?: Uniforms; look?: PlanetLook; map?: SolarMap } = {},
): ShaderMaterial {
  const L = opts.look ?? planetLook(cls, seed, opts.solarName);
  const shared = opts.shared ?? lightUniforms(seed);
  return new ShaderMaterial({
    vertexShader: SPHERE_VERT,
    fragmentShader: isBarred({ seed }) ? warFrag() : SURFACE_FRAG,
    defines: kindOf(opts.map, L.mode),
    uniforms: {
      ...shared,
      ...mapUniforms(opts.map, L.craters > 0),
      uMapTone: { value: L.mapTone ?? [1, 1, 1, 1] },
      ...ringUniforms(L, opts.map),
      uDrift: { value: 0 },
      uPal0: { value: v3(L.palette[0]) },
      uPal1: { value: v3(L.palette[1]) },
      uPal2: { value: v3(L.palette[2]) },
      uPal3: { value: v3(L.palette[3]) },
      uDeep: { value: v3(L.deep) },
      uShallow: { value: v3(L.shallow) },
      uSea: { value: L.seaLevel },
      uLavaSea: { value: L.lavaSea },
      uIce: { value: L.ice },
      uCraters: { value: L.craters },
      uDunes: { value: L.dunes },
      uCrevasses: { value: L.crevasses },
      uBiome: { value: L.biome },
      uEmissive: { value: v3(L.emissive) },
      uEmissiveMode: { value: L.emissiveMode },
      uAtm: { value: v3(L.atmosphere) },
      uAtmStrength: { value: L.atmStrength },
      uHaze: { value: L.haze },
      uBandFreq: { value: L.bandFreq },
      uBandContrast: { value: L.bandContrast },
      uTurb: { value: L.turbulence },
      uStorm: { value: L.storm },
      uStormColor: { value: v3(L.stormColor) },
      uStormDir: { value: stormDir(seed) },
      uWarp: { value: L.warp },
      uFreq: { value: L.freq },
      uDetail: { value: Math.min(FINE, opts.detail ?? 1) },
      uHits: { value: Array.from({ length: 10 }, () => new Vector4()) },
      uHot: { value: new Array<number>(10).fill(0) },
      uHurt: { value: 0 },
    },
  });
}

const ATM_RADIUS = 1.035;
/** how much is added from close by: less on phones */
const FINE = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? 0.8 : 1;
/** the ground of these is young: hardly a crater on it */
const SMOOTH = new Set(['Io', 'Europa', 'Titan', 'Triton', 'Enceladus', 'Venus', 'Pluto']);

/** A planet with all of its layers: tilted group > spinning body (+clouds) + atmosphere shell + rings. */
export class PlanetObject {
  readonly group = new Group();
  /** spins about its local Y axis */
  readonly body: Mesh;
  readonly look: PlanetLook;
  /** shows a real map, not a generated look */
  readonly mapped: boolean;
  private readonly clouds: Mesh | null = null;
  private readonly atmosphere: Mesh | null = null;
  private readonly ring: Mesh | null = null;
  private readonly shared: Uniforms;
  private readonly ringNormal = new Vector3();
  spin = 0;
  /** how far the clouds have got ahead of the ground */
  private drift = 0;

  /** Wounds to show: each has a place (as the body turns) and a width; `hurt` 0..1. */
  wound(at: readonly { dir: Vector3; wide: number; hot: number }[], hurt: number): void {
    const u = (this.body.material as ShaderMaterial).uniforms;
    u.uHurt.value = hurt;
    for (let i = 0; i < 10; i++) {
      const h = at[i];
      (u.uHits.value as Vector4[])[i].set(h?.dir.x ?? 0, h?.dir.y ?? 0, h?.dir.z ?? 0, h?.wide ?? 0);
      (u.uHot.value as number[])[i] = h?.hot ?? 0;
    }
  }
  /** About the colour of the light it sends back. */
  get tint(): Vector3 {
    const l = this.look;
    const c = new Vector3(...l.palette[1]).lerp(new Vector3(...l.palette[2]), 0.5);
    if (l.seaLevel > -1 && !l.lavaSea) c.lerp(new Vector3(...l.shallow), 0.6);
    return c.lerp(new Vector3(...l.cloudColor), 0.4 * l.clouds).multiplyScalar(0.8);
  }
  /** Draw it finer, for someone who comes close. */
  refine(): void {
    if (this.fine) return;
    this.fine = true;
    const old = this.body.geometry;
    const g = new SphereGeometry(1, 144, 72);
    for (const m of [this.body, this.clouds, this.atmosphere]) if (m) m.geometry = g;
    for (const m of [this.body, this.clouds]) if (m) (m.material as ShaderMaterial).uniforms.uDetail.value = FINE;
    old.dispose();
  }
  private fine = false;
  /** What a piece of it looks like from outside: its map, or its colours. */
  get skin(): { map: Texture | null; tone: Vector4; low: Vector3; high: Vector3 } {
    const u = (this.body.material as ShaderMaterial).uniforms;
    return { map: u.uMap.value ? (u.uMap.value as Texture) : null, tone: u.uMapTone.value as Vector4, low: u.uPal0.value as Vector3, high: u.uPal1.value as Vector3 };
  }

  constructor(
    cls: PlanetClass,
    seed: number,
    opts: { solarName?: string; segments?: number; detail?: number; moon?: boolean } = {},
  ) {
    const segs = opts.segments ?? 128;
    const detail = Math.min(FINE, opts.detail ?? 1);
    this.look = planetLook(cls, seed, opts.solarName);
    const map = opts.solarName ? solarMap(opts.solarName) : undefined;
    this.mapped = !!map;
    if (map) {
      // haze and generated clouds would hide the map; Earth's clouds are real
      this.look.haze = 0;
      if (!map.cloudsWater) this.look.clouds = 0;
      if (SMOOTH.has(opts.solarName ?? '')) this.look.craters = 0;
      if (map.ring) this.look.rings = { ...this.look.rings!, inner: 1.24, outer: 2.35 };
      this.look.atmStrength *= 0.7;
      if (opts.solarName === 'Titan') Object.assign(this.look, { atmosphere: [1.0, 0.68, 0.3], atmStrength: 0.9 });
    }
    if (opts.moon && opts.solarName !== 'Titan') this.look.atmStrength = 0; // the other moons have next to no air
    this.shared = lightUniforms(seed);
    const sphere = new SphereGeometry(1, segs, Math.max(8, segs >> 1));
    this.body = new Mesh(sphere, planetMaterial(cls, seed, { look: this.look, shared: this.shared, detail, map }));
    this.group.rotation.z = this.look.tilt;
    this.group.add(this.body);
    const L = this.look;
    if (L.clouds > 0) {
      this.clouds = new Mesh(
        sphere,
        new ShaderMaterial({
          vertexShader: SPHERE_VERT,
          fragmentShader: CLOUD_FRAG,
          defines: kindOf(map, 0),
          uniforms: { ...this.shared, ...mapUniforms(map), uCover: { value: L.clouds }, uCloudColor: { value: v3(L.cloudColor) }, uDetail: { value: detail } },
          transparent: true,
          depthWrite: false,
        }),
      );
      this.clouds.scale.setScalar(1.012);
      this.group.add(this.clouds);
    }
    if (L.atmStrength > 0.05) {
      this.atmosphere = new Mesh(
        sphere,
        new ShaderMaterial({
          vertexShader: SPHERE_VERT,
          fragmentShader: ATMOSPHERE_FRAG,
          uniforms: {
            uLightDir: this.shared.uLightDir,
            uLightColor: this.shared.uLightColor,
            uAtm: { value: v3(L.atmosphere) },
            uAtmStrength: { value: Math.min(1.4, L.atmStrength * 1.2) },
            uK: { value: Math.sqrt(1 - 1 / (ATM_RADIUS * ATM_RADIUS)) },
            uShell: { value: ATM_RADIUS },
          },
          side: BackSide,
          blending: AdditiveBlending,
          transparent: true,
          depthWrite: false,
        }),
      );
      this.atmosphere.scale.setScalar(ATM_RADIUS);
      this.group.add(this.atmosphere);
    }
    if (L.rings) {
      const g = new RingGeometry(L.rings.inner, L.rings.outer, 160, 1);
      this.ring = new Mesh(
        g,
        new ShaderMaterial({
          vertexShader: RING_VERT,
          fragmentShader: RING_FRAG,
          uniforms: {
            ...this.shared,
            ...ringUniforms(L, map),
            uRingColor: { value: v3(L.rings.color) },
            uCenter: { value: new Vector3() },
            uRadius: { value: 1 },
            uRingNormal: { value: this.ringNormal },
          },
          side: DoubleSide,
          transparent: true,
          depthWrite: false,
        }),
      );
      this.ring.rotation.x = -Math.PI / 2; // ring plane = equator (local XZ)
      this.group.add(this.ring);
    }
  }

  /** Turn the middle of the map toward the camera, a little to the sunlit side. `viewDir`: camera -> planet. */
  showMapCentre(viewDir: Vector3): void {
    this.spin = Math.atan2(viewDir.z, -viewDir.x) - 0.4;
  }

  /** Stand exactly like this: the axis along `q`, the middle of the map turned by `turn` (rad). */
  hold(q: Quaternion, turn: number): void {
    this.group.quaternion.copy(q);
    this.spin = turn;
  }

  /** Direction toward the star (world) and its colour. */
  setLight(dirWorld: Vector3, color: Color): void {
    (this.shared.uLightDir.value as Vector3).copy(dirWorld).normalize();
    (this.shared.uLightColor.value as Color).copy(color);
  }

  /** Advance spin and animation; call once per frame after positioning the group. */
  update(dt: number, time: number, spinRate = 0.05): void {
    this.spin += dt * spinRate;
    this.drift += dt * spinRate * 0.15;
    this.body.rotation.y = this.spin;
    if (this.clouds) this.clouds.rotation.y = this.spin + this.drift;
    (this.body.material as ShaderMaterial).uniforms.uDrift.value = this.drift / (2 * Math.PI);
    this.shared.uTime.value = time;
    if (this.ring) {
      this.group.updateMatrixWorld();
      const u = (this.ring.material as ShaderMaterial).uniforms;
      this.group.getWorldPosition(u.uCenter.value as Vector3);
      const s = new Vector3();
      this.group.getWorldScale(s);
      u.uRadius.value = s.x;
      this.ringNormal.set(0, 1, 0).applyQuaternion(this.group.getWorldQuaternion(this.group.quaternion.clone()));
    }
  }

  dispose(): void {
    this.body.geometry.dispose();
    for (const m of [this.body, this.clouds, this.atmosphere, this.ring]) {
      if (!m) continue;
      (m.material as ShaderMaterial).dispose();
    }
    this.ring?.geometry.dispose();
  }
}
