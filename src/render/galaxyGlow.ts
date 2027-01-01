import {
  AdditiveBlending,
  Group,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix3,
  Matrix4,
  Mesh,
  NoBlending,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  WebGLRenderTarget,
  type PerspectiveCamera,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { outside } from './galaxyLayer';
import { GALACTIC_CENTER_SCENE } from '../core/coords';
import { noiseVolume } from './noiseTexture';
import { ARM_PITCH_DEG, ARM_REF_R, BAR_ANGLE_DEG } from '../gen/galaxyModel';

/** The light of all the stars too faint and too many to draw one by one, and the dust in front of it.
 *
 *  A map of the disc from above is drawn once: young blue stars along the arms, pink clouds where stars form, dust along
 *  the arms' inner edges, and the old, warm disc. Each picture then looks through the disc along a line for every pixel,
 *  adding up the light and taking away what the dust swallows. So the galaxy looks right from above, from the side and
 *  from within, and it is as bright per pixel from far away as from near: the centre never piles up into a white blob.
 *
 *  It is drawn at half size at most and laid over the main picture with a tone map. Call render() before the main scene;
 *  add `group` to the main scene. */

/** Half the width of the map, pc. */
const MAP_HALF = 19_000;
const MAP_SIZE = 2048;

export const glsl = (v: number): string => (Number.isInteger(v) ? `${v}.0` : String(v));
const TAN = Math.tan((ARM_PITCH_DEG * Math.PI) / 180);
const SIN = Math.sin((ARM_PITCH_DEG * Math.PI) / 180);
const BAR = (BAR_ANGLE_DEG * Math.PI) / 180;

/** Whether the glow is worth drawing at this exposure. */
export function glowDrawn(exposure: number): boolean {
  return exposure > 1e-3;
}

const FULL = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const MAP = /* glsl */ `
precision highp sampler3D;
uniform sampler3D uNoise;
varying vec2 vUv;
const float PI2 = 6.2831853;
float n3(vec2 p, float cell, float layer) { return texture(uNoise, vec3(p / cell / 6.0, layer)).r; }
float ridge(vec2 p, float cell, float layer) { return texture(uNoise, vec3(p / cell / 6.0, layer)).g; }
void main() {
  // seen from the galactic north: x away from the Sun, y as in galaxyModel.ts
  vec2 g = (vUv * 2.0 - 1.0) * ${glsl(MAP_HALF)};
  // arms are never drawn with a compass
  vec2 bend = vec2(n3(g, 1500.0, 0.13), n3(g, 1500.0, 0.57)) - 0.5;
  vec2 q = g + bend * 1150.0 * smoothstep(1500.0, 6000.0, length(g));
  float R = max(length(q), 1.0), phi = atan(q.y, q.x);
  float quarter = PI2 / 4.0;
  float along = phi - 0.5 * PI2 - log(R / ${glsl(ARM_REF_R)}) / ${glsl(TAN)};
  float k = floor(along / quarter + 0.5);
  float s = R * (along - k * quarter) * ${glsl(SIN)}; // distance to the nearest arm, inner side positive
  // two of the four are strong
  float strong = mix(0.62, 1.0, mod(k, 2.0));
  float env = smoothstep(2700.0, 4300.0, R) * (1.0 - smoothstep(13000.0, 17500.0, R));
  float sigma = 400.0 + 0.032 * R;
  // turned along with the arms, so that clouds and feathers are drawn out along them
  float w = log(R / 8178.0) / ${glsl(TAN)};
  vec2 u = vec2(cos(w) * g.x + sin(w) * g.y, -sin(w) * g.x + cos(w) * g.y);
  float big = n3(u, 1300.0, 0.31), mid = n3(u, 520.0, 0.72), small = n3(g, 150.0, 0.05), web = ridge(u, 900.0, 0.44), fine = ridge(g, 330.0, 0.86);
  float arm = env * strong * exp(-s * s / (2.0 * sigma * sigma));
  // the bridge of stars that the Sun is in
  float spurD = R - 8350.0, spurP = mod(phi, PI2) - 0.5 * PI2;
  arm = max(arm, 0.55 * exp(-spurD * spurD / 90000.0 - spurP * spurP / 0.245));
  float clump = smoothstep(0.3, 0.75, 0.55 * big + 0.3 * mid + 0.25 * small);
  float fall = exp(-R / 5200.0) * 2.2;
  float young = (0.95 * arm * (0.12 + 1.75 * clump * clump) + 0.22 * env * smoothstep(0.55, 0.85, mid * 0.6 + web * 0.5)) * fall;
  // knots of new stars
  float knots = smoothstep(0.62, 0.84, 0.55 * small + 0.5 * n3(g + 700.0, 90.0, 0.63)) * arm * smoothstep(0.35, 0.7, big);
  young += knots * 1.8 * fall;
  float pink = 2.2 * smoothstep(0.62, 0.82, 0.5 * n3(g, 110.0, 0.21) + 0.55 * mid) * arm * arm * fall;
  float inner = s - 0.72 * sigma, dw = 0.42 * sigma;
  float lane = env * strong * exp(-inner * inner / (2.0 * dw * dw));
  float feather = env * smoothstep(0.62, 0.95, 0.65 * web + 0.45 * fine) * (0.35 + 0.65 * arm);
  float dust = lane * (0.35 + 1.0 * fine * web) + 0.75 * feather;
  // along the leading edges of the bar
  vec2 b = vec2(${glsl(-Math.cos(BAR))} * g.x + ${glsl(Math.sin(BAR))} * g.y, ${glsl(Math.sin(BAR))} * g.x + ${glsl(Math.cos(BAR))} * g.y);
  float side = b.y * sign(b.x) + 260.0;
  dust += 0.55 * exp(-side * side / 36000.0) * smoothstep(500.0, 1200.0, abs(b.x)) * (1.0 - smoothstep(3000.0, 4200.0, abs(b.x)));
  dust *= exp(-max(R - 4500.0, 0.0) / 6500.0);
  float old = 0.62 + 0.5 * big + 0.25 * mid + 0.35 * arm;
  // no hard edge
  float rim = 1.0 - smoothstep(13500.0, 18200.0, length(g));
  young *= rim;
  old *= rim;
  dust *= rim;
  gl_FragColor = vec4(young * 0.55, pink * 0.8, dust * 0.6, old * 0.5);
}
`;

const LOOK_V = /* glsl */ `
uniform mat4 uUnproject;
uniform mat3 uTurn;
varying vec3 vDir;
void main() {
  // worked out by hand: with a far plane this far away the last row of the matrix is all rounding
  vDir = uTurn * vec3(position.x * uUnproject[0][0] + uUnproject[3][0], position.y * uUnproject[1][1] + uUnproject[3][1], -1.0);
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;
/** What is different from one galaxy to the next. */
export interface GlowKind {
  /** draws the map: young stars, pink clouds, dust, old stars */
  map: string;
  /** a picture the map is made from (tPic) */
  picture?: Texture;
  /** half the width of the map, and where the disc ends, pc */
  half: number;
  edge: number;
  /** how far above and below the plane there is light to add up, pc */
  deep: number;
  /** the old disc is this much fainter each so many pc */
  fall: number;
  /** light of the bar and the bulge at p (pc from the middle), h above the plane: `vec3 middle(vec3 p, float h)` */
  middle: string;
  /** how much of it is drawn from a distance to the middle, 0..1 */
  share: (d: number) => number;
}
const MILKY: GlowKind = {
  map: MAP, half: MAP_HALF, edge: 18500, deep: 1500, fall: 4400, share: (d) => 1 - outside(d),
  middle: /* glsl */ `
vec3 middle(vec3 p, float h) {
  vec2 q = vec2(${glsl(-Math.cos(BAR))} * p.x - ${glsl(Math.sin(BAR))} * p.z, ${glsl(Math.sin(BAR))} * p.x - ${glsl(Math.cos(BAR))} * p.z);
  float bar = 0.8 * exp(-pow(pow(abs(q.x) / 2500.0, 3.0) + pow(abs(q.y) / 620.0, 3.0) + pow(h / 420.0, 3.0), 0.5));
  float ball = 2.6 * exp(-length(vec3(q.x / 760.0, p.y / 480.0, q.y / 560.0)));
  return vec3(1.0, 0.8, 0.58) * bar + vec3(1.0, 0.79, 0.55) * ball;
}
`,
};
const lookF = (k: GlowKind): string => /* glsl */ `
precision highp sampler3D;
uniform sampler3D uNoise;
uniform sampler2D uMap;
uniform vec3 uCam;    // camera from the galactic centre, pc
uniform float uFar;   // 1 from well outside the disc
varying vec3 vDir;
const float HALF = ${glsl(k.deep)}; // of the slab that is looked through, pc
const int N = 28;
float smoother(float x) { return x * x * (3.0 - 2.0 * x); }
${k.middle}
void main() {
  vec3 d = normalize(vDir);
  float dy = abs(d.y) < 1e-5 ? 1e-5 : d.y;
  float a = (-HALF - uCam.y) / dy, b = (HALF - uCam.y) / dy;
  // and never beyond the edge of the disc
  float mid = -dot(uCam.xz, d.xz) / max(dot(d.xz, d.xz), 1e-6);
  float off = length(uCam.xz + d.xz * mid);
  float reach = sqrt(max(${glsl(k.edge ** 2)} - off * off, 0.0) / max(dot(d.xz, d.xz), 1e-6));
  float from = max(max(min(a, b), mid - reach), 60.0), to = min(max(a, b), mid + reach);
  gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
  if (to <= from) return;
  // steps lie close together near the plane or the centre, whichever is passed, and near the eye
  float centre = clamp(mix(-uCam.y / dy, -dot(uCam, d), step(abs(d.y), 0.35)), from, to);
  float share = clamp((centre - from) / (to - from), 0.15, 0.85);
  if (centre <= from + 1.0) share = 0.0;
  if (centre >= to - 1.0) share = 1.0;
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  vec3 light = vec3(0.0), through = vec3(1.0);
  float before = from;
  for (int i = 0; i < N; i++) {
    float u = (float(i) + 1.0) / float(N);
    float t = u <= share ? mix(from, centre, smoother(u / max(share, 1e-3)))
                         : mix(centre, to, pow((u - share) / max(1.0 - share, 1e-3), 1.7));
    float len = t - before;
    vec3 p = uCam + d * (before + len * (0.25 + 0.5 * jitter));
    before = t;
    float R = length(p.xz);
    float h = abs(p.y);
    vec4 m = textureLod(uMap, vec2(p.x, -p.z) / ${glsl(2 * k.half)} + 0.5, clamp(log2(len / 90.0) - 1.0, 0.0, 4.0));
    vec4 n = texture(uNoise, p / vec3(1700.0, 620.0, 1700.0));
    // the old disc, the bar and the bulge
    float disc = m.a * 4.0 * exp(-R / ${glsl(k.fall)}) * (0.85 * exp(-h / 260.0) + 0.1 * exp(-h / 800.0));
    float thin = exp(-h * h / 26000.0);
    vec3 glow = vec3(1.0, 0.86, 0.7) * disc + middle(p, h)
      + (vec3(0.6, 0.74, 1.0) * m.r * 4.2 + vec3(1.0, 0.36, 0.46) * m.g * 3.2) * thin;
    // clouds of dust hang above and below the plane
    float layer = (p.y + (n.a - 0.5) * 190.0 + (n.b - 0.5) * 120.0) / (55.0 + 90.0 * n.r);
    float cloud = mix(0.35 + 1.3 * smoothstep(0.42, 0.8, 0.6 * n.g + 0.4 * n.r), 1.0, uFar * 0.55);
    float dust = m.b * 1.67 * cloud * exp(-layer * layer);
    // seen from within, the nearest stretch is left to the stars that are drawn one by one
    float part = len * mix(smoothstep(250.0, 1700.0, t), 1.0, uFar);
    // dust takes more blue than red
    vec3 tau = dust * part * mix(0.002, 0.0062, uFar) * vec3(0.62, 0.82, 1.0);
    vec3 pass = exp(-tau);
    light += through * glow * part * (0.5 + 0.5 * pass);
    through *= pass;
  }
  gl_FragColor = vec4(light * 0.001, dot(through, vec3(0.3, 0.55, 0.15)));
}
`;

const COMPOSITE = /* glsl */ `
uniform sampler2D tGlow;
uniform vec2 uTexel;
uniform float uExposure;
uniform float uCeiling;
varying vec2 vUv;
void main() {
  // four neighbours together, which hides the pattern the uneven steps leave
  vec3 near = texture2D(tGlow, vUv + uTexel).rgb + texture2D(tGlow, vUv - uTexel).rgb + texture2D(tGlow, vUv + uTexel * vec2(1.0, -1.0)).rgb + texture2D(tGlow, vUv + uTexel * vec2(-1.0, 1.0)).rgb;
  vec3 c = max(near * 0.25, 0.0) * uExposure / uCeiling;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  // bright parts level off and keep their colour, so that the centre stays a warm yellow in which the bar shows
  gl_FragColor = vec4(c * ((1.0 - exp(-l)) / max(l, 1e-6)) * uCeiling, 1.0);
}
`;

/** Size of the glow's picture relative to the drawing buffer, and its most rows: it is only a soft haze. */
const GLOW_RES = 0.5;
const GLOW_MAX_H = 640;
/** Exposure from outside the galaxy, and the part of it that is left within the disc, where a line of sight passes far
 *  more stars and the band should stay a backdrop to those that are drawn. */
const EXPOSURE = 0.78;
const INSIDE_EXPOSURE = 0.15;
/** Brightest the glow gets, outside and inside. */
const CEILING = 0.72;
const INSIDE_CEILING = 0.4;

const GC = new Vector3(...GALACTIC_CENTER_SCENE);

const pass = (vertexShader: string, fragmentShader: string, uniforms: Record<string, { value: unknown }>, add = false): Mesh<PlaneGeometry, ShaderMaterial> => {
  const m = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({ vertexShader, fragmentShader, uniforms, blending: add ? AdditiveBlending : NoBlending, transparent: add, depthTest: false, depthWrite: false }));
  m.frustumCulled = false;
  return m;
};

export class GalaxyGlow {
  /** Laid over the main scene; add it there. */
  readonly group = new Group();
  private readonly lookScene = new Scene();
  private readonly target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter });
  private readonly map = new WebGLRenderTarget(MAP_SIZE, MAP_SIZE, { depthBuffer: false, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter });
  private mapped = false;
  private readonly look: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly composite = pass(FULL, COMPOSITE, { tGlow: { value: this.target.texture }, uTexel: { value: new Vector2() }, uExposure: { value: EXPOSURE }, uCeiling: { value: CEILING } }, true);
  /** false while it is too faint to see: nothing is drawn */
  private drawn = true;
  /** the view that is in the target */
  private seen = '';

  constructor(private readonly kind: GlowKind = MILKY) {
    this.look = pass(LOOK_V, lookF(this.kind), { uNoise: { value: noiseVolume() }, uMap: { value: this.map.texture }, uCam: { value: new Vector3() }, uFar: { value: 0 }, uUnproject: { value: new Matrix4() }, uTurn: { value: new Matrix3() } });
    this.lookScene.add(this.look);
    this.composite.renderOrder = -10;
    this.group.add(this.composite);
  }

  /** Over the screen, in alpha: the share of the light from far away that gets through the dust. */
  get lightThrough(): Texture {
    return this.target.texture;
  }

  /** The map from above (see MAP), once it has been drawn. */
  get above(): Texture {
    return this.map.texture;
  }

  /** CSS size and device pixel ratio of the main canvas. */
  setSize(width: number, height: number, pixelRatio: number): void {
    const k = Math.min(pixelRatio * GLOW_RES, GLOW_MAX_H / Math.max(1, height));
    this.seen = '';
    (this.composite.material.uniforms.uTexel.value as Vector2).set(0.8 / Math.max(1, width * k), 0.8 / Math.max(1, height * k));
    this.target.setSize(Math.max(1, Math.round(width * k)), Math.max(1, Math.round(height * k)));
  }

  /** Render the glow into its target; call before rendering the main scene. */
  render(renderer: WebGLRenderer, camera: PerspectiveCamera): void {
    if (!this.drawn) return;
    const prev = renderer.getRenderTarget();
    if (!this.mapped) {
      this.mapped = true;
      const scene = new Scene();
      const draw = pass(FULL, this.kind.map, { uNoise: { value: noiseVolume() }, tPic: { value: this.kind.picture ?? null } });
      scene.add(draw);
      renderer.setRenderTarget(this.map);
      renderer.render(scene, camera);
      renderer.setRenderTarget(prev);
      draw.geometry.dispose();
      draw.material.dispose();
    }
    // the same view again: the picture of last time still holds
    const view = `${camera.position.toArray()} ${camera.quaternion.toArray()} ${camera.projectionMatrix.elements}`;
    if (view === this.seen) return;
    this.seen = view;
    renderer.setRenderTarget(this.target);
    renderer.render(this.lookScene, camera);
    renderer.setRenderTarget(prev);
  }

  /** `haze`: brightness, 0..1 */
  update(camera: PerspectiveCamera, haze = 1): void {
    const cam = camera.position;
    const dGC = cam.distanceTo(GC);
    const above = Math.abs(cam.y - GC.y);
    // high above the disc is as good as outside it
    const inside = (1 - smooth(14000, 30000, dGC)) * (1 - smooth(1500, 9000, above));
    const exposure = EXPOSURE * (1 - (1 - INSIDE_EXPOSURE) * inside) * this.kind.share(dGC) * haze;
    this.composite.material.uniforms.uExposure.value = exposure;
    this.composite.material.uniforms.uCeiling.value = CEILING - (CEILING - INSIDE_CEILING) * inside;
    this.drawn = glowDrawn(exposure);
    this.composite.visible = this.drawn;
    const u = this.look.material.uniforms;
    (u.uCam.value as Vector3).subVectors(cam, GC);
    u.uFar.value = Math.max(smooth(500, 5000, above), smooth(16000, 26000, dGC));
    (u.uUnproject.value as Matrix4).copy(camera.projectionMatrixInverse);
    (u.uTurn.value as Matrix3).setFromMatrix4(new Matrix4().makeRotationFromQuaternion(camera.quaternion));
  }
}

function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
