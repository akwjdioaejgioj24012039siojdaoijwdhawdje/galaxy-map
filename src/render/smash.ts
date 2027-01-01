import { AdditiveBlending, BufferAttribute, BufferGeometry, CustomBlending, DoubleSide, DynamicDrawUsage, Group, IcosahedronGeometry, Mesh, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, Points, Quaternion, ShaderMaterial, Vector3, Vector4, type Color, type PerspectiveCamera, type Texture } from 'three';
import { mulberry32 } from '../gen/rng';
import { NOISE_GLSL, PlanetObject } from './planetMaterial';

/** Things that can be shot at. */
export interface Target {
  name: string;
  /** which planet of the system, and which of its moons */
  slot: number;
  moon: string;
  obj: { group: Group; body: Mesh };
  size: number;
}
export interface Wound { dir: Vector3; wide: number; hot: number }
const MOST = 10; // wounds on one body: as many as planetMaterial.ts can show

/** Add to the wounds of a body: a new one, or the last one grows when it is hit there again. */
export function strike(wounds: Wound[], dir: Vector3, dt: number, widest = 0.34): Wound {
  let near: Wound | null = null;
  for (const w of wounds) if (w.dir.angleTo(dir) < w.wide * 0.8 && (!near || w.dir.angleTo(dir) < near.dir.angleTo(dir))) near = w;
  if (near) {
    near.wide = Math.min(widest, near.wide + 0.085 * dt);
    near.hot = Math.min(1.3, near.hot + 2.5 * dt);
    near.dir.lerp(dir, Math.min(1, dt * 1.5)).normalize();
    return near;
  }
  const w = { dir: dir.clone().normalize(), wide: 0.07, hot: 0.8 };
  if (wounds.length < MOST) wounds.push(w);
  else {
    // the smallest old one has to go
    let i = 0;
    wounds.forEach((v, k) => v.wide < wounds[i].wide && (i = k));
    wounds[i] = w;
  }
  return w;
}

const LOG_V = '#include <common>\n#include <logdepthbuf_pars_vertex>\n';
const LOG_F = '#include <common>\n#include <logdepthbuf_pars_fragment>\n';

// --- sparks and rocks ------------------------------------------------------------------------------

