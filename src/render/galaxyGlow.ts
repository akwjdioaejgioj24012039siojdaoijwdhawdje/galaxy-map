import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CustomBlending,
  Group,
  HalfFloatType,
  Matrix3,
  Matrix4,
  Mesh,
  NoBlending,
  OneMinusSrcAlphaFactor,
  PlaneGeometry,
  Points,
  Scene,
  ShaderMaterial,
  Sprite,
  SpriteMaterial,
  Vector3,
  WebGLRenderTarget,
  ZeroFactor,
  type PerspectiveCamera,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { outside } from './galaxyLayer';
import { GALACTIC_CENTER_SCENE } from '../core/coords';
import { noiseVolume } from './noiseTexture';
import { ARM_PITCH_DEG, armInfo, BAR_ANGLE_DEG, galactocentricToScene } from '../gen/galaxyModel';
import { gaussian, hash3, mulberry32 } from '../gen/rng';

/** Far view of the whole Milky Way: ~280k static glow points sampled from the galaxyModel density
 *  (bulge/bar, old disc, young arm stars, HII knots) plus darkening dust points and an additive bulge sprite.
 *  Points within ~1.5 kpc of the camera fade out, and the real-data bubble around the Sun is suppressed while
 *  the camera is near it, so the glow never drowns real stars.
 *
 *  The glow is rendered linearly into a half-resolution HalfFloat target (cheap fill rate) and composited
 *  with a luminance tone map (1 - exp(-k L)) so the bright bulge stays warm yellow instead of clipping to
 *  white. Call render() before the main scene render; add `group` (the composite quad) to the main scene. */

interface Population {
  n: number;
  /** world-space sprite diameter, pc */
  size: number;
  /** returns [R, phi, z] or null (rejected) */
  propose: (rand: () => number) => [number, number, number] | null;
  color: (rand: () => number) => [number, number, number];
  intensity: number;
  /** points per accepted proposal (clusters) */
  cluster?: { k: number; jitter: number };
}

const laplace = (rand: () => number, s: number): number => (rand() < 0.5 ? -1 : 1) * -s * Math.log(1 - rand());
/** Radius with surface density ~ exp(-R/h) (Gamma(2, h)), truncated. */
const discR = (rand: () => number, h: number, max = 18000): number => {
  for (;;) {
    const R = -h * Math.log((1 - rand()) * (1 - rand()));
    if (R < max) return R;
  }
};
const jitterColor = (c: [number, number, number], rand: () => number, v: number): [number, number, number] => {
  const k = 1 + (rand() - 0.5) * v;
  return [c[0] * k, c[1] * k, c[2] * k];
};

const BAR = (BAR_ANGLE_DEG * Math.PI) / 180;

/** Smooth 2D value noise in [0,1] over the galactic plane (cell size in pc), for patchy arms and dust. */
function valueNoise(x: number, y: number, cell: number, salt: number): number {
  const fx = x / cell;
  const fy = y / cell;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const tx = fx - ix;
  const ty = fy - iy;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const h = (a: number, b: number): number => hash3(a, b, salt) / 4294967296;
  const top = h(ix, iy) + (h(ix + 1, iy) - h(ix, iy)) * sx;
  const bot = h(ix, iy + 1) + (h(ix + 1, iy + 1) - h(ix, iy + 1)) * sx;
  return top + (bot - top) * sy;
}
/** Two-octave clumpiness at galactocentric (R, phi), roughly in [0, 1]. */
function clumps(R: number, phi: number, salt: number): number {
  const x = R * Math.cos(phi);
  const y = R * Math.sin(phi);
  return 0.65 * valueNoise(x, y, 1400, salt) + 0.35 * valueNoise(x, y, 500, salt + 7);
}

