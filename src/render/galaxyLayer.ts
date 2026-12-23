import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, NormalBlending, Points, ShaderMaterial, Vector2, Vector3, type PerspectiveCamera, type Ray,
} from 'three';
import { GALACTIC_CENTER_SCENE } from '../core/coords';
import type { DecodedStars } from '../data/decode';
import { KINDS, type Galaxy } from '../data/galaxies';
import { hashString, mulberry32 } from '../gen/rng';

/** Other galaxies. Their place, size, tilt, kind and brightness are real; their arms, clouds and stars are invented. */

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** 0 inside the Milky Way .. 1 so far out that it is one galaxy among many. `d`: distance from its centre, pc. */
export const outside = (d: number): number => smooth(130_000, 420_000, d);
/** Distance (pc) from which the other galaxies are the thing to look at. */
export const OUTSIDE_PC = 130_000;

const DISC = /* glsl */ `
float hash21(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
}
float cloudy(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int k = 0; k < 5; k++) {
    v += a * noise(p);
    p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3;
    a *= 0.5;
  }
  return v;
}
/* phase of the spiral at a place in the disc (radius 1): 0 on the ridge of an arm */
float windings(float r, float phi, float seed, float bar, float late) {
  float pitch = mix(0.16, 0.3, late) + 0.07 * fract(seed * 7.13);
  return 2.0 * phi - 2.0 * log(max(r, 0.02) / 0.22) / tan(pitch) * mix(1.0, smoothstep(0.16, 0.3, r), bar) + seed * 40.0;
}
`;

const VERT = /* glsl */ `
#include <common>
attribute vec3 iPos;
attribute vec3 iPole;
attribute vec4 iShape; // radius (pc), thickness, kind, a number of its own
attribute float iLight;
uniform vec2 uTan;     // half the view, as tangents
uniform float uRows;
uniform float uDim;
uniform float uFloor; // light of the very smallest
uniform float uHome;   // how much of our own galaxy is drawn here
varying vec3 vRay;
flat varying vec3 vMid;
flat varying vec3 vPole;
flat varying vec4 vShape;
flat varying float vGain;
flat varying float vPx;
void main() {
  vec3 mid = (modelViewMatrix * vec4(iPos, 1.0)).xyz;
  float R = iShape.x;
  float d = length(mid);
  float px = R / d * uRows / (2.0 * uTan.y);
  vMid = mid / R;
  vPole = normalize(mat3(viewMatrix) * iPole);
  vShape = iShape;
  vPx = px;
  float least = 1.7;
  // far away a galaxy is a point with the light of its whole disc
  vGain = uDim * iLight * min(1.0, uFloor + px / least);
  if (iShape.w < 0.0) vGain = uHome;
  if (d < 1.6 * R) {
    // inside, or nearly: all of the view
    vRay = vec3(position.xy * uTan, -1.0);
    gl_Position = vec4(position.xy, 0.0, 1.0);
  } else {
    float w = 1.25 * R * max(1.0, least / px);
    vec3 to = mid / d;
    vec3 side = normalize(cross(to, vec3(0.0, 1.0, 0.0)) + vec3(1e-6, 0.0, 0.0));
    vec3 up = cross(side, to);
    vec3 p = mid + (side * position.x + up * position.y) * w * d / sqrt(max(d * d - w * w, 0.2 * d * d));
    vRay = p / d;
    gl_Position = projectionMatrix * vec4(p, 1.0);
  }
  if (vGain < 0.004) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
}
`;

