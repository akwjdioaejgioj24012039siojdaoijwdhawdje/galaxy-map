import type { BufferGeometry } from 'three';
import type { RGB } from '../data/ground';
import { BLADE, BOX, DARK, Hull, ROUND, STEEL, THIN, slice, type Slice } from './shipHull';
import { HEAD_F, HEAD_V, LIT, SHADOW_F } from './surfaceShaders';
import { METAL, PAINT, PBR } from './shipShaders';

/** Airliners in three sizes, to scale, in metres; the nose points to -z. The shapes are of no one maker; paint is invented, tails keep close to an airline's own colour. */

/** More kinds of surface than the ships have: the body with its windows (aColor: length, radius), the tail in the airline's colour, and engines. */
export const [BODY_SKIN, TAIL, FAN] = [20, 21, 22];

interface Shape {
  long: number;
  r: number;
  span: number;
  /** wing at the body: where its front is, share of the length, and how deep it is, m */
  wing: number;
  deep: number;
  tip: number;
  sweep: number;
  engine: { x: number; r: number; long: number; /** before the wing's front, m */ ahead: number };
  prop?: boolean;
}
export const SHAPES: readonly Shape[] = [
  { long: 27.2, r: 1.43, span: 27, wing: 0.38, deep: 2.9, tip: 1.6, sweep: 0.03, engine: { x: 4.05, r: 0.55, long: 4.6, ahead: 2.4 }, prop: true },
  { long: 38.5, r: 2.02, span: 35.2, wing: 0.33, deep: 6.9, tip: 1.5, sweep: 0.5, engine: { x: 5.75, r: 1.12, long: 4.4, ahead: 3.4 } },
  { long: 66.5, r: 3.05, span: 64.4, wing: 0.33, deep: 12.6, tip: 2.2, sweep: 0.62, engine: { x: 9.8, r: 1.92, long: 7, ahead: 5.2 } },
];
const GREY: RGB = [0.5, 0.52, 0.55];