const POPULATIONS: Record<string, Population> = {
  bar: {
    // the long bar (half-length ~4 kpc) as seen in external barred spirals; a visual extension of the
    // model's compact bulge/bar, oriented with the same 27 deg angle
    n: 26_000,
    size: 260,
    intensity: 0.13,
    propose: (rand) => {
      const a = laplace(rand, 1300);
      if (Math.abs(a) > 4500) return null;
      const b = gaussian(rand) * 320;
      const z = gaussian(rand) * 180;
      const ux = -Math.cos(BAR);
      const uy = Math.sin(BAR);
      const gx = a * ux - b * uy;
      const gy = a * uy + b * ux;
      return [Math.hypot(gx, gy), Math.atan2(gy, gx), z];
    },
    color: (rand) => jitterColor([1.0, 0.7, 0.42], rand, 0.4),
  },
  bulge: {
    n: 34_000,
    size: 320,
    intensity: 0.06,
    propose: (rand) => {
      // ellipsoidal exponential (Gamma(3) in r), stretched into the bar frame
      const r = -700 * Math.log((1 - rand()) * (1 - rand()) * (1 - rand()));
      const u = 2 * rand() - 1;
      const t = 2 * Math.PI * rand();
      const s = Math.sqrt(1 - u * u);
      const a = r * s * Math.cos(t);
      const b = 0.5 * r * s * Math.sin(t);
      const z = 0.4 * r * u;
      // bar frame -> galactocentric (bar axis = (-cos 27, sin 27))
      const ux = -Math.cos(BAR);
      const uy = Math.sin(BAR);
      const gx = a * ux - b * uy;
      const gy = a * uy + b * ux;
      return [Math.hypot(gx, gy), Math.atan2(gy, gx), z];
    },
    color: (rand) => jitterColor(rand() < 0.8 ? [1.0, 0.72, 0.4] : [1.0, 0.55, 0.28], rand, 0.4),
  },
  oldDisc: {
    n: 110_000,
    size: 420,
    intensity: 0.09,
    propose: (rand) => {
      const R = discR(rand, 2600);
      const phi = 2 * Math.PI * rand();
      const { arm, dust } = armInfo(R, phi);
      if (rand() * 1.6 > (1 + 0.6 * arm) * (1 - 0.35 * dust)) return null;
      return [R, phi, rand() < 0.85 ? laplace(rand, 300) : laplace(rand, 900)];
    },
    color: (rand) => jitterColor([1.0, 0.9, 0.74], rand, 0.4),
  },
  youngArms: {
    n: 100_000,
    size: 240,
    intensity: 0.22,
    cluster: { k: 4, jitter: 90 },
    propose: (rand) => {
      const R = discR(rand, 3600, 19000);
      if (R < 2500) return null;
      const phi = 2 * Math.PI * rand();
      const { arm, dust } = armInfo(R, phi);
      const c = clumps(R, phi, 1);
      if (rand() > arm * arm * (1 - 0.7 * dust) * Math.min(1, 0.05 + 2.2 * c * c * c)) return null;
      return [R, phi, laplace(rand, 90)];
    },
    color: (rand) => jitterColor(rand() < 0.75 ? [0.55, 0.7, 1.0] : [0.8, 0.86, 1.0], rand, 0.5),
  },
  hii: {
    n: 12_000,
    size: 150,
    intensity: 1.1,
    cluster: { k: 6, jitter: 45 },
    propose: (rand) => {
      const R = discR(rand, 3600, 17000);
      if (R < 3000) return null;
      const phi = 2 * Math.PI * rand();
      const { arm } = armInfo(R, phi);
      if (rand() > arm ** 4 * clumps(R, phi, 1) ** 2) return null;
      return [R, phi, laplace(rand, 50)];
    },
    color: (rand) => jitterColor([1.0, 0.42, 0.62], rand, 0.4),
  },
};

/** Number of glow (non-dust) points. */
export const GLOW_POINT_COUNT = Object.values(POPULATIONS).reduce((t, p) => t + p.n, 0);

const DUST: Population = {
  n: 18_000,
  size: 380,
  intensity: 0.22,
  cluster: { k: 3, jitter: 120 },
  propose: (rand) => {
    const R = discR(rand, 3600, 16000);
    if (R < 2200) return null;
    const phi = 2 * Math.PI * rand();
    const { dust } = armInfo(R, phi);
    if (rand() > dust ** 1.5 * clumps(R, phi, 2) ** 1.5) return null;
    return [R, phi, laplace(rand, 70)];
  },
  // dust stores its opacity in the colour channels
  color: (rand) => {
    const k = 0.6 + 0.8 * rand();
    return [k, k, k];
  },
};

interface Sampled {
  pos: Float32Array;
  color: Float32Array;
  size: Float32Array;
}

