import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, Group, Mesh, Points, ShaderMaterial, SphereGeometry, Vector3,
} from 'three';
import { planetSeed } from '../core/planetClass';
import type { SmallBody } from '../data/smallBodies';
import { gaussian, mulberry32 } from '../gen/rng';
import { NOISE_GLSL } from './planetMaterial';

const HEAD_V = '#include <common>\n#include <logdepthbuf_pars_vertex>\n';
const HEAD_F = '#include <common>\n#include <logdepthbuf_pars_fragment>\n';

const ROCK_V = /* glsl */ `
${HEAD_V}
varying vec3 vP;
varying vec3 vN;
void main() {
  vP = position;
  vN = mat3(modelMatrix) * normal;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
}
`;
const ROCK_F = /* glsl */ `
${HEAD_F}
uniform vec3 uLightDir, uLightColor, uColor;
uniform float uSeed;
varying vec3 vP;
varying vec3 vN;
${NOISE_GLSL}
void main() {
  vec3 q = vP * 7.0 + uSeed;
  float n = fbm(q, 5);
  // small bumps: tilt the surface by the slope of the noise
  float e = 0.05;
  vec3 slope = vec3(fbm(q + vec3(e, 0.0, 0.0), 4), fbm(q + vec3(0.0, e, 0.0), 4), fbm(q + vec3(0.0, 0.0, e), 4)) - fbm(q, 4);
  vec3 N = normalize(normalize(vN) - slope * 2.4);
  // gravel up close, and less light in the pits
  float grit = snoise(vP * 95.0 + uSeed) * (1.0 - smoothstep(0.004, 0.014, length(fwidth(vP))));
  N = normalize(N + 0.35 * grit * (hash33(floor(vP * 95.0)) - 0.5));
  float pit = mix(0.78, 1.04, smoothstep(-0.5, 0.25, n)) * (1.0 + 0.1 * grit);
  float light = max(0.0, dot(N, uLightDir)) * smoothstep(-0.15, 0.2, dot(normalize(vN), uLightDir));
  vec3 c = uColor * (0.95 + 0.5 * n) * (0.9 + 0.25 * snoise(vP * 2.0 + uSeed));
  gl_FragColor = vec4(c * uLightColor * (1.5 * light + 0.025) * pit, 1.0);
  #include <logdepthbuf_fragment>
}
`;

/** Radius of a rock in direction (x,y,z), before craters: an egg, two lumps stuck together, or a spinning top. */
export function rockRadius(b: Pick<SmallBody, 'shape' | 'form'>, x: number, y: number, z: number): number {
  if (b.form === 'top') return 0.98 / (Math.abs(y) ** 1.45 + Math.hypot(x, z) ** 1.45) ** (1 / 1.45);
  if (b.form === 'two-lobes') {
    // each lump is a ball holding the origin near its edge
    const ball = (cx: number, cy: number, r: number): number => {
      const d = x * cx + y * cy;
      return d + Math.sqrt(Math.max(0, d * d - cx * cx - cy * cy + r * r));
    };
    const [big, small] = [ball(0.42, 0, 0.78), ball(-0.5, 0.2, 0.68)];
    return Math.log(Math.exp(big * 6) + Math.exp(small * 6)) / 6; // rounded where they meet
  }
  const [a, h, c] = b.shape ?? [1, 1, 1];
  return 1 / Math.sqrt((x / a) ** 2 + (y / h) ** 2 + (z / c) ** 2);
}

function rockGeometry(b: SmallBody, segments: number): SphereGeometry {
  const g = new SphereGeometry(1, segments, segments >> 1);
  const r = mulberry32(planetSeed(b.name));
  const dir = (): Vector3 => new Vector3(gaussian(r), gaussian(r), gaussian(r)).normalize();
  const icy = b.kind === 'comet' || b.kind === 'visitor';
  const lumps = Array.from({ length: 9 }, () => ({ d: dir(), a: (r() - 0.5) * (b.form === 'two-lobes' ? 0.34 : 0.13), w: 2 + r() * 5 }));
  const craters = Array.from({ length: icy ? 22 : 60 }, () => {
    const w = 0.07 + 0.3 * r() ** 3;
    return { d: dir(), w, depth: w * 0.26 };
  });
  const p = g.getAttribute('position') as BufferAttribute;
  const v = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    let k = 1;
    for (const l of lumps) k += l.a * Math.exp((v.dot(l.d) - 1) * l.w);
    for (const c of craters) {
      const t = Math.acos(Math.min(1, v.dot(c.d))) / c.w;
      if (t < 1.5) k += c.depth * (t < 1 ? t * t * 1.25 - 1 : 0.25 * ((1.5 - t) / 0.5) ** 2);
    }
    v.multiplyScalar(k * rockRadius(b, v.x, v.y, v.z));
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  // the two sides of the seam share their normals
  const n = g.getAttribute('normal') as BufferAttribute;
  const cols = segments + 1;
  for (let row = 0; row < n.count / cols; row++) {
    const [i, j] = [row * cols, row * cols + segments];
    v.set(n.getX(i) + n.getX(j), n.getY(i) + n.getY(j), n.getZ(i) + n.getZ(j)).normalize();
    n.setXYZ(i, v.x, v.y, v.z);
    n.setXYZ(j, v.x, v.y, v.z);
  }
  return g;
}