const FRAG = /* glsl */ `
#include <common>
varying vec3 vRay;
flat varying vec3 vMid;
flat varying vec3 vPole;
flat varying vec4 vShape;
flat varying float vGain;
flat varying float vPx;
${DISC}
void main() {
  float kind = vShape.z;
  float late = fract(kind) / 0.39;
  float seed = abs(vShape.w);
  vec3 dir = normalize(vRay);
  vec3 from = -vMid;
  if (vPx < 1.7) {
    // too small to have a shape
    vec3 off = from + dir * dot(vMid, dir);
    float b = length(off) * vPx / 1.7;
    gl_FragColor = vec4(kind > 3.5 ? vec3(0.5, 0.9, 1.0) : kind > 2.5 ? vec3(1.0, 0.62, 0.36) : kind > 1.5 ? vec3(1.0, 0.8, 0.46) : mix(vec3(1.0, 0.9, 0.74), vec3(0.5, 0.7, 1.0), late), vGain * exp(-b * b * 5.0));
    return;
  }
  // a flat disc is a ball in a space that is stretched along its axis
  float q = vShape.y;
  float stretch = 1.0 / q - 1.0;
  float fromUp = dot(from, vPole);
  float dirUp = dot(dir, vPole);
  vec3 f = from + vPole * fromUp * stretch;
  vec3 g = dir + vPole * dirUp * stretch;
  float at = max(0.0, -dot(f, g) / dot(g, g));
  vec3 p = f + g * at;
  float b = length(p);
  float edge = 1.0 - smoothstep(0.62, 1.12, b);
  if (edge <= 0.0) discard;
  // the view turns, the galaxy doesn't
  vec3 e1 = mat3(viewMatrix) * vec3(1.0, 0.0, 0.0);
  e1 -= vPole * dot(e1, vPole);
  if (dot(e1, e1) < 0.05) { e1 = mat3(viewMatrix) * vec3(0.0, 0.0, 1.0); e1 -= vPole * dot(e1, vPole); }
  e1 = normalize(e1);
  vec3 e2 = cross(vPole, e1);
  vec2 uv = vec2(dot(p, e1), dot(p, e2));
  float r = length(uv);
  float phi = atan(uv.y, uv.x);
  float side = 1.0 - smoothstep(0.08, 0.34, abs(dirUp)); // 1: seen from the side
  float path = pow(1.0 / (length(g) * q), 0.45);
  vec3 near = from + dir * max(0.0, dot(vMid, dir));
  near += vPole * dot(near, vPole) * 0.35;
  float mid = dot(near, near);
  vec3 old = vec3(1.0, 0.8, 0.56);
  vec3 young = vec3(0.6, 0.76, 1.0);
  vec3 c = vec3(0.0);
  if (kind > 2.5 && kind < 3.5) {
    // elliptical
    c = old * (0.95 * exp(-3.4 * (pow(b / 0.12, 0.42) - 1.0) - 1.2) + 0.12 * exp(-b * 4.0));
  } else if (kind > 3.5) {
    // no clear shape: patches
    vec2 s = uv * 3.4 + seed * 60.0;
    float n = cloudy(s);
    float n2 = cloudy(s * 2.3 + 11.0);
    float body = exp(-b * 3.2) * path;
    c = mix(old, young, 0.55) * body * (0.35 + 1.1 * smoothstep(0.3, 0.75, n));
    c += young * body * 1.4 * smoothstep(0.56, 0.8, n2);
    c += vec3(1.0, 0.3, 0.42) * body * 1.8 * smoothstep(0.66, 0.84, cloudy(s * 3.1 + 31.0));
  } else {
    float bar = kind > 0.5 && kind < 1.5 ? 1.0 : 0.0;
    float smoothDisc = kind > 1.5 ? 1.0 : 0.0;
    float disc = exp(-b * 4.2) * path;
    c = old * 0.62 * disc;
    float height = dot(p, vPole);
    if (smoothDisc < 0.5) {
      vec2 s = uv * 7.0 + seed * 60.0;
      float n = cloudy(s);
      float n2 = cloudy(s * 2.6 + 19.0);
      float a = windings(r, phi, seed, bar, late) + (n - 0.5) * 2.4;
      float arm = pow(0.5 + 0.5 * cos(a), 2.6);
      float spur = pow(0.5 + 0.5 * cos(a * 2.0 + 1.7 + n2 * 2.0), 5.0);
      float grown = smoothstep(0.06, 0.24, r);
      c *= 0.62 + 0.5 * n;
      c += young * mix(0.45, 1.0, late) * grown * disc * (1.75 * arm + 0.35 * spur) * (0.35 + 1.3 * smoothstep(0.32, 0.7, n2));
      // gas clouds that new stars light up
      c += vec3(1.0, 0.26, 0.4) * grown * disc * 2.6 * late * arm * smoothstep(0.62, 0.8, cloudy(s * 4.0 + 5.0));
      // dust on the inner edge of the arms
      float lane = pow(0.5 + 0.5 * cos(a + 1.15), 5.0) * smoothstep(0.25, 0.6, n2) * grown;
      c *= 1.0 - 0.62 * lane * (1.0 - side);
      // from the side, the dust is a dark line in front of the stars
      c *= 1.0 - side * 0.86 * exp(-height * height * 90.0) * (0.55 + 0.7 * n2) * (1.0 - smoothstep(0.6, 0.9, r));
      if (bar > 0.5) {
        float turn = seed * 20.0 + 0.4;
        vec2 l = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * uv;
        c += old * 0.75 * exp(-l.x * l.x * 26.0 - l.y * l.y * 420.0) * path * 0.7;
      }
    }
    float ball = mix(mix(0.016, 0.0032, late), 0.011, smoothDisc);
    float bulge = 0.95 * exp(-sqrt(mid / ball) * 1.35);
    c += vec3(1.0, 0.86, 0.66) * bulge * (1.0 - side * 0.7 * exp(-height * height * 90.0) * (1.0 - smoothDisc));
  }
  c *= edge * vGain;
  // the middle keeps its colour instead of going white
  float most = max(max(c.r, c.g), max(c.b, 1e-4));
  c = mix(1.0 - exp(-c * 1.25), c * (1.0 - exp(-most * 1.25)) / most, 0.6);
  gl_FragColor = vec4(c, 1.0);
}
`;