/** Fills a Sampled from `pops`, yielding every ~4k points so the work can be spread over several tasks. */
function* sampleSteps(pops: Population[], seed: number): Generator<void, Sampled> {
  const n = pops.reduce((t, p) => t + p.n, 0);
  const pos = new Float32Array(n * 3);
  const color = new Float32Array(n * 3);
  const size = new Float32Array(n);
  const rand = mulberry32(seed);
  let i = 0;
  let nextYield = 4096;
  for (const p of pops) {
    const end = i + p.n;
    while (i < end) {
      if (i >= nextYield) {
        nextYield += 4096;
        yield;
      }
      const s = p.propose(rand);
      if (!s) continue;
      const [cx, cy, cz] = galactocentricToScene(s[0], s[1], s[2]);
      const k = Math.min(p.cluster?.k ?? 1, end - i);
      for (let j = 0; j < k; j++, i++) {
        const jit = p.cluster?.jitter ?? 0;
        pos[i * 3] = cx + gaussian(rand) * jit;
        pos[i * 3 + 1] = cy + gaussian(rand) * jit * 0.5;
        pos[i * 3 + 2] = cz + gaussian(rand) * jit;
        const c = p.color(rand);
        color[i * 3] = c[0] * p.intensity;
        color[i * 3 + 1] = c[1] * p.intensity;
        color[i * 3 + 2] = c[2] * p.intensity;
        size[i] = p.size * (0.7 + 0.6 * rand());
      }
    }
  }
  return { pos, color, size };
}

export interface GlowSamples {
  glow: Sampled;
  dust: Sampled;
}

function* glowSteps(seed: number): Generator<void, GlowSamples> {
  const glow = yield* sampleSteps(Object.values(POPULATIONS), seed);
  const dust = yield* sampleSteps([DUST], seed + 1);
  return { glow, dust };
}

/** All glow and dust points, synchronously (~300 ms). */
export function sampleGlow(seed: number): GlowSamples {
  const it = glowSteps(seed);
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
  }
}

export interface ChunkOptions {
  /** Work per task, ms. */
  sliceMs?: number;
  /** Schedules the next slice (default: a macrotask, so frames render between slices). */
  yieldTask?: (fn: () => void) => void;
}

/** Same result as sampleGlow, computed in short slices across tasks so it never blocks a frame for long. */
export function sampleGlowChunked(seed: number, opts: ChunkOptions = {}): Promise<GlowSamples> {
  const sliceMs = opts.sliceMs ?? 8;
  const yieldTask = opts.yieldTask ?? ((fn: () => void) => setTimeout(fn, 0));
  const it = glowSteps(seed);
  return new Promise((resolve, reject) => {
    const step = (): void => {
      try {
        const t0 = performance.now();
        for (;;) {
          const r = it.next();
          if (r.done) return resolve(r.value);
          if (performance.now() - t0 >= sliceMs) break;
        }
        yieldTask(step);
      } catch (err) {
        reject(err);
      }
    };
    yieldTask(step);
  });
}

/** Whether the glow pass is worth drawing at this composite exposure. */
export function glowDrawn(exposure: number): boolean {
  return exposure > 1e-3;
}

const vertexShader = /* glsl */ `
#include <common>
attribute vec3 color;
attribute float size;
uniform float uScale;
uniform float uPixelRatio;
uniform float uNear;
uniform float uLocal;
uniform float uGain;
uniform float uMaxSize;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float dist = length(mv.xyz);
  float a = uGain;
  // fade points within ~uNear of the camera (they would occlude local detail and become huge sprites)
  a *= smoothstep(uNear * 0.5, uNear * 1.6, dist);
  // suppress the real-data bubble (Gaia/HYG) around the Sun while the camera is near it
  a *= mix(1.0, smoothstep(1500.0, 4000.0, length(position)), uLocal);
  // size in render-target pixels
  float px = size * uScale * uPixelRatio / max(-mv.z, 1e-3);
  // keep the total flux when a point shrinks below 2.5 px so the far view stays smooth
  if (px < 2.5) { a *= (px / 2.5) * (px / 2.5); px = 2.5; }
  px = min(px, uMaxSize);
  vColor = color;
  vAlpha = a;
  if (a < 0.0005 || mv.z > 0.0) {
    gl_PointSize = 0.0;
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  gl_PointSize = px;
  gl_Position = projectionMatrix * mv;
}
`;

const glowFragment = /* glsl */ `
#include <common>
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(p, p);
  if (r2 > 1.0) discard;
  float g = exp(-r2 * 4.0) * (1.0 - r2);
  gl_FragColor = vec4(vColor * vAlpha * g, 1.0);
}
`;

const dustFragment = /* glsl */ `
#include <common>
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(p, p);
  if (r2 > 1.0) discard;
  gl_FragColor = vec4(0.0, 0.0, 0.0, clamp(vColor.r * vAlpha * exp(-r2 * 3.0) * (1.0 - r2), 0.0, 0.5));
}
`;