export function airliner(s: Shape): BufferGeometry {
  const h = new Hull();
  const { r, long } = s;
  const nose = -long / 2;
  const at = (m: number, k: number, up = 0): Slice => slice(nose + m, 0, up * r, k * r, k * r);
  const back = 7.2 * r;
  h.loft('z', ROUND, [at(0, 0.04, -0.2), at(0.12 * r, 0.26, -0.18), at(0.5 * r, 0.52, -0.13), at(1.1 * r, 0.75, -0.08), at(1.9 * r, 0.92, -0.03), at(3 * r, 1), at(3.6 * r, 1), at(long - back, 1), at(long - back * 0.8, 0.985, 0.012), at(long - back * 0.55, 0.84, 0.13), at(long - back * 0.3, 0.58, 0.32), at(long - back * 0.1, 0.32, 0.5), at(long, 0.12, 0.6)], [long, r, 0], BODY_SKIN, { smooth: 4 });
  // a fairing where the wings go through
  const front = nose + long * s.wing;
  const high = s.prop ? 1.02 * r : -0.55 * r;
  h.loft('z', ROUND, [slice(front - 0.6 * r, 0, high * 0.9, 0.5 * r, 0.1 * r), slice(front + s.deep * 0.25, 0, high * 0.94, 0.98 * r, 0.52 * r), slice(front + s.deep * 0.9, 0, high * 0.94, 0.98 * r, 0.52 * r), slice(front + s.deep * 1.35, 0, high * 0.9, 0.45 * r, 0.1 * r)], [0.76, 0.77, 0.79], PAINT, { smooth: 3 });
  const half = s.span / 2;
  const kink = half * 0.36;
  const lift = (x: number): number => high + (s.prop ? 0 : x * 0.095 + 0.012 * (x * x) / half);
  const lead = (x: number): number => front + x * s.sweep;
  const depth = (x: number): number => (x < kink ? s.deep + ((s.deep * (s.prop ? 0.98 : 0.58) - s.deep) * x) / kink : s.deep * (s.prop ? 0.98 : 0.58) + ((s.tip - s.deep * (s.prop ? 0.98 : 0.58)) * (x - kink)) / (half - kink));
  const cut = (x: number, side: number, thick = 0.058): Slice => slice(side * x, lead(x) + depth(x) / 2, lift(x), depth(x) / 2, Math.max(0.05, depth(x) * thick));
  for (const side of [-1, 1]) {
    h.loft('x', BLADE, [cut(0.3 * r, side, 0.07), cut(kink, side), cut(half * 0.7, side, 0.052), cut(half, side, 0.045)], [0.62, 0.64, 0.67]);
    // the light front edge of the wing
    h.loft('x', THIN, [1.1 * r, kink, half * 0.98].map((x) => slice(side * x, lead(x) + 0.05 * depth(x), lift(x), 0.055 * depth(x), 0.03 * depth(x) + 0.02)), [0.78, 0.79, 0.8], METAL, { plain: true });
    if (!s.prop) {
      // wing tips turned up
      const t = s.tip;
      h.loft('y', BLADE, [slice(lift(half) - 0.03, lead(half) + t * 0.55, side * (half - 0.02), t * 0.45, 0.07), slice(lift(half) + t * 0.5, lead(half) + t * 0.85, side * (half + 0.16 * t), t * 0.36, 0.06), slice(lift(half) + t * 1.35, lead(half) + t * 1.35, side * (half + 0.36 * t), t * 0.18, 0.035)], [1, 1, 1], TAIL);
      // fairings of the flaps
      for (const x of [half * 0.3, half * 0.46, half * 0.62]) {
        const end = lead(x) + depth(x);
        h.loft('z', THIN, [slice(end - depth(x) * 0.42, side * x, lift(x) - depth(x) * 0.05, 0.02, 0.02), slice(end - depth(x) * 0.15, side * x, lift(x) - depth(x) * 0.075, 0.05 * r + 0.08, 0.13 * r), slice(end + depth(x) * 0.16, side * x, lift(x) - depth(x) * 0.02, 0.02, 0.03)], [0.66, 0.67, 0.7], PAINT, { smooth: 2 });
      }
    }
    // engines
    const e = s.engine;
    const x = side * e.x;
    const z = lead(e.x) - e.ahead;
    const y = s.prop ? lift(e.x) - 0.15 : lift(e.x) - e.r * 1.16;
    const ring = (m: number, k: number, down = 0): Slice => slice(z + m, x, y + down, e.r * k, e.r * k);
    if (s.prop) {
      h.loft('z', ROUND, [ring(0, 0.5), ring(0.5, 0.86), ring(1.4, 1, -0.05), ring(3, 0.92), ring(e.long, 0.3, 0.2)], [1, 1, 1], FAN, { smooth: 3 });
      h.loft('z', THIN, [ring(-0.62, 0.04), ring(-0.35, 0.26), ring(0.02, 0.42)], STEEL, METAL);
      // the blades as a blur
      h.loft('z', ROUND, [slice(z - 0.24, x, y, 1.96, 1.96), slice(z - 0.2, x, y, 1.96, 1.96)], [0.12, 0.12, 0.13], FAN + 1, { plain: true });
    } else {
      h.loft('z', ROUND, [ring(0.14, 0.9), ring(0.02, 0.94), ring(0, 1), ring(0.1, 1.05)], [0.75, 0.76, 0.78], METAL, { open: true });
      h.loft('z', ROUND, [ring(0.08, 1.05), ring(e.long * 0.3, 1.13), ring(e.long * 0.6, 1.06), ring(e.long * 0.74, 0.9)], [1, 1, 1], FAN, { open: true, smooth: 3 });
      h.loft('z', ROUND, [ring(0.1, 0.92), ring(e.long * 0.2, 0.86), ring(e.long * 0.2, 0.02)], DARK, PAINT, { open: true, inside: true });
      h.loft('z', THIN, [ring(e.long * 0.05, 0.02), ring(e.long * 0.14, 0.2), ring(e.long * 0.2, 0.3)], STEEL, METAL);
      h.loft('z', ROUND, [ring(e.long * 0.72, 0.9), ring(e.long * 0.72, 0.6), ring(e.long * 0.9, 0.5)], STEEL, METAL, { open: true });
      h.loft('z', THIN, [ring(e.long * 0.7, 0.46), ring(e.long * 0.92, 0.34), ring(e.long * 1.06, 0.06)], DARK, METAL);
      h.loft('z', BOX, [slice(z + e.long * 0.28, x, y + e.r * 1.1, 0.09 * e.r, 0.1 * e.r), slice(z + e.long * 0.95, x, y + e.r * 1.08, 0.12 * e.r, 0.34 * e.r), slice(z + e.long * 1.35, x, y + e.r * 1.15, 0.05 * e.r, 0.1 * e.r)], GREY, PAINT, { plain: true });
    }
  }
  // tail
  const fin = s.prop ? 4.6 : 2.95 * r;
  const fz = nose + long - 3.5 * r;
  h.loft('y', BLADE, [slice(0.5 * r, fz + 1.2 * r, 0, 1.75 * r, 0.13 * r), slice(0.95 * r, fz + 1.35 * r, 0, 1.42 * r, 0.1 * r), slice(0.95 * r + fin * 0.5, fz + 2.15 * r, 0, 1.05 * r, 0.075 * r), slice(0.95 * r + fin, fz + 3.05 * r, 0, 0.68 * r, 0.05 * r)], [1, 1, 1], TAIL);
  const wide = s.prop ? 3.8 : half * 0.36;
  const [ty, tz] = s.prop ? [0.95 * r + fin - 0.05, fz + 2.5 * r] : [0.42 * r, fz + 1.5 * r];
  for (const side of [-1, 1]) h.loft('x', BLADE, [slice(side * 0.1, tz + 0.9 * r, ty, 0.95 * r, 0.085 * r), slice(side * wide, tz + 0.9 * r + wide * (s.prop ? 0.12 : 0.62), ty + (s.prop ? 0 : wide * 0.1), 0.42 * r, 0.035 * r)], [0.72, 0.73, 0.75]);
  return h.build([[[0, 0, nose + 2 * r], [0, 0, nose + long - 6 * r], r]]);
}
/** Where the lights are: left wing, right wing, and the two that flash, over and under the body. */
export const lightsOf = (s: Shape): readonly (readonly [number, number, number])[] => {
  const half = s.span / 2;
  const high = s.prop ? 1.02 * s.r : -0.55 * s.r;
  const y = high + (s.prop ? 0 : half * 0.095 + 0.012 * half);
  const z = -s.long / 2 + s.long * s.wing + half * s.sweep;
  return [[-half, y, z], [half, y, z], [0, 1.05 * s.r, 0], [0, -1.05 * s.r, 1]];
};