/** A lumpy asteroid or comet; same handling as PlanetObject. Its outline follows the real proportions, the rest is invented. */
export class RockObject {
  readonly group = new Group();
  readonly body: Mesh;
  readonly look = { rings: null, tilt: 0.3 };
  readonly mapped = false;
  private readonly uniforms: Record<string, { value: unknown }>;
  private spin = 0;

  constructor(b: SmallBody, segments: number) {
    const seed = planetSeed(b.name);
    this.uniforms = {
      uLightDir: { value: new Vector3(1, 0, 0) },
      uLightColor: { value: new Color(1, 1, 1) },
      uColor: { value: new Vector3(...b.colour) },
      uSeed: { value: (seed % 97) / 3 },
    };
    this.body = new Mesh(rockGeometry(b, segments), new ShaderMaterial({ vertexShader: ROCK_V, fragmentShader: ROCK_F, uniforms: this.uniforms }));
    this.group.rotation.z = this.look.tilt;
    this.group.add(this.body);
  }

  showMapCentre(): void {}

  setLight(dir: Vector3, color: Color): void {
    (this.uniforms.uLightDir.value as Vector3).copy(dir).normalize();
    (this.uniforms.uLightColor.value as Color).copy(color);
  }

  update(dt: number, _time: number, rate = 0.05): void {
    this.spin += dt * rate * 2;
    this.body.rotation.y = this.spin;
  }

  dispose(): void {
    this.body.geometry.dispose();
    (this.body.material as ShaderMaterial).dispose();
  }
}

const TAIL_V = /* glsl */ `
${HEAD_V}
attribute vec4 aRand;
uniform vec3 uAway, uBack;
uniform float uLength, uWidth, uTime, uScale, uPower, uSoft;
varying float vA;
varying float vGas;
void main() {
  vGas = step(0.62, aRand.w);
  float t = fract(aRand.x + uTime * mix(0.03, 0.06, vGas));
  float s = t * t * (0.35 + 0.65 * t) + 0.02 * t;
  vec3 side = normalize(aRand.yzw * 2.0 - 1.0 + 1e-3);
  float spread = uWidth * mix(0.25 + 1.0 * pow(t, 0.8), 0.1 + 0.3 * t, vGas);
  // dust lags behind on the path and curves; gas is blown straight away from the Sun
  vec3 p = uAway * uLength * s * mix(0.8, 1.25, vGas) + uBack * uLength * 0.38 * s * s * (1.0 - vGas) + side * spread * sqrt(aRand.y);
  vec4 mv = viewMatrix * vec4(modelMatrix[3].xyz + p, 1.0);
  float size = uWidth * mix(0.7 + 1.5 * t, 0.4 + 0.5 * t, vGas);
  float px = size * uScale / max(-mv.z, 1e-4);
  gl_PointSize = clamp(px, 1.0, 300.0);
  // spread over more of the view it is a faint veil, not a second Sun
  vA = uPower / (1.0 + uSoft * px * px) * (1.0 - t) * (1.0 - t) * smoothstep(0.0, 0.03, t);
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}
`;
const TAIL_F = /* glsl */ `
${HEAD_F}
varying float vA;
varying float vGas;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(p, p);
  if (r2 > 1.0) discard;
  float g = 1.0 - r2;
  gl_FragColor = vec4(mix(vec3(1.0, 0.86, 0.66), vec3(0.45, 0.72, 1.0), vGas) * vA * g * g, 1.0);
  #include <logdepthbuf_fragment>
}
`;

/** The two tails of a comet and the haze around its head. Lengths are in the parent's units. */
export class CometTail {
  readonly points: Points;
  private readonly material: ShaderMaterial;

