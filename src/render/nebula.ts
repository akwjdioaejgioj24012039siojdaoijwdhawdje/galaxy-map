import {
  AdditiveBlending, BackSide, BufferAttribute, BufferGeometry, Color, CustomBlending, GLSL3, HalfFloatType, Matrix3, Matrix4, Mesh, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, Points, Scene, ShaderMaterial, SphereGeometry, Vector2,
  Vector3, WebGLRenderTarget, type PerspectiveCamera, type WebGLRenderer,
} from 'three';
import { mulberry32 } from '../gen/rng';
import type { NebulaLook, SkyObject } from '../data/objects';
import { noiseVolume } from './noiseTexture';

/** Volume is drawn out to this many radii. */
const REACH = 1.35;

const vertexShader = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
out vec3 vP;
void main() {
  vP = position * ${REACH};
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
}
`;

const fragmentShader = /* glsl */ `
#include <common>
precision highp sampler3D;
uniform sampler3D uNoise;
uniform vec3 uCam;      // camera, in nebula radii from its middle
uniform vec3 uInner, uOuter, uSeed;
uniform float uDust;
uniform float uCover; // how much it hides what is behind it
uniform int uShape;
uniform float uAge;   // of an explosion, 0..1
uniform float uGlow;
uniform mat3 uTurn;   // to the nebula's own frame, for the two that are modelled: x right, y up, z toward the Sun
in vec3 vP;
out vec4 fragColor;

float sq(float x) { return x * x; }

