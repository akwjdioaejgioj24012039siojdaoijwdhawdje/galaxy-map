import { AdditiveBlending, BufferAttribute, BufferGeometry, Group, Matrix3, Points, ShaderMaterial, Vector2, Vector3, type PerspectiveCamera, type Texture } from 'three';
import { GALACTIC_CENTER_SCENE } from '../core/coords';
import { outside } from './galaxyLayer';
import { armInfo, ARM_PITCH_DEG, ARM_REF_R } from '../gen/galaxyModel';
import { mulberry32 } from '../gen/rng';

/** Invented background stars for the whole galaxy, so that every region looks as full of stars as the Sun's.
 *  The real catalogues thin out within a few kiloparsecs of the Sun, and generated stars that can be visited
 *  only exist near the camera. These are only specks of light and can't be selected.
 *
 *  Each level is one fixed cloud of points that repeats across the galactic plane every `period` parsecs. The
 *  vertex shader takes the copy of each point nearest the camera and keeps it with a chance that follows the
 *  galaxy model (disc, bulge, spiral arms), so stars stay where they are while the camera moves. Three levels,
 *  each four times wider, keep the number of stars on screen similar at any zoom. They only work from within the
 *  disc: from above, a level would show as a dense round patch under the camera. So each fades as the camera
 *  climbs, and a last one, which covers the whole galaxy and stays put, takes over. Seen from further and further
 *  away its stars would pile up into a white blob, so it thins out with distance (farThinning) and leaves the arms
 *  and the centre to the glow. */

const LEVELS: { period: number; n: number; whole?: boolean }[] = [
  { period: 1600, n: 7_000 },
  { period: 6400, n: 8_000 },
  { period: 25600, n: 9_000 },
  { period: 44000, n: 10_000, whole: true },
];

/** Around the Sun (pc), where the real stars are shown instead: none inside the first radius, all beyond the second. */
const REAL_INNER = 700;
const REAL_OUTER = 2600;

/** How much of a level is drawn with the camera `height` above or below the galactic plane. */
export const levelFade = (period: number, height: number): number => {
  const t = Math.min(1, Math.max(0, (Math.abs(height) / period - 0.05) / 0.17));
  return 1 - t * t * (3 - 2 * t);
};
/** Distance from the galactic centre (pc) beyond which the whole-galaxy level thins out. */
const THIN_FROM = 13000;
/** Share of the whole-galaxy level that is kept with the camera `dist` from the galactic centre. It falls with the
 *  area the galaxy covers on screen, and a little faster so that the glow shows better the further out you go. */
export const farThinning = (dist: number): number => Math.min(1, (THIN_FROM / Math.max(dist, 1)) ** 2.4);
/** Where the disc is thin most candidates would be left out: this many times more are kept there. */
export const fill = (R: number): number => Math.min(9, Math.max(1, (0.95 / (0.3 * Math.exp((8178 - R) / 2600))) ** 0.8));
/** Remainder that is never negative. Worked out in doubles, so the shader only sees small numbers. */
export const wrapped = (v: number, period: number): number => v - period * Math.floor(v / period);

const glsl = (v: number): string => (Number.isInteger(v) ? `${v}.0` : String(v));