/** Stars of the galaxy you are close to. */
const CLOUD_STARS = 110_000;
const CLOUD_V = /* glsl */ `
#include <common>
attribute vec4 rnd;
attribute vec2 more;
uniform vec4 uShape; // radius, thickness, kind, a number of its own
uniform vec3 uE1;
uniform vec3 uE2;
uniform vec3 uPole;
uniform float uShow;
uniform float uPixelRatio;
varying vec4 vColor;
${DISC}
void main() {
  float kind = uShape.z;
  float late = fract(kind) / 0.39;
  float seed = uShape.w;
  float bright = more.x * more.x * more.x * more.x;
  float hot = step(0.62, more.y);
  vec3 p;
  float phi = rnd.y * 6.2831853;
  if (kind > 2.5 && kind < 3.5) {
    float r = min(1.1, 0.055 / sqrt(max(1e-4, pow(max(rnd.x, 1e-4), -0.6667) - 1.0)));
    float z = rnd.z * 2.0 - 1.0;
    p = r * vec3(sqrt(1.0 - z * z) * cos(phi), z * uShape.y, sqrt(1.0 - z * z) * sin(phi));
    hot *= 0.0;
  } else {
    float r = -log(1.0 - 0.985 * rnd.x) * 0.22;
    if (kind < 1.5) {
      // toward the nearest arm, the blue ones most
      for (int k = 0; k < 2; k++) {
        float a = windings(r, phi, seed, kind > 0.5 ? 1.0 : 0.0, late);
        phi -= mix(0.28, 0.42, hot) * smoothstep(0.08, 0.26, r) * sin(a);
      }
      phi += (rnd.w - 0.5) * 0.3;
    }
    vec2 uv = r * vec2(cos(phi), sin(phi));
    if (kind > 3.5) {
      uv += (vec2(noise(uv * 3.0 + seed * 60.0), noise(uv * 3.0 + seed * 60.0 + 40.0)) - 0.5) * 0.3;
      bright *= 0.3 + smoothstep(0.35, 0.7, noise(uv * 6.0 + seed * 30.0));
    }
    float h = sign(rnd.z - 0.5) * -log(1.0 - abs(rnd.z * 2.0 - 1.0) * 0.99) * 0.012 * mix(1.0, 0.5, hot);
    h += (1.0 - smoothstep(0.0, 0.16, r)) * (rnd.w - 0.5) * min(0.12, 1.5 * r);
    p = vec3(uv.x, h, uv.y);
  }
  vec3 world = (uE1 * p.x + uPole * p.y + uE2 * p.z) * uShape.x;
  vec4 mv = modelViewMatrix * vec4(world, 1.0);
  vec3 tint = hot > 0.5 ? mix(vec3(0.36, 0.58, 1.0), vec3(0.66, 0.84, 1.0), fract(more.y * 31.0)) : mix(vec3(1.0, 0.56, 0.28), vec3(1.0, 0.9, 0.68), more.y / 0.62);
  // clouds of gas that new stars light up
  if (hot > 0.5 && more.y > 0.95) tint = vec3(1.0, 0.34, 0.5);
  float d = length(mv.xyz) / uShape.x;
  float near = 1.0 / (1.0 + d * d);
  vColor = vec4(tint, uShow * mix(0.3, 1.0, smoothstep(0.02, 0.3, length(p))) * (0.028 + 0.5 * bright * bright + 0.3 * near * near));
  if (kind < 1.9) {
    // from the side, the dust hides the stars in the middle of the disc
    float side = 1.0 - smoothstep(0.08, 0.34, abs(dot(normalize(mv.xyz), normalize(mat3(viewMatrix) * uPole))));
    vColor.a *= 1.0 - side * (0.45 + 0.5 * exp(-p.y * p.y * 7000.0) * (1.0 - smoothstep(0.75, 0.95, length(p))));
  }
  gl_PointSize = (1.0 + 1.3 * bright + 0.8 * near) * uPixelRatio;
  gl_Position = projectionMatrix * mv;
}
`;
const POINT_F = /* glsl */ `
#include <common>
varying vec4 vColor;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(p, p);
  if (r2 > 1.0) discard;
  gl_FragColor = vec4(vColor.rgb, vColor.a * (1.0 - 0.6 * r2));
}
`;