// a tapering column from a to b
float column(vec3 p, vec3 a, vec3 b, float ra, float rb) {
  vec3 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h) - mix(ra, rb, h);
}
float blend(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}
// distance to the dark dust
float solid(vec3 p) {
  if (uShape == 6) {
    float d = column(p, vec3(-0.5, -1.3, 0.0), vec3(-0.38, 0.52, 0.04), 0.26, 0.1);
    d = blend(d, column(p, vec3(-0.44, 0.56, 0.04), vec3(-0.3, 0.66, 0.02), 0.1, 0.05), 0.12);
    d = blend(d, column(p, vec3(0.06, -1.3, 0.14), vec3(0.09, 0.12, 0.1), 0.2, 0.065), 0.16);
    d = blend(d, column(p, vec3(0.08, 0.14, 0.1), vec3(0.17, 0.2, 0.1), 0.07, 0.035), 0.08);
    d = blend(d, column(p, vec3(0.5, -1.3, -0.12), vec3(0.4, -0.16, -0.14), 0.18, 0.055), 0.16);
    return blend(d, p.y + 1.05, 0.3);
  }
  float d = column(p, vec3(-0.02, -0.9, 0.0), vec3(-0.12, 0.1, 0.0), 0.26, 0.13);
  d = blend(d, column(p, vec3(-0.12, 0.2, 0.0), vec3(0.27, 0.07, 0.0), 0.17, 0.085), 0.07);
  d = blend(d, column(p, vec3(-0.2, 0.3, 0.02), vec3(-0.17, 0.4, 0.02), 0.05, 0.02), 0.05);
  d = blend(d, column(p, vec3(0.28, 0.06, 0.0), vec3(0.31, -0.02, 0.0), 0.075, 0.055), 0.05);
  return blend(d, p.y + 0.62 + 0.25 * p.z, 0.35);
}
// dark dust with light on its skin: colour, and how much it hides per radius (a); 'far' is how far off the dust is
vec4 sculpted(vec3 p, float t, out float far) {
  float r = length(p);
  vec4 n = texture(uNoise, p * vec3(0.7, 0.42, 0.7) + uSeed);
  vec4 f = texture(uNoise, p * vec3(2.3, 1.5, 2.3) + uSeed.yzx + n.a * 0.3);
  float rough = (n.r - 0.5) * (uShape == 6 ? 0.24 : 0.15) + (f.b - 0.5) * 0.1;
  if (t < 1.8) rough += (texture(uNoise, p * vec3(6.0, 4.0, 6.0)).r - 0.5) * 0.055 * (1.0 - smoothstep(0.8, 1.8, t));
  if (t < 0.7) rough += (texture(uNoise, p * 17.0).g - 0.5) * 0.022 * (1.0 - smoothstep(0.3, 0.7, t));
  float s = solid(p);
  float d = s + rough;
  far = d;
  float edge = 1.0 - smoothstep(0.95, 1.3, r);
  float dust = (1.0 - smoothstep(-0.05, 0.03, d)) * 46.0;
  vec3 c;
  if (uShape == 6) {
    vec3 sun = vec3(0.24, 0.93, 0.28);
    float facing = clamp((solid(p + sun * 0.07) - s) / 0.07 * 0.75 + 0.35, 0.0, 1.0);
    float skin = exp(-sq((d - 0.012) / 0.03));
    float steam = exp(-max(d, 0.0) * 13.0) * f.g * f.g * step(0.0, d);
    c = uOuter * skin * (0.35 + 6.5 * facing * facing) * (0.5 + f.r) + mix(uOuter, uInner, 0.45) * steam * 0.9 * (0.3 + facing);
    c += uInner * (0.22 + 0.5 * n.r * n.r) * (0.75 + 0.45 * p.y) * smoothstep(-0.02, 0.2, d) * (1.0 - smoothstep(0.25, 1.15, r));
    c += uOuter * vec3(0.75, 0.4, 0.4) * dust * 0.004 * (0.5 + f.r); // starlight on the dust itself
  } else {
    float strands = texture(uNoise, p * vec3(1.5, 0.16, 1.5) + uSeed).g;
    float curtain = (1.0 - smoothstep(0.35, 1.2, r)) * exp(-sq((p.z + 0.62) / 0.26)) * smoothstep(-0.75, 0.1, p.y) * (0.25 + 1.9 * strands * strands * (0.5 + n.r));
    float skin = exp(-sq((d - 0.012) / 0.03));
    float behind = clamp((s - solid(p + vec3(0.0, 0.05, -0.06))) / -0.06, 0.0, 1.0);
    c = uOuter * curtain * 2.9 + uInner * skin * (0.25 + 1.7 * behind) * (0.4 + f.r) + uOuter * 0.07 * n.r;
    // a small blue cloud lit by a star, low on the left
    vec3 b = p - vec3(-0.62, -0.62, 0.25);
    c += vec3(0.5, 0.66, 1.0) * exp(-dot(b, b) * 26.0) * (0.5 + f.r) * 2.6;
    dust += 9.0 * smoothstep(0.62, 0.8, n.b) * exp(-sq(p.z * 3.0));
  }
  return vec4(c * edge, dust * edge);
}