const VERT = /* glsl */ `
#include <common>
attribute vec3 rnd; // chance, colour, brightness
uniform vec3 uCam;     // camera, scene pc
uniform vec2 uCamWrap; // camera x, z within one period
uniform float uPeriod;
uniform float uFade;
uniform float uWhole; // 1: covers the galaxy and does not move with the camera
uniform float uThin;   // share of the stars kept, for the level that covers the galaxy
uniform float uFill;   // makes up for how thinly stars are spread where the camera is
uniform float uReal;   // opacity of the real-star layers
uniform sampler2D uThrough; // dust in front of what is far away
uniform float uPixelRatio;
uniform mat3 uFrame;  // turns this galaxy's own directions into the scene's
uniform float uShow;
#ifdef ARMS
uniform sampler2D uArms; // the galaxy from above: where the young stars are
#endif
varying vec3 vColor;
varying float vAlpha;
const float TAU = 6.2831853;
void main() {
  vec2 rel = uWhole > 0.5
    ? position.xz - 0.5 * uPeriod + vec2(${glsl(GALACTIC_CENTER_SCENE[0])}, 0.0) - uCam.xz
    : mod(position.xz - uCamWrap + 0.5 * uPeriod, uPeriod) - 0.5 * uPeriod;
  vec2 g = vec2(rel.x + uCam.x - ${glsl(GALACTIC_CENTER_SCENE[0])}, -(rel.y + uCam.z));
  float R = max(length(g), 1.0);
  float phi = atan(g.y, g.x);
  // spiral arms, as armInfo() in galaxyModel.ts
  float quarter = TAU / 4.0;
  float dphi = phi - PI - log(R / ${glsl(ARM_REF_R)}) / ${glsl(Math.tan((ARM_PITCH_DEG * Math.PI) / 180))};
  dphi = mod(dphi + 0.5 * quarter, quarter) - 0.5 * quarter;
  float sigma = 300.0 + 0.015 * R;
  float s = R * dphi * ${glsl(Math.sin((ARM_PITCH_DEG * Math.PI) / 180))};
  float env = smoothstep(2800.0, 4500.0, R);
  float arm = env * exp(-s * s / (2.0 * sigma * sigma));
#ifdef ARMS
  arm = min(1.0, 1.6 * texture2D(uArms, g / ARMS + 0.5).r);
#endif
  float blue = step(0.8, rnd.y);
  // chance to exist: 0.3 at the Sun's distance from the centre, 1 in the inner galaxy
  float p = 0.3 * exp((8178.0 - R) / 2600.0) * mix(0.75 + 0.7 * arm, 2.2 * arm, blue);
  float bulge = exp(-R / 900.0);
  float y = position.y * (1.0 + 1.6 * bulge) + ${glsl(GALACTIC_CENTER_SCENE[1])};
  vec3 r3 = vec3(rel.x, y - uCam.y, rel.y);
  float d = length(r3);
  // the real stars around the Sun are not topped up while they are shown
  float sun = length(vec3(r3 + uCam));
  p *= 1.0 - uReal * (1.0 - smoothstep(${glsl(REAL_INNER)}, ${glsl(REAL_OUTER)}, sun));
  // each level covers a shell around the camera
  float shell = smoothstep(0.02, 0.09, d / uPeriod) * mix((1.0 - smoothstep(0.36, 0.5, length(rel) / uPeriod)) * uFade, 1.0, uWhole);
  // in the disc none are wasted: as many as fit, spread as the galaxy is. Those of the whole galaxy were placed so
  p = uWhole > 0.5 ? uThin * (1.0 - uReal * (1.0 - smoothstep(${glsl(REAL_INNER)}, ${glsl(REAL_OUTER)}, sun))) : p * uFill;
  // they fade rather than blink out
  float keep = 1.0 - smoothstep(0.8 * p, p, rnd.x);
  float big = rnd.z * rnd.z * rnd.z * rnd.z;
  vAlpha = uShow * keep * shell * (0.24 + 0.7 * big);
  vColor = blue > 0.5 ? vec3(0.72, 0.82, 1.0) : mix(vec3(1.0, 0.76, 0.54), vec3(1.0, 0.95, 0.87), rnd.y / 0.8);
  gl_PointSize = (1.35 + 1.6 * big) * uPixelRatio;
  vec4 mv = vec4(mat3(viewMatrix) * uFrame * r3, 1.0);
  gl_Position = projectionMatrix * mv;
  if (mv.z < 0.0 && vAlpha > 0.004) {
    float dust = texture2D(uThrough, gl_Position.xy / gl_Position.w * 0.5 + 0.5).a;
    vAlpha *= mix(1.0, min(1.0, dust), smoothstep(900.0, 3500.0, d));
  }
  if (vAlpha <= 0.004) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
}
`;

const FRAG = /* glsl */ `
#include <common>
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(p, p);
  if (r2 > 1.0) discard;
  gl_FragColor = vec4(vColor, vAlpha * (1.0 - 0.6 * r2));
}
`;

export class StarField {
  readonly group = new Group();
  private readonly levels: { period: number; material: ShaderMaterial; points: Points }[] = [];