export const PLANE_V = /* glsl */ `
${HEAD_V}
attribute vec4 aColor;
attribute float aOpen;
attribute vec4 aTail; // the airline's colour, and a number of its own
varying float vOpen;
varying vec3 vP, vN, vO, vNo;
varying vec4 vColor, vTail;
void main() {
  vec4 w = instanceMatrix * vec4(position, 1.0);
  vP = w.xyz;
  vO = position;
  vNo = normal;
  vN = normalize(mat3(instanceMatrix) * normal);
  vColor = aColor;
  vTail = aTail;
  vOpen = aOpen;
  gl_Position = projectionMatrix * viewMatrix * vec4(bent(w.xyz), 1.0);
  #include <logdepthbuf_vertex>
}
`;
export const PLANE_F = /* glsl */ `
${HEAD_F}
${SHADOW_F}
${LIT}
${PBR}
uniform float uTime;
varying float vOpen;
varying vec3 vP, vN, vO, vNo;
varying vec4 vColor, vTail;
float span_(float v, float a, float b, float w) { return smoothstep(a - w, a + w, v) * (1.0 - smoothstep(b - w, b + w, v)); }
void main() {
  aboveWater(vP);
  vec3 v = normalize(uEye - vP);
  vec3 n = normalize(vN);
  float dist = length(vP - uEye);
  float kind = floor(vColor.a + 0.5);
  float px = max(length(fwidth(vO)), 1e-4);
  vec3 col = vColor.rgb;
  float rough = 0.34, metal = 0.0, lamp = 0.0;
  if (kind > 22.5) {
    // propeller: a faint disc with the blades smeared out
    float a = atan(vO.y, abs(vO.x) - 4.05);
    if (fract(gl_FragCoord.x * 0.5 + floor(gl_FragCoord.y) * 0.5) > 0.3 + 0.2 * sin(a * 6.0 + uTime * 40.0)) discard;
  } else if (kind > 21.5) {
    col = vTail.a > 0.5 ? vTail.rgb : vec3(0.86);
  } else if (kind > 20.5) {
    col = vTail.rgb;
    col *= 1.0 - 0.35 * span_(vO.z - vO.y * 0.55, 1e3, 1e4, 0.1);
  } else if (kind > 19.5) {
    float L = vColor.r, r = vColor.g;
    float s = vO.z + 0.5 * L;   // from the nose
    float y = vO.y / r;
    col = mix(vec3(0.6, 0.62, 0.65), vec3(0.9), smoothstep(-0.52 - px / r, -0.46 + px / r, y));
    // the colour of the tail runs on over the back of the body
    float sweep = s - (L - 7.0 * r) - 1.25 * vO.y;
    col = mix(col, vTail.rgb, step(0.34, vTail.a) * smoothstep(-px, px, sweep));
    col = mix(col, vTail.rgb, step(vTail.a, 0.34) * span_(y, 0.02, 0.1, px / r) * smoothstep(1.6 * r, 1.8 * r, s));
    float side = smoothstep(0.35, 0.6, abs(vNo.x));
    // cabin windows, one by one from close by, a soft grey line from afar
    float pitch = 0.53;
    float cell = (fract(s / pitch) - 0.5) * pitch;
    float row = y * r - 0.3 * r;
    float oval = length(vec2(cell / 0.13, row / 0.19)) - 1.0;
    float one = 1.0 - smoothstep(-px * 5.0, px * 5.0, oval);
    float far = smoothstep(0.1, 0.3, px);
    float glass = mix(one, 0.36 * span_(row, -0.19, 0.19, px), far) * side * step(3.4 * r, s) * step(s, L - 6.6 * r);
    // doors
    float door = 0.0;
    for (int i = 0; i < 3; i++) {
      float at = i == 0 ? 2.9 * r : i == 1 ? 0.5 * L - 1.4 * r : L - 6.1 * r;
      vec2 d = abs(vec2(s - at, y * r - 0.12 * r)) - vec2(0.46, 0.95);
      door = max(door, 1.0 - smoothstep(0.02, 0.02 + px, abs(max(d.x, d.y))));
      if (max(d.x, d.y) < 0.0) glass = 0.0;
    }
    col *= 1.0 - 0.5 * door * side * (1.0 - far);
    // windows of the cockpit
    float up = y - 0.14 - 0.1 * (s / r - 0.9);
    float cab = span_(s / r, 0.72 + 0.35 * max(0.0, up), 1.62, px / r) * span_(up, 0.0, 0.3, px / r);
    float posts = smoothstep(0.03, 0.03 + px, abs(abs(vO.x) - 0.38 * r)) * smoothstep(0.02, 0.02 + px, abs(vO.x));
    glass = max(glass, cab * mix(posts, 1.0, smoothstep(0.02, 0.2, px)));
    col = mix(col, vec3(0.03, 0.035, 0.045), glass);
    rough = mix(rough, 0.08, glass);
    lamp = glass * (1.0 - dayLight());
    // where the panels meet
    col *= 1.0 - 0.1 * (1.0 - smoothstep(0.0, 0.015 + px, abs(fract(s / (2.1 * r)) - 0.5) * 2.1 * r)) * (1.0 - smoothstep(0.02, 0.08, px));
  } else if (kind > 2.5) {
    metal = 1.0;
    rough = 0.3;
  }
  gOpen = mix(0.35, 1.0, vOpen);
  float shade = sunlight(vP, max(dist, 90.0 * uSpan));
  float nv = max(dot(n, v), 1e-3);
  vec3 f0 = mix(vec3(0.045), col, metal);
  vec3 f = fresnel(f0, nv, rough);
  vec3 c = col * (1.0 - metal) * light(n, shade) + f * surroundings(reflect(-v, n), rough) * gOpen * mix(0.8, 1.0, metal) + uSunColor * f * min(ggx(n, v, rough), 8.0) * shade * smoothstep(-0.012, 0.035, uSun.y);
  // at night: light from the cabin, lamps that shine on the tail and along the body, and a little moonlight
  float dark = 1.0 - dayLight();
  float tail = step(20.5, kind) * step(kind, 21.5);
  c += vec3(1.0, 0.82, 0.55) * lamp * 1.25 + col * (1.0 - metal) * dark * (vec3(0.07, 0.085, 0.12) * (0.55 + 0.45 * n.y) + vec3(0.62, 0.56, 0.46) * tail * smoothstep(0.0, 6.0, vO.y));
  gl_FragColor = vec4(shoulder(haze(c, vP, dist)), 1.0);
  #include <logdepthbuf_fragment>
}
`;