// density of glowing gas (x), of dust (y), and how far out the colour is (z)
vec3 gas(vec3 p, float t) {
  float r = length(p);
  vec3 w = texture(uNoise, p * 0.23 + uSeed).rba - 0.5;
  vec3 q = p + w * 0.55;
  vec4 n = texture(uNoise, q * 0.42 + uSeed.yzx);
  float fine = texture(uNoise, q * 1.3 + uSeed.zxy).r - 0.5;
  // more shows from close by
  if (t < 1.1) fine += ((texture(uNoise, q * 4.3).r - 0.5) * 0.55 + (t < 0.35 ? (texture(uNoise, q * 12.0).b - 0.5) * 0.3 : 0.0)) * (1.0 - smoothstep(0.5, 1.1, t));
  float d = 0.0, out_ = r;
  if (uShape == 0) {
    d = max(0.0, (1.0 - smoothstep(0.25, 1.15, r + w.x * 0.9)) * 1.05 + (n.r - 0.5) * 2.2 + fine * 0.75 - 0.42);
    // folds, and stars at the heart that light what is around them
    d *= (0.45 + 1.5 * n.g * n.g) * (1.0 + 3.2 * exp(-r * r * 11.0));
    d *= 0.12 + 0.88 * smoothstep(0.02, 0.5, t);
  } else if (uShape == 1) {
    float s = r + w.y * 0.22;
    d = exp(-sq((s - 0.62) / 0.12)) * (0.15 + 1.9 * n.g * n.r) * (1.0 - 0.72 * sq(clamp(p.y / 0.75, -1.0, 1.0)));
    d += 0.35 * exp(-sq((s - 0.98) / 0.1)) * n.g * n.g + 0.05 * (1.0 - smoothstep(0.4, 0.66, r));
    out_ = (s - 0.45) * 2.2;
  } else if (uShape == 2) {
    float s = r + w.z * 0.35;
    float a = texture(uNoise, q * vec3(0.55, 0.3, 0.55) + uSeed).g;
    float c = texture(uNoise, q * 1.1 + 0.3).g;
    float patchy = smoothstep(0.35, 0.68, texture(uNoise, p * 0.3 + uSeed.yxz).b);
    float thread = (pow(max(a, 0.0), 11.0) * 9.0 + pow(max(c, 0.0), 12.0) * 6.0) * (0.12 + 1.3 * patchy);
    d = thread * smoothstep(0.35, 0.8, s) * (1.0 - smoothstep(0.92, 1.1, s)) + 0.14 * (1.0 - smoothstep(0.1, 0.8, s)) * n.r * n.r;
    out_ = smoothstep(0.05, 0.6, thread);
  } else if (uShape == 3) {
    float axis = abs(p.y) + 0.001;
    float wing = 0.16 + 0.75 * sqrt(axis);
    float side = length(p.xz) / wing;
    d = (exp(-sq((side - 0.62) / 0.3)) + 0.25 * exp(-side * side * 3.0)) * (0.35 + 1.2 * n.r) * (1.0 - smoothstep(0.55, 1.1, axis + w.x * 0.4));
    d += 1.4 * exp(-r * r * 30.0);
    out_ = axis * 1.2;
  } else if (uShape == 5) {
    // a ball of fire that tears into threads
    float s = r + w.y * 0.3 + fine * 0.1;
    float young = 1.0 - smoothstep(0.0, 0.62, uAge);
    float cells = n.g * n.g;
    float ball = 1.0 - smoothstep(0.7, 0.98, s);
    float hollow = smoothstep(0.75 * uAge - 0.35, 0.75 * uAge + 0.1, s);
    float a = texture(uNoise, q * vec3(0.62, 0.4, 0.62) + uSeed).g;
    float c = texture(uNoise, q * 1.35 + 0.3).g;
    float thread = pow(max(a, 0.0), 9.0) * 8.0 + pow(max(c, 0.0), 11.0) * 6.0;
    float rim = exp(-sq((s - 0.9) / 0.06));
    d = ball * hollow * (young * young * (0.12 + 5.5 * cells * cells + 1.6 * cells * n.r) + (1.0 - young) * thread * 1.5) + rim * (0.25 + 0.5 * n.r) * (0.25 + 0.75 * young);
    out_ = mix(smoothstep(0.35, 1.0, s) - 0.5 * cells + 0.2, smoothstep(0.02, 0.5, thread) * smoothstep(0.3, 0.8, s), 1.0 - young);
  } else {
    float s = r + w.x * 0.8;
    d = smoothstep(0.18, 0.55, s) * max(0.0, (1.0 - smoothstep(0.5, 1.15, s)) * 1.2 + (n.r - 0.5) * 1.9 + fine * 0.5 - 0.35);
    d *= (0.5 + 1.3 * n.g * n.g) * (0.12 + 0.88 * smoothstep(0.02, 0.5, t));
    d += 0.1 * (1.0 - smoothstep(0.0, 0.5, s));
  }
  float edge = 1.0 - smoothstep(1.1, ${REACH.toFixed(2)}, r);
  float dust = uDust * smoothstep(0.52, 0.8, texture(uNoise, q * 0.6 + uSeed.zyx + 0.5).b + 0.12 * fine) * (1.0 - smoothstep(0.7, 1.2, r));
  return vec3(d * edge, dust, clamp(out_ + fine * 0.5, 0.0, 1.0));
}