  /** `other`: for a galaxy that isn't ours: its map from above, and that map's width in pc */
  constructor(pixelRatio = 1, through: Texture | null = null, private readonly other: { map: Texture; width: number } | null = null) {
    LEVELS.slice(0, other ? 3 : 4).forEach(({ period, n, whole }, k) => {
      const rand = mulberry32(0x57a2 + k);
      const pos = new Float32Array(n * 3);
      const rnd = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        pos[i * 3] = rand() * period;
        const z = rand() * period;
        if (whole) {
          // no more than one try in a few would survive the shader, so sort them out here
          const [x, y] = [pos[i * 3] - period / 2, -(z - period / 2)];
          const R = Math.hypot(x, y);
          const p = 0.3 * Math.exp((8178 - R) / 2600) * (0.55 + 1.3 * armInfo(R, Math.atan2(y, x)).arm);
          if (rand() > (p / (1 + 2 * p)) * 2) {
            i--;
            continue;
          }
        }
        // height above the plane: thin disc, and one star in eight from the thick disc
        const h = -Math.log(1 - rand()) * (rand() < 0.875 ? 300 : 900);
        pos[i * 3 + 1] = rand() < 0.5 ? h : -h;
        pos[i * 3 + 2] = z;
        for (let c = 0; c < 3; c++) rnd[i * 3 + c] = rand();
      }
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(pos, 3));
      geometry.setAttribute('rnd', new BufferAttribute(rnd, 3));
      const material = new ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        uniforms: {
          uCam: { value: new Vector3() },
          uCamWrap: { value: new Vector2() },
          uPeriod: { value: period },
          uFade: { value: 1 },
          uWhole: { value: whole ? 1 : 0 },
          uThin: { value: 1 },
          uFill: { value: 1 },
          uReal: { value: 1 },
          uThrough: { value: through },
          uPixelRatio: { value: pixelRatio },
          uFrame: { value: new Matrix3() },
          uShow: { value: 1 },
          uArms: { value: other?.map ?? null },
        },
        defines: other ? { ARMS: other.width.toFixed(1) } : {},
        blending: AdditiveBlending,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      });
      const points = new Points(geometry, material);
      points.frustumCulled = false; // the shader moves the points
      this.group.add(points);
      this.levels.push({ period, material, points });
    });
  }

  setPixelRatio(pr: number): void {
    for (const { material } of this.levels) material.uniforms.uPixelRatio.value = pr;
  }

  /** Share of the stars to draw, for slower machines. */
  setDensity(k: number): void {
    this.levels.forEach(({ points }, i) => points.geometry.setDrawRange(0, Math.round(LEVELS[i].n * k)));
  }

  /** In another galaxy: how it is turned (place), and how much of this is drawn (show). */
  place(frame: Matrix3): void {
    for (const { material } of this.levels) (material.uniforms.uFrame.value as Matrix3).copy(frame);
  }
  show(k: number): void {
    for (const { material } of this.levels) material.uniforms.uShow.value = k;
  }

  /** `realFade`: current opacity of the real-star layers. */
  update(camera: PerspectiveCamera, realFade: number): void {
    const p = camera.position;
    const [gx, gy, gz] = GALACTIC_CENTER_SCENE;
    const dGC = Math.hypot(p.x - gx, p.y - gy, p.z - gz);
    this.group.visible = this.other ? this.levels[0].material.uniforms.uShow.value > 0.01 : outside(dGC) < 1;
    const thin = farThinning(dGC);
    for (const { period, material, points } of this.levels) {
      const u = material.uniforms;
      u.uFade.value = levelFade(period, p.y - GALACTIC_CENTER_SCENE[1]);
      // near the Sun the closest level would only hold stars where the real ones are
      const hidden = realFade === 1 && !u.uWhole.value && p.length() + period / 2 < REAL_INNER * 1.2;
      points.visible = !hidden && (u.uFade.value > 0 || u.uWhole.value > 0);
      (u.uCam.value as Vector3).copy(p);
      (u.uCamWrap.value as Vector2).set(wrapped(p.x, period), wrapped(p.z, period));
      u.uThin.value = thin;
      u.uFill.value = fill(Math.hypot(p.x - gx, p.z - gz));
      u.uReal.value = realFade;
    }
  }
}
