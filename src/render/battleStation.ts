import { BufferAttribute, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, LatheGeometry, MeshStandardMaterial, TorusGeometry, Vector2, Vector3, type Texture } from 'three';
import { mulberry32 } from '../gen/rng';

/** The Death Star, modelled from scratch: a ball of radius 1 with a trench round the middle and a round hollow in the upper half. */

const HOLLOW = 0.36; // how wide the hollow is, as an angle
/** where the hollow looks */
export const AIM = new Vector3(0.36, 0.56, 0.75).normalize();
const TRENCH = 0.02; // half its width
const FLOOR = 0.965;

const on = (lat: number, lon: number, r: number): Vector3 => new Vector3(Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)).multiplyScalar(r);

/** Draw a point that lies in the hollow back to its edge. */
function toRim(p: Vector3): Vector3 {
  const r = p.length();
  const side = p.clone().addScaledVector(AIM, -p.dot(AIM)).normalize();
  return AIM.clone().multiplyScalar(Math.cos(HOLLOW)).addScaledVector(side, Math.sin(HOLLOW)).multiplyScalar(r);
}

/** The plating: rows of latitude, closer together where the trench is cut. */
export function plating(round = 288): BufferGeometry {
  const rows: [number, number][] = [];
  for (let i = 0; i <= 64; i++) rows.push([-Math.PI / 2 + (i / 64) * (Math.PI / 2 - TRENCH), 1]);
  rows.push([-TRENCH, 1], [-TRENCH, FLOOR], [-TRENCH, FLOOR], [TRENCH, FLOOR], [TRENCH, FLOOR], [TRENCH, 1]);
  for (let i = 0; i <= 64; i++) rows.push([TRENCH + (i / 64) * (Math.PI / 2 - TRENCH), 1]);
  const pos: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  const inside: boolean[] = [];
  const edge = Math.cos(HOLLOW);
  const walls = [65, 66, 69, 70]; // the two sides of the trench look up and down
  rows.forEach(([lat, r], i) => {
    for (let j = 0; j <= round; j++) {
      const p = on(lat, (j / round) * Math.PI * 2, r);
      inside.push(p.dot(AIM) / r > edge + 1e-6);
      pos.push(...p.toArray());
      nor.push(...(walls.includes(i) ? [0, i < 68 ? 1 : -1, 0] : p.normalize().toArray()));
    }
  });
  for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < round; j++) {
    const a = i * (round + 1) + j;
    const four = [a, a + 1, a + round + 2, a + round + 1];
    if (four.every((k) => inside[k])) continue;
    idx.push(four[0], four[1], four[2], four[0], four[2], four[3]);
    for (const k of four) if (inside[k]) {
      const p = toRim(new Vector3(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]));
      pos.splice(k * 3, 3, ...p.toArray());
      nor.splice(k * 3, 3, ...p.normalize().toArray());
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

/** Thousands of small blocks: clusters all over the plating, and both edges and the floor of the trench. */
export function blocks(count = 5200): BufferGeometry {
  const random = mulberry32(1977);
  const pos: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  const block = (lat: number, lon: number, foot: number, top: number, w: number, d: number): void => {
    const c = on(lat, lon, 1);
    if (c.angleTo(AIM) < HOLLOW + 0.03 + Math.max(w, d)) return;
    const x = new Vector3(Math.cos(lon), 0, -Math.sin(lon));
    const y = new Vector3().crossVectors(c, x);
    const at = (i: number, j: number, r: number): Vector3 => c.clone().multiplyScalar(r).addScaledVector(x, i * w).addScaledVector(y, j * d);
    const face = (n: Vector3, ...p: Vector3[]): void => {
      const s = pos.length / 3;
      for (const q of p) { pos.push(...q.toArray()); nor.push(...n.toArray()); }
      idx.push(s, s + 1, s + 2, s, s + 2, s + 3);
    };
    face(c, at(-1, -1, top), at(1, -1, top), at(1, 1, top), at(-1, 1, top));
    face(y.clone().negate(), at(-1, -1, foot), at(1, -1, foot), at(1, -1, top), at(-1, -1, top));
    face(y, at(1, 1, foot), at(-1, 1, foot), at(-1, 1, top), at(1, 1, top));
    face(x, at(1, -1, foot), at(1, 1, foot), at(1, 1, top), at(1, -1, top));
    face(x.clone().negate(), at(-1, 1, foot), at(-1, -1, foot), at(-1, -1, top), at(-1, 1, top));
  };
  let [lat, lon] = [0, 0];
  for (let i = 0; i < count; i++) {
    if (i % 26 === 0) { lat = Math.asin(random() * 1.9 - 0.95); lon = random() * Math.PI * 2; }
    const a = lat + (random() - 0.5) * 0.16;
    if (Math.abs(a) < TRENCH + 0.012) continue;
    block(a, lon + ((random() - 0.5) * 0.22) / Math.max(0.3, Math.cos(lat)), 0.995, 1.0015 + random() ** 3 * 0.011, 0.0015 + random() ** 3 * 0.017, 0.0015 + random() ** 3 * 0.012);
  }
  for (let i = 0; i < 900; i++) {
    const a = random() * Math.PI * 2;
    if (i % 3) block((random() < 0.5 ? -1 : 1) * (TRENCH + 0.005), a, 0.99, 1.002 + random() * 0.005, 0.004 + random() * 0.012, 0.003);
    else block((random() - 0.5) * 0.024, a, 0.955, FLOOR + 0.003 + random() * 0.014, 0.004 + random() * 0.02, 0.002 + random() * 0.004);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

/** The hollow, facing +y with its edge at height cos(HOLLOW): stepped rings down to the middle. Its uv: how far out, and round. */
export function hollow(): BufferGeometry {
  const [R, top] = [Math.sin(HOLLOW), Math.cos(HOLLOW)];
  const line: Vector2[] = [new Vector2(0.0001, top - 0.13)];
  for (const [t, step] of [[0.16, 0], [0.2, 0.006], [0.46, 0], [0.49, 0.005], [0.74, 0], [0.77, 0.005], [0.97, 0], [1, 0]]) line.push(new Vector2(R * t, top - 0.13 * (1 - t * t) - step));
  const g = new LatheGeometry(line, 128);
  const p = g.getAttribute('position') as BufferAttribute;
  const uv = g.getAttribute('uv') as BufferAttribute;
  for (let i = 0; i < p.count; i++) uv.setXY(i, Math.hypot(p.getX(i), p.getZ(i)) / R, uv.getX(i));
  return g;
}
export const rim = (): BufferGeometry => new TorusGeometry(Math.sin(HOLLOW), 0.007, 10, 128);
export const RIM_AT = Math.cos(HOLLOW);

const PLATES = /* glsl */ `
varying vec3 vSt; varying vec2 vRnd;
float h_(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
// one size of plates: brightness, closeness to a seam, a number of its own
vec3 plates_(vec2 q, float n, float s) {
  float row = floor(q.y * n);
  float m = max(4.0, floor(6.2832 * cos((row + 0.5) / n) * n * 0.6));
  float u = q.x / 6.2832 * m + (n < 50.0 ? h_(vec3(row, n, s)) : 0.0); // the small ones stand in line, or they look like bricks
  vec2 f = vec2(fract(u), fract(q.y * n));
  vec2 w = vec2(fwidth(q.x) / 6.2832 * m, fwidth(q.y) * n);
  w.x = min(w.x, 0.5);
  vec2 e = min(f, 1.0 - f) * vec2(1.7, 1.0);
  float seam = 1.0 - smoothstep(0.0, 1.0, min(e.x / (0.035 + w.x * 1.7), e.y / (0.035 + w.y)));
  float keep = 1.0 - smoothstep(0.15, 0.6, max(w.x, w.y));
  return vec3((h_(vec3(floor(u), row, s + 3.0)) - 0.5) * keep, seam * keep, h_(vec3(floor(u), row, s + 7.0)));
}`;

/** Grey plating in four sizes, with lit windows; `bowl` for the hollow. */
export function platingMaterial(sky: Texture | null, bowl = false): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color: new Color(bowl ? 0x85898f : 0x8d9197), metalness: 0.35, roughness: 0.62, envMap: sky, envMapIntensity: 0.5, side: bowl ? DoubleSide : 0 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSt; varying vec2 vRnd;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSt = position; vRnd = uv;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${PLATES}`)
      .replace('#include <map_fragment>', bowl ? /* glsl */ `
        float a_ = vRnd.y * 24.0, w_ = fwidth(a_);
        float spoke = 1.0 - smoothstep(0.0, 1.0, min(fract(a_), 1.0 - fract(a_)) / (0.03 / max(vRnd.x, 0.1) + min(w_, 0.5)));
        float ring_ = vRnd.x * 11.0;
        spoke = max(spoke * step(0.16, vRnd.x), 1.0 - smoothstep(0.0, 1.0, min(fract(ring_), 1.0 - fract(ring_)) / (0.04 + fwidth(ring_))));
        float tone_ = h_(vec3(floor(a_), floor(ring_), 5.0)) - 0.5;
        diffuseColor.rgb *= (1.0 + tone_ * 0.22) * (1.0 - 0.45 * spoke) * mix(0.72, 1.0, vRnd.x);
        float lit_ = 0.0;` : /* glsl */ `
        vec3 d_ = normalize(vSt);
        float r_ = length(vSt);
        // longitude jumps where it starts again: measure from the other side there
        float lon_ = atan(d_.x, d_.z), other_ = atan(-d_.x, -d_.z) + 3.14159265;
        if (fwidth(other_) < fwidth(lon_) || lon_ < 0.0) lon_ = other_;
        vec2 q_ = vec2(lon_, asin(clamp(d_.y, -1.0, 1.0)));
        vec3 a_ = plates_(q_, 9.0, 1.0), b_ = plates_(q_, 31.0, 2.0), c_ = plates_(q_, 83.0, 3.0), e_ = plates_(q_, 330.0, 4.0);
        float fine_ = step(0.45, b_.z);
        float trench_ = (1.0 - smoothstep(0.018, 0.022, abs(q_.y))) * step(r_, 0.999);
        diffuseColor.rgb *= 1.0 + a_.x * 0.16 + b_.x * 0.26 + c_.x * 0.3 * fine_ + e_.x * 0.22 * step(0.4, fract(c_.z * 7.0));
        diffuseColor.rgb *= (1.0 - 0.34 * a_.y) * (1.0 - 0.2 * b_.y) * (1.0 - 0.2 * c_.y * fine_) * (1.0 - 0.14 * e_.y * step(0.7, c_.z)) * (1.0 - 0.45 * trench_);
        float near_ = 1.0 - smoothstep(0.25, 0.9, fwidth(q_.y) * 330.0);
        float lit_ = step(mix(0.988, 0.9, trench_), e_.z) * step(0.3, h_(vec3(floor(q_ * 14.0), 9.0))) * step(0.45, fract(q_.y * 330.0)) * step(fract(q_.y * 330.0), 0.8) * (1.0 - e_.y) * mix(0.6, 1.0, near_);`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.86, 0.6) * lit_ * 0.65;');
  };
  m.customProgramCacheKey = () => (bowl ? 'station-bowl' : 'station');
  return m;
}