void main() {
  vec3 dir = normalize(vP - uCam);
  float b = dot(uCam, dir);
  float disc = b * b - dot(uCam, uCam) + ${(REACH * REACH).toFixed(4)};
  if (disc <= 0.0) discard;
  float t0 = max(0.0, -b - sqrt(disc));
  float t1 = -b + sqrt(disc);
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  vec3 col = vec3(0.0);
  float clear = 1.0;
  if (uShape >= 6) {
    vec3 eye = uTurn * uCam, ray = uTurn * dir;
    float t = t0 + 0.05 * jitter;
    for (int i = 0; i < 88; i++) {
      float far;
      vec4 g = sculpted(eye + ray * t, t, far);
      float dt = clamp(abs(far) * 0.6, 0.014 + 0.004 * t, 0.085);
      col += clear * g.rgb * dt * 1.5;
      clear *= exp(-g.a * dt);
      t += dt * (0.8 + 0.4 * jitter);
      if (t > t1 || clear < 0.02) break;
    }
  } else {
    const int STEPS = 44;
    // from inside, short steps nearby and longer ones farther off
    float inside = t0 > 0.0 ? 0.0 : 1.0;
    float last = t0;
    for (int i = 0; i < STEPS; i++) {
      float s = (float(i) + jitter) / float(STEPS);
      float t = t0 + (t1 - t0) * mix(s, s * s * (0.35 * s + 0.65) + 0.03 * s, inside);
      float dt = t - last;
      last = t;
      vec3 g = gas(uCam + dir * t, t);
      vec3 c = mix(uInner, uOuter, smoothstep(0.1, 0.85, g.z));
      if (uShape == 0 || uShape == 4) {
        // the stars at the heart shine out between the clumps, in shafts
        vec3 p = uCam + dir * t;
        float r = length(p) + 1e-3;
        float gap = texture(uNoise, p / r * 0.42 + uSeed.zxy).g;
        c *= mix(1.0, 0.45 + 1.9 * gap * gap * 1.6, smoothstep(0.12, 0.5, r) * 0.75);
      }
      col += clear * c * g.x * dt * 0.62;
      clear *= exp(-(g.x * 0.35 + g.y * 5.5) * dt);
      if (clear < 0.02) break;
    }
  }
  col *= uGlow;
  clear = mix(1.0, clear, min(1.0, uGlow));
  // bright gas keeps its colour instead of going white
  float most = max(max(col.r, col.g), max(col.b, 1e-4));
  col = mix(1.0 - exp(-col * 1.5), col * (1.0 - exp(-most * 1.5)) / most, 0.75);
  fragColor = vec4(col, (1.0 - clear) * uCover);
}
`;

const SHAPES: Record<NebulaLook['shape'], number> = { cloud: 0, shell: 1, filaments: 2, bipolar: 3, hollow: 4, blast: 5, pillars: 6, horse: 7 };

/** Which way is right, up and toward the Sun at a nebula. */
export function nebulaAxes(o: Pick<SkyObject, 'pos'>): [Vector3, Vector3, Vector3] {
  const z = new Vector3(...o.pos).normalize().negate();
  const x = new Vector3(0, 1, 0).cross(z).normalize();
  return [x, z.clone().cross(x), z];
}

/** The colours as the eye would see them through a big telescope: true in hue, softer than in processed pictures. */
function calm(c: readonly [number, number, number]): [number, number, number] {
  const l = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
  return c.map((v) => l + (v - l) * 0.78) as [number, number, number];
}

/** A nebula as a glowing volume at its true place and size, which can be flown around and into. Its detail is invented. */
export class Nebula {
  readonly mesh: Mesh;
  radius: number;
  private readonly material: ShaderMaterial;
  readonly tint: readonly number[];
  /** 0..1: how much of the view it fills */
  nearness = 0;

  constructor(o: Pick<SkyObject, 'pos' | 'radiusPc' | 'look'>, index: number) {
    const look = o.look!;
    this.radius = o.radiusPc!;
    this.tint = calm(look.outer);
    this.material = new ShaderMaterial({
      glslVersion: GLSL3,
      vertexShader,
      fragmentShader,
      uniforms: {
        uNoise: { value: noiseVolume() },
        uCam: { value: new Vector3() },
        uInner: { value: new Vector3(...calm(look.inner)) },
        uOuter: { value: new Vector3(...calm(look.outer)) },
        uSeed: { value: new Vector3(index * 0.137, index * 0.311, index * 0.523) },
        uDust: { value: look.dust ?? 0 },
        uCover: { value: 1 },
        uAge: { value: 0 },
        uGlow: { value: 1 },
        uShape: { value: SHAPES[look.shape] },
        uTurn: { value: new Matrix3().setFromMatrix4(new Matrix4().makeBasis(...nebulaAxes(o)).transpose()) },
      },
      side: BackSide,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
    });
    this.mesh = new Mesh(new SphereGeometry(1, 32, 16), this.material);
    this.mesh.position.set(...o.pos);
    this.mesh.scale.setScalar(this.radius * REACH);
    this.mesh.renderOrder = 4;
  }

  /** For the clouds of dying stars, which grow and change colour. */
  become(radius: number, age: number, glow: number, inner: Color, outer: Color): void {
    this.radius = radius;
    this.mesh.scale.setScalar(radius * REACH);
    const u = this.material.uniforms;
    u.uAge.value = age;
    u.uGlow.value = glow;
    u.uInner.value.set(inner.r, inner.g, inner.b);
    u.uOuter.value.set(outer.r, outer.g, outer.b);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }

  update(camera: PerspectiveCamera, height: number): void {
    const d = camera.position.distanceTo(this.mesh.position);
    // under about 2 pixels there is nothing to see
    this.mesh.visible = (this.radius / Math.max(d, 1e-9)) * height > 1.5;
    // from far away its dust would look like a hole in the Milky Way, so there it only adds light
    const t = Math.min(1, Math.max(0, (this.radius / Math.max(d, 1e-9) - 0.03) / 0.12));
    this.material.uniforms.uCover.value = 0.15 + 0.85 * t * t * (3 - 2 * t);
    this.nearness = this.mesh.visible ? this.radius / Math.max(d, 1e-9) : 0;
    (this.material.uniforms.uCam.value as Vector3).copy(camera.position).sub(this.mesh.position).divideScalar(this.radius);
  }
}

/** Nebulae that fill much of the view are worked out at half the size: they are soft anyway, and it is four times as
 *  quick. The picture is then laid over the stars as the clouds themselves would be. */
export class NebulaPass {
  readonly quad: Mesh;
  private readonly scene = new Scene();
  private readonly target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
  private readonly size = new Vector2();
  private readonly clear = new Color();
  private readonly homes = new Map<Nebula, Mesh['parent']>();

  constructor() {
    this.quad = new Mesh(
      new PlaneGeometry(2, 2),
      new ShaderMaterial({
        vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: 'uniform sampler2D tMap; varying vec2 vUv; void main() { gl_FragColor = texture2D(tMap, vUv); }',
        uniforms: { tMap: { value: this.target.texture } },
        transparent: true, depthTest: false, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
      }),
    );
    this.quad.frustumCulled = false;
    this.quad.renderOrder = 4.5;
    this.quad.visible = false;
  }

  dispose(): void {
    this.release();
    this.target.dispose();
    this.quad.geometry.dispose();
    (this.quad.material as ShaderMaterial).dispose();
  }

  /** longest side of the picture, pixels */
  private finest = 800;
  private mean = 0;
  private frames = 0;
  /** Coarser clouds when drawing them can't keep up, before anything else has to give. */
  keepUp(dt: number): void {
    if (dt > 0.5) return;
    this.mean += dt;
    if (++this.frames < 45) return;
    if (this.mean / this.frames > 1 / 54) this.finest = Math.max(340, this.finest * 0.8);
    this.mean = this.frames = 0;
  }

  /** Take over those that are near; the others draw themselves. */
  sort(nebulae: readonly Nebula[]): void {
    let any = false;
    for (const n of nebulae) {
      const near = n.nearness > 0.3;
      any ||= near;
      if (near === this.homes.has(n)) continue;
      if (near) {
        this.homes.set(n, n.mesh.parent);
        this.scene.add(n.mesh);
      } else {
        this.homes.get(n)?.add(n.mesh);
        this.homes.delete(n);
      }
    }
    this.quad.visible = any;
  }

  /** Give all of them back. */
  release(): void {
    for (const [n, home] of this.homes) home?.add(n.mesh);
    this.homes.clear();
  }

  render(r: WebGLRenderer, camera: PerspectiveCamera): void {
    if (!this.quad.visible) return;
    r.getDrawingBufferSize(this.size);
    const k = Math.min(0.5, this.finest / Math.max(this.size.x, this.size.y));
    const [w, h] = [Math.max(1, Math.round(this.size.x * k)), Math.max(1, Math.round(this.size.y * k))];
    if (this.target.width !== w || this.target.height !== h) this.target.setSize(w, h);
    const back = r.getRenderTarget();
    const alpha = r.getClearAlpha();
    r.getClearColor(this.clear);
    r.setRenderTarget(this.target);
    r.setClearColor(0x000000, 0);
    r.clear();
    r.render(this.scene, camera);
    r.setRenderTarget(back);
    r.setClearColor(this.clear, alpha);
  }
}

const SPECKS = 700;

/** Glowing specks around you inside a nebula, so that you can see yourself move. They stay put; the box of them that is
 *  drawn goes with you. */
export class Specks {
  readonly points: Points;
  private readonly u = { uEye: { value: new Vector3() }, uBox: { value: 1 }, uTint: { value: new Vector3() }, uPixels: { value: 1 } };

  constructor() {
    const rand = mulberry32(77);
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(Float32Array.from({ length: SPECKS * 3 }, rand), 3));
    this.points = new Points(g, new ShaderMaterial({
      uniforms: this.u, transparent: true, depthTest: false, depthWrite: false, blending: AdditiveBlending,
      vertexShader: /* glsl */ `