const COSMOS_V = /* glsl */ `
#include <common>
attribute vec2 look; // colour (0 blue .. 1 red; 1 exactly: quasar), brightness
uniform float uShow;
uniform float uPixelRatio;
varying vec4 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float quasar = step(0.998, look.x);
  float d = length(mv.xyz) * 1e-6;
  float lum = 1.0 - look.y;
  // near ones stand out, and the crowd behind them stays a haze
  float near = 100.0 / (100.0 + d);
  float a = mix(0.24 + 0.5 * near, 0.4, quasar) * (0.55 + 0.9 * lum);
  // our own neighbourhood has real galaxies to look at instead
  a *= smoothstep(4.0, 14.0, d);
  // seen from very far, the well-mapped middle would be one white spot
  float back = length(cameraPosition) * 1e-6;
  a *= mix(1.0, 2.0 * clamp(length(position) * 1e-6 * 1.5 / (back + 1.0), 0.05, 1.0), smoothstep(300.0, 2500.0, back));
  // from the measured colour: blue where many young stars shine, red where only old ones are left. Spread out so that
  // each part of the range holds about as many galaxies
  float x = look.x;
  vec3 tint = mix(vec3(0.24, 0.42, 1.0), vec3(0.2, 0.78, 1.0), smoothstep(0.1, 0.46, x));
  tint = mix(tint, vec3(0.42, 1.0, 0.8), smoothstep(0.46, 0.66, x));
  tint = mix(tint, vec3(1.0, 0.86, 0.4), smoothstep(0.66, 0.82, x));
  tint = mix(tint, vec3(1.0, 0.52, 0.2), smoothstep(0.82, 0.94, x));
  tint = mix(tint, mix(vec3(1.0, 0.26, 0.34), vec3(1.0, 0.4, 0.2), lum), smoothstep(0.94, 0.99, x));
  vColor = vec4(mix(tint, vec3(0.74, 0.36, 1.0), quasar), min(1.0, a * 1.15) * uShow);
  gl_PointSize = (1.25 + 1.4 * near * near + 0.5 * lum) * uPixelRatio;
  gl_Position = projectionMatrix * mv;
}
`;

const points = (geometry: BufferGeometry, material: ShaderMaterial): Points => {
  const p = new Points(geometry, material);
  p.frustumCulled = false;
  return p;
};
const additive = { blending: AdditiveBlending, transparent: true, depthTest: false, depthWrite: false } as const;

export class GalaxyLayer {
  readonly group = new Group();
  private readonly discs: ShaderMaterial;
  private readonly cloud: Points;
  private readonly cloudLook: ShaderMaterial;
  private cosmos: Points | null = null;
  private readonly cosmosLook = new ShaderMaterial({ vertexShader: COSMOS_V, fragmentShader: POINT_F, uniforms: { uShow: { value: 0 }, uPixelRatio: { value: 1 } }, ...additive,
    // laid over each other instead of added up: where they crowd, their colours mix and don't burn out to white
    blending: NormalBlending });
  private density = 1;
  /** the galaxy nearest the camera, counted in its own radii */
  nearest: Galaxy;
  /** distance to its centre, pc */
  nearestPc = 0;
  private readonly at: Float64Array;

