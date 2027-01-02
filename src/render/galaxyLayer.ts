import { ANDROMEDA } from '../gen/andromeda';
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, DataArrayTexture, Group, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, LinearMipmapLinearFilter, Mesh, NormalBlending, Points, ShaderMaterial, Texture, Vector2, Vector3, Vector4, type PerspectiveCamera, type Ray,
} from 'three';
import { GALACTIC_CENTER_SCENE } from '../core/coords';
import type { DecodedStars } from '../data/decode';
import { KINDS, type Galaxy } from '../data/galaxies';
import { hashString, mulberry32 } from '../gen/rng';
import { loadPicture, placesIn, REACH, type Shape } from '../data/shapes';

/** Other galaxies. Their place, size, tilt, kind and brightness are real; so are the shapes of about 50 famous ones,
 *  which come from pictures (pipeline/shapes.py). The arms and clouds of the others and all single stars are invented. */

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
attribute float iTile; // its picture on the sheet; -1: none; below that: something of its own, see FEATURES
attribute vec3 iRight; // where the picture's right side points
uniform vec2 uTan;     // half the view, as tangents
uniform float uRows;
uniform float uDim;
uniform float uFloor; // light of the very smallest
uniform float uHome;   // how much of our own galaxy is drawn here
uniform vec2 uLeave;   // the one you are in (by its picture), and how much of it is drawn otherwise
varying vec3 vRay;
flat varying vec3 vMid;
flat varying vec3 vPole;
flat varying vec4 vShape;
flat varying float vGain;
flat varying float vPx;
flat varying float vTile;
flat varying vec3 vRight;
void main() {
  vTile = iTile;
  vRight = mat3(viewMatrix) * iRight;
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
  if (abs(iTile - uLeave.x) < 0.5) vGain *= 1.0 - uLeave.y;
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
flat varying float vTile;
flat varying vec3 vRight;
uniform highp sampler2DArray tSheet;
uniform float uSheet;  // 1: there
uniform sampler2D tNear; // the one you visit, in full
uniform float uNear;   // which that is
uniform float uNearIn; // 0..1 as it fades in
${DISC}
/* where the line of sight crosses the plane through the middle, in the galaxy's own directions: x, y in the plane, z how far */
vec3 crossing(vec3 from, vec3 dir, vec3 n, vec3 a) {
  float k = dot(dir, n);
  float t = -dot(from, n) / (abs(k) < 1e-3 ? 1e-3 : k);
  vec3 p = from + dir * t;
  return vec3(dot(p, a), dot(p, cross(n, a)), t);
}
/* light of a thin disc of thickness q along the line of sight; xyz: the nearest place in it, w: the light */
vec4 thin(vec3 from, vec3 dir, float q, float fall) {
  float k = 1.0 / q - 1.0;
  vec3 f = from + vPole * dot(from, vPole) * k;
  vec3 g = dir + vPole * dot(dir, vPole) * k;
  vec3 p = f + g * max(0.0, -dot(f, g) / dot(g, g));
  float b = length(p);
  return vec4(p, exp(-b * fall) * pow(1.0 / (length(g) * q), 0.45) * (1.0 - smoothstep(0.7, 1.05, b)));
}
vec3 feature(vec3 c, float what, vec3 from, vec3 dir, vec3 e1) {
  float mids = max(0.0, dot(vMid, dir));
  if (what > -2.5) {
    // Sombrero: a wide glow, and a dark ring of dust far out in a smooth disc
    vec3 near = from + dir * mids;
    vec3 h = crossing(from, dir, vPole, e1);
    float r = length(h.xy);
    vec3 round2 = near + vPole * dot(near, vPole) * 0.35;
    c = vec3(1.0, 0.84, 0.62) * (1.5 * exp(-length(round2) / 0.09) + 0.5 * exp(-length(round2) / 0.24) + 0.32 * thin(from, dir, 0.07, 2.8).w);
    float phi = atan(h.y, h.x);
    float n = cloudy(vec2(phi * 9.0 + r * 8.0, r * 22.0));
    float ring = smoothstep(0.56, 0.64, r + 0.03 * n) * (1.0 - smoothstep(0.8, 0.9, r + 0.05 * n));
    float inFront = h.z < mids ? 1.0 : 0.3; // the far side only hides what is behind it
    c *= 1.0 - ring * inFront * (0.6 + 0.35 * n);
    c += (vec3(0.5, 0.62, 0.95) * 0.12 * smoothstep(0.45, 0.8, n) + vec3(0.5, 0.32, 0.2) * 0.1) * ring;
  } else if (what > -3.5) {
    // Centaurus A: a round galaxy that swallowed a spiral, whose dust still crosses it
    vec3 near = from + dir * mids;
    float b = length(near);
    c = vec3(1.0, 0.82, 0.58) * (1.2 * exp(-b / 0.07) + 0.75 * exp(-b / 0.22));
    for (int k = 0; k < 3; k++) {
      float tip = 0.22 * float(k - 1);
      // that disc stands upright on the galaxy's long side
      vec3 n = normalize(e1 + 0.25 * cross(vPole, e1) + vPole * tip);
      vec3 a = normalize(vPole - n * dot(vPole, n));
      vec3 h = crossing(from, dir, n, a);
      float r = length(h.xy);
      float s = cloudy(h.xy * 13.0 + float(k) * 9.0);
      float dust = smoothstep(0.05, 0.12, r) * (1.0 - smoothstep(0.24, 0.46, r + 0.16 * s)) * smoothstep(0.24, 0.5, s);
      c *= 1.0 - dust * (h.z < mids ? 0.9 : 0.15);
      c += dust * (vec3(0.5, 0.2, 0.08) * 0.22 + vec3(0.55, 0.72, 1.0) * 0.5 * smoothstep(0.6, 0.78, cloudy(h.xy * 30.0)) + vec3(1.0, 0.25, 0.35) * 0.5 * smoothstep(0.66, 0.8, cloudy(h.xy * 24.0 + 30.0)));
    }
  } else if (what > -4.5) {
    // Cigar: a ragged disc full of new stars, and red gas blown out of its middle both ways
    vec3 h = crossing(from, dir, vPole, e1);
    vec3 near = from + dir * mids;
    float up = dot(near, vPole);
    float out2 = length(near - vPole * up);
    float n = cloudy(vec2(dot(near, e1) * 16.0, up * 7.0));
    float n2 = cloudy(vec2(dot(near, e1) * 34.0 + 9.0, up * 12.0 - 4.0));
    float cone = 0.07 + 0.42 * abs(up);
    float plume = exp(-out2 * out2 / (cone * cone)) * exp(-abs(up) * 4.6) * smoothstep(0.02, 0.1, abs(up));
    vec4 d = thin(from, dir, 0.09, 3.0);
    float patchy = cloudy(vec2(dot(d.xyz, e1), dot(d.xyz, cross(vPole, e1))) * 11.0 + 4.0);
    c = mix(vec3(1.0, 0.86, 0.7), vec3(0.74, 0.82, 1.0), smoothstep(0.0, 0.5, length(d.xyz))) * d.w * (0.3 + 1.3 * smoothstep(0.3, 0.7, patchy));
    c *= 1.0 - 0.8 * smoothstep(0.5, 0.64, n) * exp(-out2 * 4.0);
    c += vec3(1.0, 0.2, 0.16) * plume * (0.25 + 2.2 * smoothstep(0.42, 0.72, n) * (0.4 + n2));
  } else {
    // Messier 87: a jet from its black hole
    vec3 way = normalize(e1 + vPole * 0.3);
    vec3 w = cross(dir, way);
    float apart = abs(dot(from, w)) / max(1e-4, length(w)); // between the line of sight and the jet
    vec3 near = from + dir * mids;
    float along = dot(near, way) / max(0.05, 1.0 - dot(dir, way) * dot(dir, way));
    float knots = 0.45 + 0.9 * smoothstep(0.4, 0.75, noise(vec2(along * 90.0, 3.0)));
    float thin = 0.0022 + 0.02 * max(0.0, along);
    c += vec3(0.55, 0.75, 1.0) * 1.5 * knots * exp(-apart * apart / (thin * thin)) * smoothstep(0.0, 0.015, along) * (1.0 - smoothstep(0.1, 0.17, along));
  }
  return c;
}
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
  bool real = vTile > -0.5 && uSheet > 0.5;
  float edge = 1.0 - smoothstep(real ? 0.95 : 0.62, 1.12, b);
  if (edge <= 0.0) discard;
  // the view turns, the galaxy doesn't
  vec3 e1 = mat3(viewMatrix) * vec3(1.0, 0.0, 0.0);
  e1 -= vPole * dot(e1, vPole);
  if (dot(e1, e1) < 0.05) { e1 = mat3(viewMatrix) * vec3(0.0, 0.0, 1.0); e1 -= vPole * dot(e1, vPole); }
  e1 = normalize(dot(vRight, vRight) > 0.5 ? vRight : e1);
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
  if (real) {
    vec2 at2 = uv / ${(2 * REACH).toFixed(1)} + 0.5;
    vec2 dx = dFdx(at2);
    vec2 dy = dFdy(at2);
    c = textureGrad(tSheet, vec3(at2, vTile), dx, dy).rgb;
    if (abs(uNear - vTile) < 0.5) c = mix(c, textureGrad(tNear, at2, dx, dy).rgb, uNearIn);
    // back from what a screen shows to light that can be added up
    c = -log(1.0 - min(c, 0.985)) * 0.8 * path;
    // no two quite alike
    c *= mix(vec3(1.06, 1.0, 0.9), vec3(0.92, 1.0, 1.1), fract(seed * 7.7));
    float height = dot(p, vPole);
    if (kind < 3.5) {
      c *= 1.0 - side * 0.8 * exp(-height * height * 90.0) * (0.5 + 0.7 * cloudy(uv * 16.0)) * (1.0 - smoothstep(0.6, 0.9, r));
      float ball = mix(0.012, 0.0026, late);
      c += vec3(1.0, 0.84, 0.6) * 0.8 * exp(-sqrt(mid / ball) * 1.35) * (0.25 + side * (0.75 - 0.6 * exp(-height * height * 90.0)));
    }
  } else if (kind > 2.5 && kind < 3.5) {
    // elliptical
    c = old * (0.95 * exp(-3.4 * (pow(b / 0.12, 0.42) - 1.0) - 1.2) + 0.12 * exp(-b * 4.0));
  } else if (kind > 3.5) {
    // no clear shape: patches
    vec2 s = uv * 3.4 + seed * 60.0;
    float n = cloudy(s);
    float n2 = cloudy(s * 2.3 + 11.0);
    // most have a thick bar that doesn't sit quite in the middle
    float lean = seed * 20.0;
    vec2 l = mat2(cos(lean), -sin(lean), sin(lean), cos(lean)) * uv - vec2(0.06, 0.04);
    float body = (1.5 * exp(-b * 3.2) + 0.9 * exp(-l.x * l.x * 9.0 - l.y * l.y * 90.0)) * path;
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
  if (vTile < -1.5) c = feature(c, vTile, from, dir, e1);
  c *= edge * vGain;
  // the middle keeps its colour instead of going white
  float most = max(max(c.r, c.g), max(c.b, 1e-4));
  c = mix(1.0 - exp(-c * 1.25), c * (1.0 - exp(-most * 1.25)) / most, 0.6);
  c *= 1.0 - 0.3 * max(c.r, max(c.g, c.b)); // a bright middle shows its shape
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
uniform float uReal; // 1: 'position' holds places on the real picture, and their colour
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
  if (uReal > 0.5) {
    float r = length(position.xy);
    float h = sign(rnd.z - 0.5) * -log(1.0 - abs(rnd.z * 2.0 - 1.0) * 0.99) * (kind > 3.5 ? 0.05 : 0.01);
    h += (1.0 - smoothstep(0.0, 0.16, r)) * (rnd.w - 0.5) * min(0.12, 1.5 * r);
    p = vec3(position.x, h, position.y);
  } else if (kind > 2.5 && kind < 3.5) {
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
  if (uReal > 0.5) {
    // blue where the picture is blue, with some of everything everywhere
    float blue = clamp(position.z + (more.y - 0.5) * 0.7, 0.0, 1.0);
    tint = mix(vec3(1.0, 0.62, 0.32), vec3(1.0, 0.9, 0.7), smoothstep(0.0, 0.45, blue));
    tint = mix(tint, vec3(0.5, 0.72, 1.0), smoothstep(0.45, 0.8, blue));
    if (blue > 0.75 && more.y > 0.93) tint = vec3(1.0, 0.34, 0.5);
  }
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
uniform vec4 uBefore;    // the galaxy you are close to: its middle as the camera sees it, and its radius
uniform vec3 uBeforePole;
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
  // its disc hides most of what is behind it
  if (uBefore.w > 0.0) {
    vec3 dir = normalize(mv.xyz);
    float k = dot(dir, uBeforePole);
    float t = dot(uBefore.xyz, uBeforePole) / (abs(k) < 1e-3 ? 1e-3 : k);
    if (t > 0.0) a *= mix(0.1, 1.0, smoothstep(0.55, 1.05, length(dir * t - uBefore.xyz) / uBefore.w));
  }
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
  /** 0..1 as it fades in, if it came late; and pictures it is drawn in unseen, to have it on the graphics card in time */
  private cosmosIn = 0;
  private cosmosWarm = 3;
  private readonly cosmosLook = new ShaderMaterial({ vertexShader: COSMOS_V, fragmentShader: POINT_F, uniforms: { uShow: { value: 0 }, uPixelRatio: { value: 1 }, uBefore: { value: new Vector4() }, uBeforePole: { value: new Vector3() } }, ...additive,
    // laid over each other instead of added up: where they crowd, their colours mix and don't burn out to white
    blending: NormalBlending });
  private density = 1;
  /** the galaxy nearest the camera, counted in its own radii */
  nearest: Galaxy;
  /** distance to its centre, pc */
  nearestPc = 0;
  private readonly at: Float64Array;
  /** pc, as drawn */
  private readonly radius: Float64Array;
  private readonly tiles: Float32Array;
  private readonly andromeda: number;
  private quad!: InstancedBufferGeometry;
  private shapes: { all: Shape[]; of: Map<Galaxy, number> } | null = null;
  /** the picture in tNear, or on its way there */
  private wanted = -1;

  constructor(readonly all: readonly Galaxy[], pixelRatio = 1) {
    this.nearest = all[0];
    this.at = Float64Array.from(all.flatMap((g) => g.pos));
    const n = all.length;
    this.radius = Float64Array.from(all, (g) => g.radiusPc);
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
    const right = new Float32Array(n * 3);
    // M82 leans more than its ragged outline says: published measurements give about 80 degrees
    const cigar = all.findIndex((g) => g.id === 'cigar-galaxy');
    if (cigar > 0) {
      const g = all[cigar];
      const out = new Vector3(...g.pos).normalize();
      const p = new Vector3(...g.pole);
      p.addScaledVector(out, -p.dot(out)).normalize().multiplyScalar(0.985).addScaledVector(out, -0.17);
      g.pole = [p.x, p.y, p.z];
      pole.set(g.pole, cigar * 3);
    }
    this.tiles = new Float32Array(n).fill(-1);
    this.andromeda = all.findIndex((g) => g.id === ANDROMEDA);
    all.forEach((g, i) => {
      this.tiles[i] = FEATURES[g.id] ?? -1;
      if (this.tiles[i] < -1) g.shape = 'model';
      // these are turned as we see them: this way runs along the sky
      if (this.tiles[i] < -1) right.set(new Vector3(...g.pole).cross(new Vector3(...g.pos)).normalize().toArray(), i * 3);
    });
    const quad = (this.quad = new InstancedBufferGeometry());
    quad.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    quad.setAttribute('iPos', new InstancedBufferAttribute(pos, 3));
    quad.setAttribute('iPole', new InstancedBufferAttribute(pole, 3));
    quad.setAttribute('iShape', new InstancedBufferAttribute(shape, 4));
    quad.setAttribute('iLight', new InstancedBufferAttribute(light, 1));
    quad.setAttribute('iTile', new InstancedBufferAttribute(this.tiles, 1));
    quad.setAttribute('iRight', new InstancedBufferAttribute(right, 3));
    quad.instanceCount = n;
    this.discs = new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { uTan: { value: new Vector2(1, 1) }, uRows: { value: 720 }, uDim: { value: 1 }, uFloor: { value: 0 }, uHome: { value: 0 }, uLeave: { value: new Vector2(-9, 0) }, tSheet: { value: null }, uSheet: { value: 0 }, tNear: { value: null }, uNear: { value: -1 }, uNearIn: { value: 0 } }, ...additive });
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
      uniforms: { uShape: { value: [1, 1, 0, 0] }, uE1: { value: new Vector3() }, uE2: { value: new Vector3() }, uPole: { value: new Vector3() }, uShow: { value: 0 }, uReal: { value: 0 }, uPixelRatio: { value: pixelRatio } },
      ...additive,
      blending: NormalBlending,
    });
    this.cloud = points(geometry, this.cloudLook);
    this.cloud.visible = false;
    this.group.add(discs, this.cloud);
    this.setPixelRatio(pixelRatio);
  }

  /** The real shapes of the famous ones. */
  setShapes(shapes: Shape[], sheet: HTMLImageElement): void {
    const size = SHEET_TILE;
    const across = sheet.width / size;
    const c = document.createElement('canvas');
    [c.width, c.height] = [sheet.width, sheet.height];
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(sheet, 0, 0);
    const data = new Uint8Array(size * size * 4 * shapes.length);
    shapes.forEach((_, i) => {
      const d = g.getImageData((i % across) * size, Math.floor(i / across) * size, size, size).data;
      // the first row of a texture is the bottom one
      for (let y = 0; y < size; y++) data.set(d.subarray(y * size * 4, (y + 1) * size * 4), (i * size + size - 1 - y) * size * 4);
    });
    const t = new DataArrayTexture(data, size, size, shapes.length);
    t.minFilter = LinearMipmapLinearFilter;
    t.magFilter = LinearFilter;
    t.generateMipmaps = true;
    t.needsUpdate = true;
    this.discs.uniforms.tSheet.value = t;
    this.discs.uniforms.uSheet.value = 1;
    this.useShapes(shapes);
  }

  /** Turn the galaxies the way their pictures say. */
  useShapes(shapes: Shape[]): void {
    const by = new Map(this.all.flatMap((g, i) => [g.name, ...g.alt].map((n) => [n, i] as const)));
    this.shapes = { all: shapes, of: new Map() };
    const a = this.quad.attributes;
    shapes.forEach((s, k) => {
      const i = by.get(s.name);
      if (i === undefined) return;
      const g = this.all[i];
      this.shapes!.of.set(g, k);
      g.shape = 'picture';
      this.radius[i] *= s.wide;
      const pole = new Vector3(...s.right).cross(new Vector3(...s.up));
      g.pole = [pole.x, pole.y, pole.z];
      this.tiles[i] = k;
      (a.iPole.array as Float32Array).set(g.pole, i * 3);
      (a.iRight.array as Float32Array).set(s.right, i * 3);
      (a.iShape.array as Float32Array)[i * 4] = this.radius[i];
    });
    // the rest take after one of the same kind, turned and mirrored as it comes
    const usable = shapes.flatMap((s, k) => {
      const i = by.get(s.name);
      if (i === undefined || ODD.has(s.file)) return [];
      const g = this.all[i];
      const lean = Math.abs(new Vector3(...g.pole).dot(new Vector3(...g.pos).normalize()));
      return g.kind === 'irregular' || lean > 0.56 ? [{ k, kind: g.kind, look: look(g) }] : [];
    });
    for (let i = 1; i < this.all.length; i++) {
      const g = this.all[i];
      if (this.tiles[i] !== -1 || g.kind === 'elliptical' || g.kind === 'lenticular') continue;
      const alike = usable.filter((t) => t.kind === g.kind).sort((x, y) => Math.abs(x.look - look(g)) - Math.abs(y.look - look(g))).slice(0, 7);
      if (!alike.length) continue;
      const h = hashString(g.id);
      const { k } = alike[h % alike.length];
      if (h & 1024) g.pole = [-g.pole[0], -g.pole[1], -g.pole[2]];
      const p = new Vector3(...g.pole).normalize();
      const right = new Vector3(Math.abs(p.x) < 0.7 ? 1 : 0, Math.abs(p.x) < 0.7 ? 0 : 1, 0).cross(p).normalize().applyAxisAngle(p, h / 1000);
      this.shapes.of.set(g, k);
      g.shape = 'borrowed';
      this.tiles[i] = k;
      (a.iPole.array as Float32Array).set(g.pole, i * 3);
      (a.iRight.array as Float32Array).set(right.toArray(), i * 3);
    }
    // the other half of the Antennae is in the same picture
    const other = by.get('NGC 4039');
    if (other !== undefined) (a.iLight.array as Float32Array)[other] = 0;
    for (const n of ['iPole', 'iRight', 'iShape', 'iTile', 'iLight']) a[n].needsUpdate = true;
  }

  /** The full picture of the galaxy you are coming to. */
  private fetchNear(k: number): void {
    this.wanted = k;
    const u = this.discs.uniforms;
    const c = this.cloudLook.uniforms;
    u.uNear.value = -1;
    c.uReal.value = 0;
    if (k < 0) return;
    loadPicture(this.shapes!.all[k].file).then((img) => {
      if (this.wanted !== k) return;
      (u.tNear.value as Texture | null)?.dispose();
      const t = new Texture(img);
      t.minFilter = LinearMipmapLinearFilter;
      t.anisotropy = 4;
      t.needsUpdate = true;
      u.tNear.value = t;
      u.uNear.value = k;
      u.uNearIn.value = 0;
      const at = this.cloud.geometry.attributes.position as BufferAttribute;
      placesIn(img, at.array as Float32Array);
      at.needsUpdate = true;
      c.uReal.value = 1;
    }).catch((err) => console.error('a galaxy picture failed to load', err));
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

  /** 0..1: how far inside Andromeda the view is. Its picture gives way, and the galaxies behind it step back as they do
   *  at home. */
  inside = 0;
  /** 0..1: how far into its disc */
  deep = 0;

  /** Galaxies drawn as such or as points. */
  get shownCount(): number {
    return this.all.length + (this.cosmos ? Math.round(this.cosmos.geometry.attributes.position.count * this.density) : 0);
  }

  /** `rows`: height of the picture in pixels of the page. */
  update(camera: PerspectiveCamera, rows: number): void {
    const { x, y, z } = camera.position;
    const [gx, gy, gz] = GALACTIC_CENTER_SCENE;
    const home = Math.hypot(x - gx, y - gy, z - gz);
    const out = outside(home) * (1 - this.deep);
    const tan = Math.tan((camera.fov * Math.PI) / 360);
    const u = this.discs.uniforms;
    (u.uTan.value as Vector2).set(tan * camera.aspect, tan);
    u.uRows.value = rows;
    // it is there before the stars are gone
    u.uHome.value = smooth(90_000, 200_000, home);
    u.uFloor.value = 0.03 + 0.4 * out * (1 - 0.93 * smooth(2e8, 2.5e9, home));
    // the crowd comes slowly, over ten times the distance
    const crowd = smooth(150_000, 1_800_000, home) * (1 - this.deep);
    if (this.cosmos) {
      this.cosmos.visible = crowd > 0 || this.cosmosWarm-- > 0;
      this.cosmosIn = crowd > 0 ? Math.min(1, this.cosmosIn + 0.012) : 1;
    }

    let best = 0;
    let least = Infinity;
    for (let i = 0; i < this.all.length; i++) {
      const d = Math.hypot(this.at[i * 3] - x, this.at[i * 3 + 1] - y, this.at[i * 3 + 2] - z) / this.radius[i];
      if (d < least) [best, least] = [i, d];
    }
    const g = (this.nearest = this.all[best]);
    this.nearestPc = least * this.radius[best];
    const px = rows / (2 * tan * least);
    const show = best === 0 ? 0 : smooth(60, 380, px);
    (u.uLeave.value as Vector2).set(this.inside ? this.tiles[this.andromeda] : -9, this.inside);
    // the crowd steps back behind a galaxy you are visiting
    this.cosmosLook.uniforms.uShow.value = crowd * this.cosmosIn * (1 - 0.75 * show) * (1 - 0.7 * this.inside);
    u.uDim.value = 0.34 + 0.66 * Math.max(out, show * (1 - this.inside));
    const flat = show && g.kind !== 'elliptical' && g.kind !== 'irregular';
    const middle = new Vector3(...g.pos).applyMatrix4(camera.matrixWorldInverse);
    (this.cosmosLook.uniforms.uBefore.value as Vector4).set(middle.x, middle.y, middle.z, flat ? this.radius[best] : 0);
    (this.cosmosLook.uniforms.uBeforePole.value as Vector3).set(...g.pole).transformDirection(camera.matrixWorldInverse);
    const k = show ? this.shapes?.of.get(g) ?? -1 : -1;
    if (show && k !== this.wanted) this.fetchNear(k);
    u.uNearIn.value = Math.min(1, u.uNearIn.value + 0.03);
    this.cloud.visible = show > 0;
    if (!show) return;
    const c = this.cloudLook.uniforms;
    this.cloud.position.set(...g.pos);
    // stars in front would fill in the dust that these are known for
    c.uShow.value = show * Math.max(0.75, u.uDim.value) * (this.tiles[best] < -1 ? 0.45 : 1);
    c.uShape.value = [this.radius[best], thickness(g), look(g), seedOf(g)];
    const p = (c.uPole.value as Vector3).set(...g.pole).normalize();
    // as in the disc's shader
    const e1 = (c.uE1.value as Vector3).set(1, 0, 0).addScaledVector(p, -p.x);
    if (k >= 0) e1.fromArray(this.quad.attributes.iRight.array, best * 3);
    else if (e1.lengthSq() < 0.05) e1.set(0, 0, 1).addScaledVector(p, -p.z);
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

/** Those with something of their own to show: a ring of dust, a crossing band of dust, gas blown out both ways, a jet. */
const FEATURES: Record<string, number> = { 'sombrero-galaxy': -2, 'centaurus-a': -3, 'cigar-galaxy': -4, 'messier-87': -5 };
/** They reach far above their discs. */
const ROUND: Record<string, number> = { 'sombrero-galaxy': 0.6, 'centaurus-a': 0.75, 'cigar-galaxy': 0.8 };
/** Pictures that fit no other galaxy: with a companion, a strange shape, or traces of the telescope. */
const ODD = new Set(['NGC4038', 'NGC5194', 'NGC1068', 'NGC0224', 'NGC6822', 'IC0010', 'ESO056-115']);
/** Pixels to a side of each picture on the sheet. */
const SHEET_TILE = 256;

/** Axis ratio of the galaxy itself; a disc is thin however it is turned to us. */
const thickness = (g: Galaxy): number => ROUND[g.id] ?? (g.kind === 'elliptical' ? Math.max(0.35, g.q) : g.kind === 'irregular' ? 0.35 : g.kind === 'lenticular' ? 0.2 : 0.11);
/** Its kind, and as a fraction how late: 0 for a big middle and faint tight arms (Sa), 0.4 for a small one and open arms (Sd). */
export function look(g: Galaxy): number {
  const t = 'abcdm'.indexOf(/S[AB]*\(?[rs]*\)?([a-dm])/.exec(g.hubble)?.[1] ?? 'c');
  return KINDS.indexOf(g.kind) + (g.kind === 'spiral' || g.kind === 'barred' ? Math.min(3, t) * 0.13 : 0);
}
const seedOf = (g: Galaxy): number => 0.02 + (hashString(g.id) % 1000) / 1030;

/** Where "Fly here" stops, pc from the middle. */
export const galaxyArrival = (g: Galaxy): number => g.radiusPc * 2.3;