function makePoints(s: Sampled, fragmentShader: string, dust: boolean): Points {
  const geom = new BufferGeometry();
  geom.setAttribute('position', new BufferAttribute(s.pos, 3));
  geom.setAttribute('color', new BufferAttribute(s.color, 3));
  geom.setAttribute('size', new BufferAttribute(s.size, 1));
  geom.computeBoundingSphere();
  const material = new ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      uScale: { value: 600 },
      uPixelRatio: { value: 1 },
      uNear: { value: dust ? NEAR_FADE_DUST : NEAR_FADE },
      uLocal: { value: 0 },
      uGain: { value: 1 },
      uMaxSize: { value: 32 },
    },
    transparent: true,
    depthWrite: false,
    depthTest: false,
    // dust multiplies what is already drawn by (1 - alpha): dark lanes over the glow
    ...(dust
      ? { blending: CustomBlending, blendSrc: ZeroFactor, blendDst: OneMinusSrcAlphaFactor }
      : { blending: AdditiveBlending }),
  });
  const points = new Points(geom, material);
  points.frustumCulled = false;
  return points;
}

function bulgeTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,236,200,1)');
  grad.addColorStop(0.15, 'rgba(255,205,140,0.6)');
  grad.addColorStop(0.45, 'rgba(255,170,90,0.16)');
  grad.addColorStop(1, 'rgba(255,150,80,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return new CanvasTexture(c);
}

const compositeVertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const compositeFragment = /* glsl */ `
uniform sampler2D tGlow;
uniform sampler2D tThrough;
uniform float uExposure;
uniform float uCeiling;
varying vec2 vUv;
void main() {
  vec3 c = max(texture2D(tGlow, vUv).rgb, 0.0) * texture2D(tThrough, vUv).rgb * 1.25 * uExposure / uCeiling;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  // luminance tone map keeps hue; a little per-channel mapping lets the very core whiten
  vec3 byLum = c * ((1.0 - exp(-l)) / max(l, 1e-6));
  vec3 byChan = 1.0 - exp(-c);
  gl_FragColor = vec4(mix(byLum, byChan, 0.25) * uCeiling, 1.0);
}
`;

/** Turns round the centre for each factor e in radius, as the arms do. */
const WIND = (1 / Math.tan((ARM_PITCH_DEG * Math.PI) / 180)).toFixed(4);
/** Clouds of dust in front of the glow, and brighter and darker patches in it, laid over the soft points. Each pixel
 *  looks along its own line through the disc, so the dark lanes are in place and shift as you fly past them. */