  constructor(private readonly length: number, private readonly width: number, private readonly power: number, count = 700, veil = 0) {
    const r = mulberry32(77);
    const a = Float32Array.from({ length: count * 4 }, r);
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(count * 3), 3));
    g.setAttribute('aRand', new BufferAttribute(a, 4));
    this.material = new ShaderMaterial({
      vertexShader: TAIL_V,
      fragmentShader: TAIL_F,
      uniforms: {
        uAway: { value: new Vector3(1, 0, 0) }, uBack: { value: new Vector3() }, uLength: { value: length }, uWidth: { value: width },
        uTime: { value: 0 }, uScale: { value: 800 }, uPower: { value: power }, uSoft: { value: veil },
      },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    this.points = new Points(g, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 2;
  }

  /** `away`: from the Sun; `back`: against its motion; `sunAU`: distance from the Sun (tails only grow near it);
   *  `scale`: device pixels per unit of angle (tan). */
  update(away: Vector3, back: Vector3, sunAU: number, time: number, scale: number): void {
    const u = this.material.uniforms;
    const active = Math.min(1, Math.max(0, (6 - sunAU) / 4.5));
    (u.uAway.value as Vector3).copy(away);
    (u.uBack.value as Vector3).copy(back);
    u.uLength.value = this.length * (0.25 + 0.75 * active);
    u.uPower.value = this.power * active;
    u.uTime.value = time;
    u.uScale.value = scale;
    this.points.visible = active > 0.01;
  }

  dispose(): void {
    this.points.geometry.dispose();
    this.material.dispose();
  }
}

const BELT_V = /* glsl */ `
${HEAD_V}
attribute vec4 aOrbit; // semi-major axis (AU), eccentricity, inclination, node
attribute vec2 aStart; // place on the orbit at the start, brightness
uniform float uDays, uPixelRatio, uJupiter, uSeen;
varying float vB;
void main() {
  float a = aOrbit.x;
  // the Trojans (near 5.2 AU) keep pace with Jupiter
  float n = abs(a - 5.2) < 0.3 ? uJupiter : 0.01720209895 / (a * sqrt(a));
  float M = aStart.x + mod(n * uDays, 6.2831853);
  float v = M + 2.0 * aOrbit.y * sin(M);
  float r = a * (1.0 - aOrbit.y * cos(M));
  float s = 2.0 + 6.0 * log2(1.0 + 10.0 * r) * 0.30103;
  float y = sin(v + aOrbit.w) * sin(aOrbit.z);
  vec3 p = vec3(cos(v), 0.0, -sin(v)) * sqrt(max(0.0, 1.0 - y * y));
  p.y = y;
  vec4 mv = modelViewMatrix * vec4(p * s, 1.0);
  gl_PointSize = clamp(26.0 / max(1.0, -mv.z), 1.0, 2.6) * uPixelRatio;
  vB = aStart.y * uSeen;
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}
`;
const BELT_F = /* glsl */ `
${HEAD_F}
varying float vB;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  if (dot(p, p) > 1.0) discard;
  gl_FragColor = vec4(vec3(0.86, 0.79, 0.7) * vB, 1.0);
  #include <logdepthbuf_fragment>
}
`;

/** The asteroid belt, Jupiter's Trojans and the Kuiper belt: invented dots where the real ones are, gaps included. */
export class Belts {
  readonly points: Points;
  private readonly material: ShaderMaterial;

  /** Jupiter's place at the start (rad, anticlockwise) and its speed (rad/day) */
  constructor(jupiterPhase: number, jupiterRate: number, pixelRatio: number) {
    const r = mulberry32(0xbe17);
    const orbit: number[] = [];
    const start: number[] = [];
    const add = (a: number, e: number, inc: number, phase = r() * Math.PI * 2, b = 0.18 + 0.4 * r() ** 2): void => {
      orbit.push(a, e, inc, r() * Math.PI * 2);
      start.push(phase, b);
    };
    for (let i = 0; i < 6500; ) {
      const a = 2.1 + 1.2 * r();
      // Jupiter has swept these distances clean (the Kirkwood gaps)
      if ([2.5, 2.82, 2.95].some((g) => Math.abs(a - g) < 0.025)) continue;
      add(a, 0.2 * r(), Math.abs(gaussian(r)) * 0.13);
      i++;
    }
    for (let i = 0; i < 900; i++) add(5.2 + 0.12 * gaussian(r) * 0.6, 0.05 * r(), Math.abs(gaussian(r)) * 0.16, jupiterPhase + (r() < 0.55 ? 1 : -1) * (Math.PI / 3) + 0.2 * gaussian(r));
    for (let i = 0; i < 3200; i++) add(i % 4 === 0 ? 39.4 : 42 + 5.5 * r(), i % 4 === 0 ? 0.24 * r() : 0.08 * r(), Math.abs(gaussian(r)) * 0.12, undefined, 0.1 + 0.25 * r() ** 2);
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array((orbit.length / 4) * 3), 3));
    g.setAttribute('aOrbit', new BufferAttribute(new Float32Array(orbit), 4));
    g.setAttribute('aStart', new BufferAttribute(new Float32Array(start), 2));
    this.material = new ShaderMaterial({
      vertexShader: BELT_V,
      fragmentShader: BELT_F,
      uniforms: { uDays: { value: 0 }, uPixelRatio: { value: pixelRatio }, uJupiter: { value: jupiterRate }, uSeen: { value: 1 } },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    this.points = new Points(g, this.material);
    this.points.frustumCulled = false;
  }

  /** `seen`: 0..1, how clearly they show */
  update(days: number, seen = 1): void {
    this.points.visible = seen > 0.01;
    this.material.uniforms.uSeen.value = seen;
    this.material.uniforms.uDays.value = days;
  }
}