uniform vec3 uEye;
uniform float uBox, uPixels;
varying float vGlow;
void main() {
  vec3 p = fract(position - uEye) - 0.5; // from the eye, in boxes
  float d = length(p);
  vGlow = (1.0 - smoothstep(0.3, 0.5, d)) * smoothstep(0.015, 0.06, d) * (0.3 + 0.7 * fract(position.x * 91.7));
  gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * p * uBox, 1.0);
  float size = 0.0022 * uPixels / d;
  gl_PointSize = clamp(size, 1.6, 9.0);
  vGlow *= min(1.0, size / 1.6) * min(1.0, 5.0 / size);
}`,
      fragmentShader: /* glsl */ `
uniform vec3 uTint;
varying float vGlow;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  gl_FragColor = vec4(uTint * vGlow * exp(-dot(p, p) * 3.5), 1.0);
}`,
    }));
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    this.points.visible = false;
  }

  /** `radius`: of the nebula around the camera; 0: none. */
  update(camera: PerspectiveCamera, at: Vector3, radius: number, tint: readonly number[], share: number, height: number): void {
    this.points.visible = radius > 0 && share > 0.01;
    if (!this.points.visible) return;
    const box = radius * 0.7;
    this.u.uBox.value = box;
    this.u.uEye.value.copy(camera.position).sub(at).divideScalar(box);
    this.u.uTint.value.fromArray(tint as number[]).addScalar(0.5).multiplyScalar(0.62 * share);
    this.u.uPixels.value = height;
  }
}