const BITS = 2600;
export const BITS_V = /* glsl */ `
${LOG_V}
attribute vec3 aVel;
attribute vec4 aLife; // born, how long it lasts, size, heat
uniform float uNow, uScale;
varying float vAge, vHeat, vSeed;
void main() {
  float age = (uNow - aLife.x) / max(aLife.y, 0.01);
  vAge = age;
  vHeat = aLife.w;
  vSeed = fract(aLife.x * 91.7 + aLife.z * 1313.0);
  float t = (1.0 - exp(-1.2 * age)) / 1.2 * aLife.y;
  vec4 v = modelViewMatrix * vec4(position + aVel * t, 1.0);
  gl_Position = projectionMatrix * v;
  #include <logdepthbuf_vertex>
  gl_PointSize = age < 0.0 || age > 1.0 ? 0.0 : clamp(uScale * aLife.z * (1.0 - 0.5 * age) / max(-v.z, 1e-5), 1.2, 60.0);
  if (age < 0.0 || age > 1.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;
export const BITS_F = /* glsl */ `
${LOG_F}
varying float vAge, vHeat, vSeed;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float a = atan(p.y, p.x), r = length(p) * (1.0 + 0.22 * sin(a * 3.0 + vSeed * 40.0) + 0.12 * sin(a * 7.0 + vSeed * 90.0));
  float solid = 1.0 - smoothstep(0.7, 0.85, r), glow = exp(-3.5 * dot(p, p));
  float fade = 1.0 - smoothstep(0.65, 1.0, vAge), heat = vHeat * exp(-3.2 * vAge);
  vec3 rock = vec3(0.2, 0.17, 0.15) * (0.5 + 0.7 * smoothstep(-0.6, 0.6, p.x - p.y + 0.4 * sin(a * 5.0 + vSeed * 20.0)));
  vec3 fire = mix(vec3(1.2, 0.25, 0.03), vec3(1.5, 1.1, 0.6), clamp(heat - 0.4, 0.0, 1.0));
  gl_FragColor = vec4((rock * solid * (1.0 - min(heat, 1.0)) + fire * heat * max(glow, solid * 0.8)) * fade, solid * fade);
  #include <logdepthbuf_fragment>
}
`;

// --- a planet in pieces ------------------------------------------------------------------------------

const PIECES_V = /* glsl */ `
${LOG_V}
attribute vec3 aMid;
attribute vec4 aTurn; // about what it tumbles, and how fast
attribute vec2 aKind; // 1: the old surface; how far it flies
uniform float uAge;
varying vec3 vRaw, vN, vP;
varying float vOut;
vec3 about(vec3 v, vec3 k, float a) { return v * cos(a) + cross(k, v) * sin(a) + k * dot(k, v) * (1.0 - cos(a)); }
void main() {
  float slow = 1.0 - exp(-0.55 * uAge), a = aTurn.w * (slow * 3.0 + 0.05 * uAge);
  vec3 p = about(position - aMid, aTurn.xyz, a) + aMid + normalize(aMid) * (aKind.y * slow + 0.012 * uAge * aKind.y);
  vRaw = position;
  vOut = aKind.x;
  vN = normalize(mat3(modelMatrix) * about(normal, aTurn.xyz, a));
  vec4 w = modelMatrix * vec4(p, 1.0);
  vP = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
  #include <logdepthbuf_vertex>
}
`;
const PIECES_F = /* glsl */ `
${LOG_F}
uniform sampler2D uMap;
uniform float uUseMap, uAge;
uniform vec4 uTone;
uniform vec3 uLow, uHigh, uToSun, uLight;
varying vec3 vRaw, vN, vP;
varying float vOut;
${NOISE_GLSL}
void main() {
  vec3 o = normalize(vRaw);
  float n = snoise(vRaw * 9.0), m = snoise(vRaw * 27.0);
  vec3 skin = mix(uLow, uHigh, 0.5 + 0.5 * n);
  if (uUseMap > 0.5) skin = textureLod(uMap, vec2(atan(-o.z, o.x) / 6.28318 + 0.5, 0.5 + asin(clamp(o.y, -1.0, 1.0)) / 3.14159), 1.0).rgb * uTone.rgb;
  vec3 rock = mix(vec3(0.2, 0.16, 0.13), vec3(0.34, 0.27, 0.22), 0.5 + 0.5 * m);
  vec3 N = normalize(vN + 0.25 * vec3(n, m, n * m));
  float day = max(dot(N, uToSun), 0.0);
  float deep = 1.0 - smoothstep(0.45, 0.97, length(vRaw));
  float heat = (1.0 - vOut) * (0.1 + exp(-0.22 * uAge)) * (0.35 + 0.9 * deep) * (0.75 + 0.5 * n);
  float vein = 1.0 - smoothstep(0.0, 0.1, abs(n + 0.3 * m));
  vec3 c = mix(rock, skin * (0.55 + 0.3 * m), vOut) * uLight * (day * 1.05 + 0.03);
  c += vec3(1.7, 0.36, 0.04) * max(heat + 0.5 * vein * (1.0 - vOut) * exp(-0.05 * uAge), 0.0) + vec3(0.8, 0.7, 0.4) * max(heat - 0.75, 0.0);
  gl_FragColor = vec4(min(c, vec3(1.0)), 1.0);
  #include <logdepthbuf_fragment>
}
`;

let pieces: BufferGeometry | null = null;
/** A ball of radius 1 broken into `count` rough pieces, each a part of the shell with its own underside and broken edges. */
export function brokenBall(count = 42, seed = 7): BufferGeometry {
  const r = mulberry32(seed);
  const ball = new IcosahedronGeometry(1, 8).getAttribute('position');
  const seeds = Array.from({ length: count }, () => ({ at: new Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(), deep: 0.25 + 0.5 * r() ** 1.3, far: 0.35 + 2.3 * r() ** 2, turn: new Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(), fast: 0.25 + 0.9 * r() }));
  const key = (v: Vector3): string => `${Math.round(v.x * 4000)},${Math.round(v.y * 4000)},${Math.round(v.z * 4000)}`;
  const rough = new Map<string, number>();
  const jag = (v: Vector3): number => {
    const k = key(v);
    let n = rough.get(k);
    if (n === undefined) rough.set(k, (n = r()));
    return n;
  };
  const faces: { c: number; v: Vector3[] }[] = [];
  const sides = new Map<string, { c: number }[]>();
  const side = (a: Vector3, b: Vector3): string => [key(a), key(b)].sort().join('|');
  for (let i = 0; i < ball.count; i += 3) {
    const v = [0, 1, 2].map((j) => new Vector3().fromBufferAttribute(ball, i + j));
    const mid = new Vector3().add(v[0]).add(v[1]).add(v[2]).normalize();
    let best = 0;
    let far = 9;
    seeds.forEach((s, c) => {
      const d = s.at.distanceTo(mid) * (0.86 + 0.28 * ((c * 0.618) % 1)) + 0.05 * jag(mid);
      if (d < far) [far, best] = [d, c];
    });
    const f = { c: best, v };
    faces.push(f);
    for (let k = 0; k < 3; k++) {
      const s = side(v[k], v[(k + 1) % 3]);
      sides.set(s, [...(sides.get(s) ?? []), f]);
    }
  }
  const pos: number[] = [];
  const nor: number[] = [];
  const mid: number[] = [];
  const turn: number[] = [];
  const kind: number[] = [];
  const put = (c: number, v: Vector3[], out: number, round: boolean): void => {
    const s = seeds[c];
    const n = v[1].clone().sub(v[0]).cross(v[2].clone().sub(v[0])).normalize();
    const m = s.at.clone().multiplyScalar(1 - s.deep / 2);
    for (const p of v) {
      pos.push(p.x, p.y, p.z);
      const q = round ? p.clone().normalize() : n;
      nor.push(q.x, q.y, q.z);
      mid.push(m.x, m.y, m.z);
      turn.push(s.turn.x, s.turn.y, s.turn.z, s.fast);
      kind.push(out, s.far);
    }
  };
  for (const { c, v } of faces) {
    const low = v.map((p) => p.clone().multiplyScalar(1 - seeds[c].deep * (0.72 + 0.5 * jag(p))));
    put(c, v, 1, true);
    put(c, [low[2], low[1], low[0]], 0, false);
    for (let k = 0; k < 3; k++) {
      const j = (k + 1) % 3;
      if (sides.get(side(v[k], v[j]))!.every((f) => f.c === c)) continue;
      put(c, [v[k], low[k], low[j]], 0, false);
      put(c, [v[k], low[j], v[j]], 0, false);
    }
  }
  const g = new BufferGeometry();
  for (const [n, a, w] of [['position', pos, 3], ['normal', nor, 3], ['aMid', mid, 3], ['aTurn', turn, 4], ['aKind', kind, 2]] as const) g.setAttribute(n, new BufferAttribute(new Float32Array(a), w));
  return g;
}

// --- the flash ------------------------------------------------------------------------------

const FLASH_V = `${LOG_V}varying vec2 vAt;
void main() {
  vAt = position.xy * 2.0;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
}`;
const FLASH_F = /* glsl */ `
${LOG_F}
uniform float uAge, uRing;
varying vec2 vAt;
void main() {
  float r = length(vAt), c;
  vec3 col;
  if (uRing > 0.5) {
    float at = 1.0 - exp(-0.9 * uAge), w = 0.02 + 0.05 * at;
    c = exp(-((r - at) / w) * ((r - at) / w)) + 0.35 * smoothstep(at - 0.35, at, r) * step(r, at);
    col = vec3(0.55, 0.8, 1.0) * c * exp(-0.9 * uAge) * 1.3;
  } else {
    float a = atan(vAt.y, vAt.x);
    float rays = 0.75 + 0.25 * sin(a * 7.0 + 1.3) * sin(a * 11.0) ;
    c = exp(-r * r * (5.0 + 9.0 * uAge)) * exp(-1.5 * uAge) * 3.0 + exp(-r * 4.5 * rays) * exp(-2.2 * uAge) * 1.4 + 0.2 * exp(-r * r * 16.0) * exp(-0.15 * uAge);
    col = mix(vec3(1.0, 0.42, 0.1), vec3(1.0, 0.95, 0.85), exp(-1.1 * uAge)) * c;
  }
  col *= 1.0 - smoothstep(0.85, 1.0, r);
  gl_FragColor = vec4(col, 1.0);
  #include <logdepthbuf_fragment>
}
`;

interface Hurt { wounds: Wound[]; hurt: number; told: unknown; gone: number; wreck: Group | null; material: ShaderMaterial | null }

/** All that has been done to the worlds of one system: wounds, flying rock, and planets in pieces. */
export class Smash {
  readonly group = new Group();
  private readonly hurt = new Map<string, Hurt>();
  private readonly bits: Points;
  private readonly from = new BufferAttribute(new Float32Array(BITS * 3), 3).setUsage(DynamicDrawUsage);
  private readonly vel = new BufferAttribute(new Float32Array(BITS * 3), 3).setUsage(DynamicDrawUsage);
  private readonly life = new BufferAttribute(new Float32Array(BITS * 4).fill(-99), 4).setUsage(DynamicDrawUsage);
  private at = 0;
  private now = 0;
  /** a world falls apart */
  onBreak: ((t: Target) => void) | null = null;

  constructor() {
    const g = new BufferGeometry();
    g.setAttribute('position', this.from);
    g.setAttribute('aVel', this.vel);
    g.setAttribute('aLife', this.life);
    this.bits = new Points(g, new ShaderMaterial({ vertexShader: BITS_V, fragmentShader: BITS_F, uniforms: { uNow: { value: 0 }, uScale: { value: 800 } }, transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor }));
    this.bits.frustumCulled = false;
    this.bits.renderOrder = 5;
    this.group.add(this.bits);
  }

  get any(): boolean {
    return this.hurt.size > 0;
  }
  gone(name: string): boolean {
    return (this.hurt.get(name)?.gone ?? -1) >= 0;
  }
  /** 0: whole, 1: in pieces */
  state(name: string): number {
    return this.hurt.get(name)?.hurt ?? 0;
  }

  private throw(from: Vector3, out: Vector3, speed: number, size: number, n: number, spread: number): void {
    const v = new Vector3();
    for (let i = 0; i < n; i++) {
      const k = this.at;
      this.at = (this.at + 1) % BITS;
      v.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(spread * Math.random()).add(out).multiplyScalar(speed * (0.25 + 0.9 * Math.random() ** 2));
      this.from.setXYZ(k, from.x, from.y, from.z);
      this.vel.setXYZ(k, v.x, v.y, v.z);
      this.life.setXYZW(k, this.now, 1 + 3.2 * Math.random(), size * (0.3 + Math.random() ** 3 * 1.7), 0.7 + 0.8 * Math.random());
    }
    for (const a of [this.from, this.vel, this.life]) a.needsUpdate = true;
  }

  private readonly q = new Quaternion();
  /** The beam rests on `t` at `hit` for `dt` seconds. `share` 0..1: how much may fly about. */
  burn(t: Target, hit: Vector3, dt: number, seconds: number, share: number): void {
    let h = this.hurt.get(t.name);
    if (!h) this.hurt.set(t.name, (h = { wounds: [], hurt: 0, told: null, gone: -1, wreck: null, material: null }));
    if (h.gone >= 0) return;
    const out = hit.clone().sub(t.obj.group.position).normalize();
    t.obj.body.updateWorldMatrix(true, false);
    const dir = out.clone().applyQuaternion(t.obj.body.getWorldQuaternion(this.q).invert());
    strike(h.wounds, dir, dt);
    h.told = null;
    h.hurt = Math.min(1, h.hurt + dt / seconds);
    const n = dt * (70 + 260 * share) + Math.random();
    this.throw(hit, out, t.size * 0.55, t.size * 0.045, Math.floor(n), 0.8);
    if (h.hurt >= 1) this.shatter(t, h);
  }

  private shatter(t: Target, h: Hurt): void {
    h.gone = this.now;
    const wreck = new Group();
    const skin = t.obj instanceof PlanetObject ? t.obj.skin : { map: null as Texture | null, tone: new Vector4(1, 1, 1, 1), low: new Vector3(0.22, 0.2, 0.18), high: new Vector3(0.42, 0.39, 0.36) };
    h.material = new ShaderMaterial({
      vertexShader: PIECES_V, fragmentShader: PIECES_F,
      uniforms: { uMap: { value: skin.map }, uUseMap: { value: skin.map ? 1 : 0 }, uTone: { value: skin.tone }, uLow: { value: skin.low }, uHigh: { value: skin.high }, uAge: { value: 0 }, uToSun: { value: new Vector3(1, 0, 0) }, uLight: { value: new Vector3(1, 1, 1) } },
    });
    const all = new Mesh((pieces ??= brokenBall()), h.material);
    all.frustumCulled = false;
    t.obj.body.getWorldQuaternion(all.quaternion);
    wreck.add(all);
    for (const ring of [0, 1]) {
      const m = new Mesh(new PlaneGeometry(1, 1), new ShaderMaterial({ vertexShader: FLASH_V, fragmentShader: FLASH_F, uniforms: { uAge: { value: 0 }, uRing: { value: ring } }, transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide }));
      m.scale.setScalar(ring ? 15 : 11);
      m.userData.ring = ring;
      m.renderOrder = 6;
      if (ring) m.rotation.set(-1.2, 0.3, 0);
      wreck.add(m);
    }
    h.wreck = wreck;
    this.group.add(wreck);
    this.throw(t.obj.group.position, new Vector3(), t.size * 2.6, t.size * 0.08, 900, 1);
    this.onBreak?.(t);
  }

  /** Once a frame, with everything there is to hit. */
  update(dt: number, targets: readonly Target[], camera: PerspectiveCamera, pixels: number, light: Color): void {
    this.now += dt;
    const u = (this.bits.material as ShaderMaterial).uniforms;
    u.uNow.value = this.now;
    u.uScale.value = pixels;
    for (const h of this.hurt.values()) if (h.wreck) h.wreck.visible = false;
    for (const t of targets) {
      const h = this.hurt.get(t.name);
      if (!h) continue;
      for (const w of h.wounds) w.hot = Math.max(0.12, w.hot * Math.exp(-dt * 0.16));
      if (t.obj instanceof PlanetObject && h.gone < 0) t.obj.wound(h.wounds, Math.max(0.01, h.hurt));
      t.obj.group.visible = h.gone < 0;
      if (!h.wreck) continue;
      const age = this.now - h.gone;
      h.wreck.visible = true;
      h.wreck.position.copy(t.obj.group.position);
      h.wreck.scale.setScalar(t.size);
      const m = h.material!.uniforms;
      m.uAge.value = age;
      (m.uToSun.value as Vector3).copy(t.obj.group.position).negate().normalize();
      (m.uLight.value as Vector3).set(light.r, light.g, light.b);
      for (const f of h.wreck.children) {
        if (f.userData.ring === undefined) continue;
        ((f as Mesh).material as ShaderMaterial).uniforms.uAge.value = age;
        if (f.userData.ring) f.visible = age < 6;
        else f.quaternion.copy(camera.quaternion);
      }
    }
  }

  /** Everything is whole again. */
  mend(targets: readonly Target[], only = ''): void {
    for (const [name, h] of this.hurt) {
      if (only && name !== only) continue;
      const t = targets.find((q) => q.name === name);
      if (t) {
        t.obj.group.visible = true;
        if (t.obj instanceof PlanetObject) t.obj.wound([], 0);
      }
      if (h.wreck) {
        this.group.remove(h.wreck);
        for (const m of h.wreck.children as Mesh[]) {
          (m.material as ShaderMaterial).dispose();
          if (m.userData.ring !== undefined) m.geometry.dispose();
        }
      }
      this.hurt.delete(name);
    }
  }
}