  constructor(readonly all: readonly Galaxy[], pixelRatio = 1) {
    this.nearest = all[0];
    this.at = Float64Array.from(all.flatMap((g) => g.pos));
    const n = all.length;
    const pos = new Float32Array(this.at);
    const pole = Float32Array.from(all.flatMap((g) => g.pole));
    const shape = new Float32Array(n * 4);
    const light = new Float32Array(n);
    all.forEach((g, i) => {
      const seed = seedOf(g);
      shape.set([g.radiusPc, thickness(g), look(g), i === 0 ? -seed : seed], i * 4);
      // light for its size, gently
      const usual = -20.2 - 5 * Math.log10(g.radiusPc / 15000);
      light[i] = Math.min(1.35, Math.max(0.45, 0.85 - 0.16 * (g.absMag - usual)));
    });
    const quad = new InstancedBufferGeometry();
    quad.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    quad.setAttribute('iPos', new InstancedBufferAttribute(pos, 3));
    quad.setAttribute('iPole', new InstancedBufferAttribute(pole, 3));
    quad.setAttribute('iShape', new InstancedBufferAttribute(shape, 4));
    quad.setAttribute('iLight', new InstancedBufferAttribute(light, 1));
    quad.instanceCount = n;
    this.discs = new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { uTan: { value: new Vector2(1, 1) }, uRows: { value: 720 }, uDim: { value: 1 }, uFloor: { value: 0 }, uHome: { value: 0 } }, ...additive });
    const discs = new Mesh(quad, this.discs);
    discs.frustumCulled = false;

    const rand = mulberry32(0x9a1a);
    const rnd = Float32Array.from({ length: CLOUD_STARS * 4 }, rand);
    const more = Float32Array.from({ length: CLOUD_STARS * 2 }, rand);
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(CLOUD_STARS * 3), 3));
    geometry.setAttribute('rnd', new BufferAttribute(rnd, 4));
    geometry.setAttribute('more', new BufferAttribute(more, 2));
    this.cloudLook = new ShaderMaterial({
      vertexShader: CLOUD_V, fragmentShader: POINT_F,
      uniforms: { uShape: { value: [1, 1, 0, 0] }, uE1: { value: new Vector3() }, uE2: { value: new Vector3() }, uPole: { value: new Vector3() }, uShow: { value: 0 }, uPixelRatio: { value: pixelRatio } },
      ...additive,
      blending: NormalBlending,
    });
    this.cloud = points(geometry, this.cloudLook);
    this.cloud.visible = false;
    this.group.add(discs, this.cloud);
    this.setPixelRatio(pixelRatio);
  }

  /** The map of far galaxies. */
  addCosmos(c: DecodedStars): void {
    const g = new BufferGeometry();
    const look = new Uint8Array(c.bpRpQ.length * 2);
    for (let i = 0; i < c.bpRpQ.length; i++) {
      look[i * 2] = c.bpRpQ[i];
      look[i * 2 + 1] = c.absMagQ[i];
    }
    g.setAttribute('position', new BufferAttribute(c.pos, 3));
    g.setAttribute('look', new BufferAttribute(look, 2, true));
    this.cosmos = points(g, this.cosmosLook);
    this.group.add(this.cosmos);
    this.setDensity(this.density);
  }

  setPixelRatio(pr: number): void {
    this.cloudLook.uniforms.uPixelRatio.value = pr;
    this.cosmosLook.uniforms.uPixelRatio.value = pr;
  }

  /** Share of the points to draw, for slower machines. */
  setDensity(k: number): void {
    this.density = k;
    this.cloud.geometry.setDrawRange(0, Math.round(CLOUD_STARS * k));
    this.cosmos?.geometry.setDrawRange(0, Math.round(this.cosmos.geometry.attributes.position.count * k));
  }

  /** Galaxies drawn as such or as points. */
  get shownCount(): number {
    return this.all.length + (this.cosmos ? Math.round(this.cosmos.geometry.attributes.position.count * this.density) : 0);
  }

  /** `rows`: height of the picture in pixels of the page. */
  update(camera: PerspectiveCamera, rows: number): void {
    const { x, y, z } = camera.position;
    const [gx, gy, gz] = GALACTIC_CENTER_SCENE;
    const home = Math.hypot(x - gx, y - gy, z - gz);
    const out = outside(home);
    const tan = Math.tan((camera.fov * Math.PI) / 360);
    const u = this.discs.uniforms;
    (u.uTan.value as Vector2).set(tan * camera.aspect, tan);
    u.uRows.value = rows;
    // it is there before the stars are gone
    u.uHome.value = smooth(90_000, 200_000, home);
    u.uFloor.value = 0.03 + 0.4 * out * (1 - 0.93 * smooth(2e8, 2.5e9, home));
    this.cosmosLook.uniforms.uShow.value = out;
    if (this.cosmos) this.cosmos.visible = out > 0;

    let best = 0;
    let least = Infinity;
    for (let i = 0; i < this.all.length; i++) {
      const d = Math.hypot(this.at[i * 3] - x, this.at[i * 3 + 1] - y, this.at[i * 3 + 2] - z) / this.all[i].radiusPc;
      if (d < least) [best, least] = [i, d];
    }
    const g = (this.nearest = this.all[best]);
    this.nearestPc = least * g.radiusPc;
    const px = rows / (2 * tan * least);
    const show = best === 0 ? 0 : smooth(60, 380, px);
    // the crowd steps back behind a galaxy you are visiting
    this.cosmosLook.uniforms.uShow.value = out * (1 - 0.6 * show);
    u.uDim.value = 0.34 + 0.66 * Math.max(out, show);
    this.cloud.visible = show > 0;
    if (!show) return;
    const c = this.cloudLook.uniforms;
    this.cloud.position.set(...g.pos);
    c.uShow.value = show * u.uDim.value;
    c.uShape.value = [g.radiusPc, thickness(g), look(g), seedOf(g)];
    const p = (c.uPole.value as Vector3).set(...g.pole).normalize();
    // as in the disc's shader
    const e1 = (c.uE1.value as Vector3).set(1, 0, 0).addScaledVector(p, -p.x);
    if (e1.lengthSq() < 0.05) e1.set(0, 0, 1).addScaledVector(p, -p.z);
    e1.normalize();
    (c.uE2.value as Vector3).crossVectors(p, e1);
  }

  /** The galaxy under the ray: the one whose disc is hit nearest its middle. `slack`: radians around small ones. */
  pick(ray: Ray, slack: number, faintest = Infinity): Galaxy | null {
    const { origin: o, direction: r } = ray;
    let best: Galaxy | null = null;
    let least = 1;
    for (let i = 0; i < this.all.length; i++) {
      const g = this.all[i];
      const x = this.at[i * 3] - o.x;
      const y = this.at[i * 3 + 1] - o.y;
      const z = this.at[i * 3 + 2] - o.z;
      const along = x * r.x + y * r.y + z * r.z;
      if (along <= 0) continue;
      const d2 = x * x + y * y + z * z;
      const reach = Math.max(slack, (0.7 * g.radiusPc) / Math.sqrt(d2));
      const k = Math.sqrt(Math.max(0, d2 - along * along)) / along / reach;
      if (k >= least) continue;
      if (g.absMag + 2.5 * Math.log10(d2) - 5 > faintest) continue;
      best = g;
      least = k;
    }
    return best;
  }
}

/** Axis ratio of the galaxy itself; a disc is thin however it is turned to us. */
const thickness = (g: Galaxy): number => (g.kind === 'elliptical' ? Math.max(0.35, g.q) : g.kind === 'irregular' ? 0.35 : g.kind === 'lenticular' ? 0.2 : 0.11);
/** Its kind, and as a fraction how late: 0 for a big middle and faint tight arms (Sa), 0.4 for a small one and open arms (Sd). */
export function look(g: Galaxy): number {
  const t = 'abcdm'.indexOf(/S[AB]*\(?[rs]*\)?([a-dm])/.exec(g.hubble)?.[1] ?? 'c');
  return KINDS.indexOf(g.kind) + (g.kind === 'spiral' || g.kind === 'barred' ? Math.min(3, t) * 0.13 : 0);
}
const seedOf = (g: Galaxy): number => 0.02 + (hashString(g.id) % 1000) / 1030;

/** Where "Fly here" stops, pc from the middle. */
export const galaxyArrival = (g: Galaxy): number => g.radiusPc * 2.3;