const lanesVertex = /* glsl */ `
uniform mat4 uUnproject;
uniform mat3 uTurn;
varying vec3 vDir;
void main() {
  // worked out by hand: with a far plane this far away the last row of the matrix is all rounding
  vDir = uTurn * vec3(position.x * uUnproject[0][0] + uUnproject[3][0], position.y * uUnproject[1][1] + uUnproject[3][1], -1.0);
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;
const lanesFragment = /* glsl */ `
precision highp sampler3D;
uniform sampler3D uNoise;
uniform vec3 uCam;    // camera from the galactic centre, pc
uniform float uFar;   // 1 from well outside the disc
varying vec3 vDir;
const float HALF = 420.0; // of the slab the dust is in, pc
void main() {
  vec3 d = normalize(vDir);
  float dy = abs(d.y) < 1e-5 ? 1e-5 : d.y;
  float a = (-HALF - uCam.y) / dy, b = (HALF - uCam.y) / dy;
  float from = max(min(a, b), 120.0), to = min(max(a, b), from + 6500.0);
  if (to <= from) { gl_FragColor = vec4(0.8); return; }
  const int N = 13;
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float tau = 0.0, patchy = 0.0, seen = 0.0;
  for (int i = 0; i < N; i++) {
    // closer together near you
    float u0 = float(i) / float(N), u = (float(i) + 0.44 + 0.12 * jitter) / float(N), u1 = float(i + 1) / float(N);
    vec3 p = uCam + d * (from + (to - from) * u * u);
    float R = length(p.xz);
    float disc = smoothstep(1200.0, 3600.0, R) * (1.0 - smoothstep(11000.0, 15500.0, R));
    // wound up like the arms, so that clouds are drawn out along them
    float wind = log(max(R, 300.0) / 8178.0) * ${WIND};
    float c = cos(wind), s = sin(wind);
    vec3 r = vec3(c * p.x - s * p.z, p.y, s * p.x + c * p.z);
    vec4 w = texture(uNoise, r / vec3(17000.0, 5200.0, 17000.0) + 0.31);
    vec4 n = texture(uNoise, r / vec3(7300.0, 1500.0, 7300.0) + (w.rba - 0.5) * 0.16);
    vec4 f = texture(uNoise, p / vec3(1250.0, 520.0, 1250.0) + w.bra * 0.4);
    float fine = f.g;
    float layer = (p.y + (w.a - 0.5) * 190.0 + (n.b - 0.5) * 120.0 + (f.b - 0.5) * 230.0) / (40.0 + 130.0 * f.r);
    float cloud = smoothstep(0.56, 0.84, 0.5 * n.g + 0.2 * w.g + 0.4 * fine) * exp(-layer * layer);
    tau += cloud * disc * (to - from) * (u1 * u1 - u0 * u0);
    patchy += (0.75 * n.b + 0.45 * fine) * disc;
    seen += disc;
  }
  float t = 1.0 - exp(-tau * mix(0.0017, 0.0062, uFar));
  float glow = seen > 0.01 ? mix(1.0, 0.62 + 0.72 * patchy / seen, min(1.0, seen)) : 1.0;
  // dust takes more blue than red
  gl_FragColor = vec4(0.8 * glow * (1.0 - t * mix(vec3(0.74, 0.84, 0.9), vec3(0.5, 0.6, 0.68), uFar)), 1.0);
}
`;

/** Glow render target size relative to the drawing buffer. */
const GLOW_RES = 0.5;
/** and never more rows than this: it is only a soft haze, and the pixels of a sharp screen would all have to be filled */
const GLOW_MAX_H = 640;
/** Glow points closer than ~this to the camera fade out (pc). */
const NEAR_FADE = 1500;
const NEAR_FADE_DUST = 3500;
/** Tone-map exposure seen from outside the galaxy, and the factor applied when the camera is inside the disc
 *  (looking through the disc integrates far more light; the band should stay a backdrop to the stars). */
const EXPOSURE = 0.42;
const INSIDE_EXPOSURE = 0.124;
const INSIDE_DUST = 0.12;
/** Brightest the glow gets inside the disc, where an arm seen end-on would otherwise be a white blob. Faint parts
 *  are hardly changed. */
const INSIDE_CEILING = 0.42;
/** The same from outside: the centre stays a warm yellow and the bar shows. */
const CEILING = 0.85;

const GC = new Vector3(...GALACTIC_CENTER_SCENE);
const BULGE_SPRITE_SIZE = 6000; // pc
const BULGE_SPRITE_OPACITY = 0.55;

export class GalaxyGlow {
  /** Composite quad; add to the main scene. Hidden until the points are sampled. */
  readonly group = new Group();
  /** Resolves once the glow points exist (sampled in slices off the critical path). */
  readonly ready: Promise<void>;
  private readonly glowScene = new Scene();
  private readonly lanesScene = new Scene();
  /** how much of the light from far away gets through the dust, for each part of the view */
  private readonly through = new WebGLRenderTarget(1, 1, { depthBuffer: false });
  private readonly target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
  private readonly composite: Mesh<PlaneGeometry, ShaderMaterial>;
  private glow: Points | null = null;
  private dust: Points | null = null;
  private readonly bulge: Sprite;
  private readonly lanes: Mesh<PlaneGeometry, ShaderMaterial>;
  private pixelRatio = 1;
  /** false while the composite exposure is ~0: the glow pass is skipped entirely */
  private drawn = true;
  /** the view that is in the target */
  private seen = '';

  constructor(seed = 20261213) {
    this.bulge = new Sprite(
      new SpriteMaterial({ map: bulgeTexture(), blending: AdditiveBlending, depthWrite: false, depthTest: false, transparent: true }),
    );
    this.bulge.position.copy(GC);
    this.bulge.scale.setScalar(BULGE_SPRITE_SIZE);
    // draw order: glow, bulge sprite, then dust darkens both; real/generated stars draw after
    this.bulge.renderOrder = -2;
    this.lanes = new Mesh(
      new PlaneGeometry(2, 2),
      new ShaderMaterial({
        vertexShader: lanesVertex,
        fragmentShader: lanesFragment,
        uniforms: { uNoise: { value: noiseVolume() }, uCam: { value: new Vector3() }, uFar: { value: 0 }, uUnproject: { value: new Matrix4() }, uTurn: { value: new Matrix3() } },
        blending: NoBlending,
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.lanes.frustumCulled = false;
    this.lanesScene.add(this.lanes);
    this.composite = new Mesh(
      new PlaneGeometry(2, 2),
      new ShaderMaterial({
        vertexShader: compositeVertex,
        fragmentShader: compositeFragment,
        uniforms: { tGlow: { value: this.target.texture }, tThrough: { value: this.through.texture }, uExposure: { value: EXPOSURE }, uCeiling: { value: CEILING } },
        blending: AdditiveBlending,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.composite.frustumCulled = false;
    this.composite.renderOrder = -10;
    this.group.add(this.composite);
    this.group.visible = false;
    this.ready = sampleGlowChunked(seed).then(({ glow, dust }) => {
      this.glow = makePoints(glow, glowFragment, false);
      this.dust = makePoints(dust, dustFragment, true);
      this.glow.renderOrder = -3;
      this.dust.renderOrder = -1;
      this.glowScene.add(this.glow, this.bulge, this.dust);
      this.group.visible = true;
    });
  }

  /** Share of the light from far away that gets through the dust, over the screen. */
  get lightThrough(): Texture {
    return this.through.texture;
  }

  get pointCount(): number {
    return (this.glow?.geometry.getAttribute('position').count ?? 0) + (this.dust?.geometry.getAttribute('position').count ?? 0);
  }

  /** CSS size and device pixel ratio of the main canvas. */
  setSize(width: number, height: number, pixelRatio: number): void {
    this.pixelRatio = Math.min(pixelRatio * GLOW_RES, GLOW_MAX_H / Math.max(1, height));
    this.seen = '';
    for (const t of [this.target, this.through]) t.setSize(Math.max(1, Math.round(width * this.pixelRatio)), Math.max(1, Math.round(height * this.pixelRatio)));
  }

  /** Render the glow into its target; call before rendering the main scene. */
  render(renderer: WebGLRenderer, camera: PerspectiveCamera): void {
    if (!this.drawn) return;
    // the same view again: the picture of last time still holds
    const view = `${camera.position.toArray()} ${camera.quaternion.toArray()} ${camera.fov} ${camera.aspect} ${this.group.visible}`;
    if (view === this.seen) return;
    this.seen = view;
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    renderer.clear(true, false, false);
    renderer.render(this.glowScene, camera);
    renderer.setRenderTarget(this.through);
    renderer.render(this.lanesScene, camera);
    renderer.setRenderTarget(prev);
  }

  update(camera: PerspectiveCamera, screenH: number): void {
    const cam = camera.position;
    const local = 1 - smooth(6000, 15000, cam.length());
    const dGC = cam.distanceTo(GC);
    const inside = 1 - smooth(14000, 30000, dGC);
    const exposure = EXPOSURE * (1 - (1 - INSIDE_EXPOSURE) * inside) * (1 - outside(dGC));
    this.composite.material.uniforms.uExposure.value = exposure;
    this.composite.material.uniforms.uCeiling.value = CEILING - (CEILING - INSIDE_CEILING) * inside;
    this.drawn = glowDrawn(exposure);
    this.composite.visible = this.drawn;
    if (this.dust) (this.dust.material as ShaderMaterial).uniforms.uGain.value = 1 - (1 - INSIDE_DUST) * inside;
    const lanes = this.lanes.material.uniforms;
    (lanes.uCam.value as Vector3).subVectors(cam, GC);
    lanes.uFar.value = smooth(500, 5000, Math.abs(cam.y - GC.y));
    (lanes.uUnproject.value as Matrix4).copy(camera.projectionMatrixInverse);
    (lanes.uTurn.value as Matrix3).setFromMatrix4(new Matrix4().makeRotationFromQuaternion(camera.quaternion));
    const scale = screenH / (2 * Math.tan((camera.fov * Math.PI) / 360));
    for (const p of [this.glow, this.dust]) {
      if (!p) continue;
      const u = (p.material as ShaderMaterial).uniforms;
      u.uScale.value = scale;
      u.uPixelRatio.value = this.pixelRatio;
      u.uLocal.value = local;
    }
    (this.bulge.material as SpriteMaterial).opacity =
      BULGE_SPRITE_OPACITY * smooth(2500, 7000, dGC) * (1 - 0.6 * local);
  }
}

function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

