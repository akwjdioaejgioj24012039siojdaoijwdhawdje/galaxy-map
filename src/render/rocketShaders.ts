import { PAINTED, PITCH, SKIN } from './saturn';
import { FOIL, METAL } from './shipShaders';

/** Shaders of the ride on a rocket. Near things are in metres; the Earth, its air and its clouds are worked out for every dot of the screen in kilometres, from the pad
 *  up to space, seen from "pad axes": x east, y up, z south, at launch pad 39A. */

export const EARTH_R = 6371;
/** Half widths of the three pictures of the coast, km. */
export const CAPE = [6, 48, 380] as const;
/** Half the width of the square in which tower and pad throw shadows, metres. */
export const SHADE = 190;

const TONE = /* glsl */ `
float sq(float x) { return x * x; }
vec3 film(vec3 c) {
  c = 1.0 - exp(-max(c, 0.0) * 1.05);
  float l = dot(c, vec3(0.3, 0.55, 0.15));
  return clamp(mix(vec3(l), c, 1.12), 0.0, 1.0);
}`;

const SHADOWS = /* glsl */ `
uniform sampler2D uShade;
uniform mat4 uShadeM;      // from pad metres
uniform vec3 uSun;         // pad axes
uniform vec3 uLow, uHigh;  // the rocket, pad metres
// how much sun reaches a place near the pad (pad metres)
float sunAt(vec3 p, float soft) {
  float s = 1.0;
  vec4 q = uShadeM * vec4(p, 1.0);
  vec3 c = q.xyz * 0.5 + 0.5;
  if (c.z < 1.0 && all(greaterThan(c.xy, vec2(0.002))) && all(lessThan(c.xy, vec2(0.998)))) {
    vec2 px = vec2(1.0 / 2048.0) * soft;
    float lit = 0.0;
    for (int i = 0; i < 9; i++) {
      vec2 o = vec2(float(i % 3) - 1.0, float(i / 3) - 1.0);
      lit += step(c.z - 0.0012, texture(uShade, c.xy + o * px).r);
    }
    s = lit / 9.0;
  }
  // the rocket: how near the ray to the sun passes its axis
  vec3 a = uHigh - uLow, w = p - uLow;
  float aa = dot(a, a), as = dot(a, uSun), aw = dot(a, w), sw = dot(uSun, w);
  float d = max(aa - as * as, 1e-3);
  float k = clamp((aw - as * sw) / d, 0.0, 1.0);
  float t = k * as - sw;
  if (t > 6.0) s *= smoothstep(3.6, 5.6 + t * 0.006, length(p + uSun * t - uLow - a * k));
  return s;
}`;

/** The whole screen: sky, Earth, clouds, stars. */
export const BACK_V = /* glsl */ `
out vec2 vQ;
void main() {
  vQ = position.xy;
  gl_Position = vec4(position.xy, 1.0, 1.0);
}`;
export const BACK_F = /* glsl */ `
#include <common>
precision highp sampler3D;
uniform vec3 uRayF, uRayX, uRayY;  // pad axes
uniform vec3 uUp;      // straight up where the camera is
uniform vec3 uAt;      // the camera, km from the pad
uniform float uH;      // its height, km
uniform mat3 uToMap;   // from pad axes to the axes of the map of the Earth
uniform sampler2D uCape0, uCape1, uCape2, uToday, uClouds;
uniform sampler3D uNoise;
uniform samplerCube uStars;
uniform mat3 uToStars;
uniform float uPx;     // how wide a dot is, radians
uniform float uTime;
uniform vec3 uFireAt;  // pad metres
uniform float uFire;
uniform float uBroken; // how many clouds there are near the pad
in vec2 vQ;
out vec4 outColor;
${TONE}
${SHADOWS}
const float R = ${EARTH_R.toFixed(1)};
const vec3 RAY = vec3(0.0058, 0.0135, 0.0331);
const float MIE = 0.0062;
// how much air lies toward the sun, in units of the air straight up
float airMass(float x, float mu) {
  float c = sqrt(x * 1.5708);
  if (mu >= 0.0) return c / ((c - 1.0) * mu + 1.0);
  float x0 = sqrt(max(1.0 - mu * mu, 0.0)) * x;
  return 2.0 * sqrt(x0 * 1.5708) * exp(min(x - x0, 40.0)) - c / ((c - 1.0) * -mu + 1.0);
}
vec3 sunThrough(float h, float mu) {
  float r = exp(-h / 8.0) * 8.0 * airMass((R + h) / 8.0, mu), m = exp(-h / 1.2) * 1.2 * airMass((R + h) / 1.2, mu);
  // ozone takes the yellow out of low light
  float o = 20.0 * exp(-sq(max(h - 22.0, 0.0) / 14.0)) * airMass((R + h) / 20.0, mu);
  return exp(-min(RAY * r + MIE * 1.1 * m + vec3(0.00065, 0.00188, 0.00008) * o, 60.0));
}
vec2 near2(float h, float b, float other) { // where the ray meets the shell at height 'other'
  float c = (h - other) * (2.0 * R + h + other), d = b * b - c;
  if (d <= 0.0) return vec2(-1.0);
  d = sqrt(d);
  float q = b >= 0.0 ? -b - d : -b + d;
  float r = c / q;
  return vec2(min(q, r), max(q, r));
}
float puffs(vec3 p, float fine) { // broken clouds, km from the pad
  float a = textureLod(uNoise, vec3(p.xz * 0.011, 0.3), fine).r, b = textureLod(uNoise, vec3(p.xz * 0.047, 0.7), fine + 1.0).r, c = textureLod(uNoise, vec3(p.xz * 0.21, 0.1), fine + 3.0).g;
  float e = textureLod(uNoise, vec3(p.xz * 0.9, 0.6), fine + 5.0).g;
  return smoothstep(0.60, 0.76, a * 0.58 + b * 0.42 + (c - 0.45) * 0.24 + (e - 0.45) * 0.10);
}
float veils(vec3 p, float fine) {
  float a = textureLod(uNoise, vec3(p.x * 0.005, p.z * 0.009, 0.6), fine).r, b = textureLod(uNoise, vec3(p.x * 0.03 + a * 0.5, p.z * 0.07, 0.2), fine + 1.0).g;
  float c = textureLod(uNoise, vec3(p.x * 0.14 + b * 0.4, p.z * 0.45 + a, 0.8), fine + 3.5).g, e = textureLod(uNoise, vec3(p.x * 0.6, p.z * 1.7 + b, 0.4), fine + 5.5).r;
  return smoothstep(0.62, 1.15, a * 0.62 + b * 0.38 + c * 0.24 + e * 0.1) * 0.6;
}
vec2 onMap(vec3 n) { vec3 m = uToMap * n; return vec2(atan(m.y, m.x) / 6.2831853 + 0.5, asin(clamp(m.z, -1.0, 1.0)) / 3.1415927 + 0.5); }
void main() {
  vec3 d = normalize(uRayF + uRayX * vQ.x + uRayY * vQ.y);
  float b = dot(d, uUp) * (R + uH);
  vec2 hit = near2(uH, b, 0.0);
  float ground = hit.x > 0.0 && b < 0.0 ? hit.x : -1.0;
  vec3 col = vec3(0.0);
  float water = 0.0;
  vec3 stars = textureLod(uStars, uToStars * d, 0.0).rgb;

  if (ground > 0.0) {
    vec3 p = uAt + d * ground;
    vec3 n = normalize(p + vec3(0.0, R, 0.0));
    float flatness = length(p.xz);
    vec2 q = p.y < -R ? vec2(9e3) : p.xz * (flatness > 1.0 ? asin(min(flatness / R, 1.0)) * R / flatness : 1.0);
    float px = ground * uPx / max(0.03, -dot(d, n));
    vec2 uv = onMap(n);
    // a dot covers a long, narrow strip of ground when you look along it
    float across = ground * uPx, mean_ = sqrt(px * across);
    vec2 along_ = normalize(d.xz + 1e-6);
    vec2 g1 = vec2(along_.x, -along_.y) * px, g2 = vec2(along_.y, along_.x) * across;
    float lod = log2(max(mean_ / 9.8, 1.0));
    vec3 far = textureLod(uToday, uv, lod).rgb;
    vec2 sky = textureLod(uClouds, uv, lod).gb;
    float dull = dot(far, vec3(0.3, 0.5, 0.2));
    vec3 land = mix(vec3(dull), far, 0.85);
    land = land * land * 0.62 + land * 0.10;
    water = sky.x;
    land = mix(land, vec3(0.006, 0.022, 0.05), water * 0.9);
    float edge = (textureLod(uNoise, vec3(q * 0.006, 0.5), 0.0).r - 0.5) * 0.35;
    float r2 = max(abs(q.x), abs(q.y));
    vec4 n1 = textureLod(uNoise, vec3(q * 0.9, 0.2), max(0.0, log2(mean_ * 58.0))), n2 = textureLod(uNoise, vec3(q * 11.0, 0.4), max(0.0, log2(mean_ * 700.0)));
    if (r2 < ${CAPE[2].toFixed(1)}) {
      vec3 near = textureGrad(uCape2, vec2(q.x, -q.y) / ${(2 * CAPE[2]).toFixed(1)} + 0.5, g1 / 760.0, g2 / 760.0).rgb;
      float k = 1.0 - smoothstep(0.72, 1.0, r2 / ${CAPE[2].toFixed(1)} + edge);
      if (r2 < ${CAPE[1].toFixed(1)}) near = mix(near, textureGrad(uCape1, vec2(q.x, -q.y) / ${(2 * CAPE[1]).toFixed(1)} + 0.5, g1 / 96.0, g2 / 96.0).rgb, 1.0 - smoothstep(0.7, 1.0, r2 / ${CAPE[1].toFixed(1)} + edge));
      if (r2 < ${CAPE[0].toFixed(1)}) near = mix(near, textureGrad(uCape0, vec2(q.x, -q.y) / ${(2 * CAPE[0]).toFixed(1)} + 0.5, g1 / 12.0, g2 / 12.0).rgb, 1.0 - smoothstep(0.75, 1.0, r2 / ${CAPE[0].toFixed(1)} + edge * 0.5));
      float wet = smoothstep(0.02, 0.09, max(near.g, near.b) - near.r * 1.18 - 0.01) * (1.0 - smoothstep(0.28, 0.42, near.g));
      near = near * near * 0.72 + near * 0.15;
      near /= 1.0 + 0.9 * dot(near, vec3(0.33));
      // grass, sand and brush finer than the picture
      near *= 1.0 + (1.0 - wet) * ((n1.r - 0.5) * 0.5 + (n2.g - 0.45) * 0.9) * (1.0 - smoothstep(0.02, 0.25, px));
      land = mix(land, near, k);
      water = mix(water, wet, k);
    }
    float mu = dot(n, uSun);
    vec3 sun = sunThrough(0.0, mu) * 2.5;
    float shade = 1.0;
    // shadows of the clouds, then of tower and rocket
    vec3 up = p + uSun * (4.2 / max(0.12, mu));
    float local = exp(-sq(flatness / 420.0));
    shade *= 1.0 - 0.6 * puffs(up, max(0.0, log2(px * 3.0))) * local * step(0.0, mu);
    vec3 m = p * 1000.0;
    if (flatness < 0.9) shade *= sunAt(vec3(m.x, 0.3, m.z), 1.6);
    float day = smoothstep(-0.1, 0.25, mu);
    vec3 glowSky = vec3(0.16, 0.26, 0.44) * day;
    col = land * (sun * max(mu, 0.0) * shade + glowSky);
    // the sea throws the sun back, and the sky at its edges
    vec3 h = normalize(uSun - d);
    float nh = max(dot(n, h), 0.0);
    float fres = 0.02 + 0.98 * pow(1.0 - max(dot(-d, n), 0.0), 5.0) * 0.6;
    float rough = 0.006 + 0.01 * (1.0 - smoothstep(0.2, 3.0, uH));
    float glint = exp(-(1.0 - nh * nh) / (nh * nh * rough)) / rough * 0.025;
    glint *= mix(1.0, 0.25 + 3.0 * sq(textureLod(uNoise, vec3(q * 6.0 + uTime * 0.01, uTime * 0.05), max(0.0, log2(px * 380.0))).g), (1.0 - smoothstep(0.02, 0.6, px)));
    col += water * (sun * glint * shade * fres * 7.0 + fres * glowSky * 1.6);
    // the fire lights the ground
    if (uFire > 0.0) {
      vec3 to = uFireAt - vec3(m.x, 0.0, m.z);
      float dd = dot(to, to);
      col += (land + 0.05) * vec3(1.0, 0.52, 0.2) * uFire * 4200.0 / (dd + 900.0) * (0.4 + 0.6 * max(to.y, 0.0) / sqrt(dd + 1.0));
    }
    // lights of the cities at night
    col += vec3(1.0, 0.66, 0.3) * sq(sky.y) * 1.4 * (1.0 - smoothstep(-0.12, 0.06, mu));
  }

  // clouds: a broken deck at 4.2 km, thin ice at 9.5 km, and far away the clouds of a real day
  vec4 cover = vec4(0.0);
  for (int i = 0; i < 2; i++) {
    float hc = i == 0 ? 4.2 : 9.5;
    vec2 c = near2(uH, b, hc);
    float t = uH < hc ? c.y : c.x;
    if (t <= 0.0 || (ground > 0.0 && t > ground)) continue;
    vec3 p = uAt + d * t;
    vec3 n = normalize(p + vec3(0.0, R, 0.0));
    float way = length(p), slant = max(0.05, abs(dot(d, n)));
    float fine = max(0.0, log2(t * uPx / sqrt(slant) * 1.2));
    float local = exp(-sq(way / 420.0)) * (1.0 - smoothstep(300.0, 1400.0, t));
    float thick = 0.0;
    if (local > 0.01) thick = (i == 0 ? puffs(p, fine) : veils(p, fine)) * local * uBroken;
    float mu = dot(n, uSun);
    float self = 0.0;
    if (i == 0 && thick > 0.02) self = puffs(p + uSun * 0.9 - n * 0.9 * mu, fine);
    if (i == 0 && uH > 12.0) {
      float lod = log2(max(t * uPx / slant / 9.8, 1.0));
      float real = textureLod(uClouds, onMap(n), lod).r;
      vec3 k = p * 0.004;
      real += (textureLod(uNoise, k, max(0.0, log2(t * uPx * 0.25))).r - 0.5) * 0.30 + (textureLod(uNoise, k * 5.0, max(0.0, log2(t * uPx * 1.3))).g - 0.45) * 0.16;
      thick = max(thick, smoothstep(0.34, 1.0, real) * (1.0 - 0.75 * exp(-sq(way / 260.0))) * smoothstep(12.0, 40.0, uH));
    }
    if (thick < 0.004) continue;
    thick *= mix(1.0, 0.5, (1.0 - smoothstep(0.0, 0.5, abs(uH - hc))));  // no wall when you go through it
    float look = dot(d, uSun);
    vec3 sun = sunThrough(hc, mu) * 2.4;
    vec3 white = sun * (0.34 + 0.30 * max(mu, 0.0)) * mix(1.0, 0.72, smoothstep(10.0, 60.0, uH)) * (1.0 - 0.45 * self) + vec3(0.10, 0.14, 0.21) * smoothstep(-0.1, 0.2, mu);
    white *= uH < hc ? 0.62 + 0.9 * (1.0 - thick) : 1.0;
    white += sun * pow(max(look, 0.0), 24.0) * (1.0 - thick) * 0.5;
    float a = min(0.95, thick * (i == 0 ? 0.95 : 0.55) * mix(1.0, 1.3, (1.0 - slant) * (1.0 - smoothstep(5.0, 20.0, uH))));
    // the nearer deck lies over the other one
    if (uH < 7.0) { cover.rgb += (1.0 - cover.a) * white * a; cover.a += (1.0 - cover.a) * a; }
    else { cover.rgb = mix(cover.rgb, white, a); cover.a += (1.0 - cover.a) * a; }
  }
  col = col * (1.0 - cover.a) + cover.rgb;

  // the air in between
  vec2 top = near2(uH, b, 88.0);
  vec3 through = vec3(1.0), air = vec3(0.0);
  float from = uH < 88.0 ? 0.0 : top.x, to = top.y;
  if (to > 0.0 && (uH < 88.0 || b < 0.0)) {
    if (ground > 0.0) to = ground;
    float look = dot(d, uSun);
    float pr = 0.0597 * (1.0 + look * look), g = 0.76;
    float pm = 0.1194 * (1.0 - g * g) * (1.0 + look * look) / ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * look, 1.5));
    float bend = mix(2.2, 1.0, smoothstep(10.0, 70.0, uH));
    const int N = 14;
    float before = 0.0;
    for (int i = 0; i < N; i++) {
      float next = pow(float(i + 1) / float(N), bend), mid = 0.5 * (before + next);
      float step_ = (next - before) * (to - from), t = from + mid * (to - from);
      before = next;
      float rr = sqrt(max(0.0, sq(R + uH) + 2.0 * b * t + t * t));
      float h = max(0.0, rr - R);
      float mu = (dot(uUp, uSun) * (R + uH) + dot(d, uSun) * t) / rr;
      float dr = exp(-h / 8.0), dm = exp(-h / 1.2);
      vec3 cut = exp(-(RAY * dr + MIE * 1.1 * dm) * step_);
      vec3 light_ = sunThrough(h, mu);
      // light that the air passes on more than once fills the shade
      vec3 more = RAY * dr * 0.030 * smoothstep(-0.18, 0.3, mu);
      air += through * (light_ * (RAY * dr * pr + MIE * dm * pm) + more) * step_ * mix(21.0, 12.5, smoothstep(18.0, 65.0, uH));
      through *= cut;
    }
  }
  col = col * through + air;
  if (ground < 0.0) {
    float disc = smoothstep(0.99996, 0.999975, dot(d, uSun));
    col += through * (1.0 - cover.a) * (disc * 40.0 + 1.6 * pow(max(dot(d, uSun), 0.0), 1800.0) + 0.12 * pow(max(dot(d, uSun), 0.0), 60.0));
    col += stars * 0.28 * (1.0 - smoothstep(0.0, 0.12, max(air.r, air.b)));
  }
  outColor = vec4(film(col), 1.0);
}`;

/** Rocket, tower and pad. */
export const HULL_V = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
in vec4 aColor;
in float aOpen;
uniform mat4 uToPad;
out vec3 vP, vN, vO, vPad;
out vec4 vC;
out float vOpen;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vP = w.xyz;
  vO = position;
  vPad = (uToPad * w).xyz;
  vN = mat3(modelMatrix) * normal;
  vC = aColor;
  vOpen = aOpen;
  gl_Position = projectionMatrix * viewMatrix * w;
  #include <logdepthbuf_vertex>
}`;
export const HULL_F = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
precision highp sampler3D;
uniform sampler2D uPaint;
uniform sampler3D uNoise;
uniform vec3 uSunHere;   // scene axes
uniform vec3 uSunC, uSkyC, uEarthC;
uniform vec3 uHaze;
uniform float uThick;    // of the air, per metre
uniform vec3 uFireHere;  // scene
uniform float uFire;
uniform float uNear;     // 1: near the pad, where its shadows lie
uniform float uFrost;
uniform vec4 uHot;       // where nozzles glow: height, how far up, strength
uniform samplerCube uStars;
in vec3 vP, vN, vO, vPad;
in vec4 vC;
in float vOpen;
out vec4 outColor;
${TONE}
${SHADOWS}
// what a shiny surface sees: dark space or sky above, the Earth below
vec3 around(vec3 r, float rough) {
  float k = smoothstep(-0.12 - rough, 0.12 + rough, r.y);
  return mix(uEarthC, uSkyC, k) + uHaze * exp(-sq(r.y / (0.13 + rough * 0.4))) * 0.5;
}
void main() {
  #include <logdepthbuf_fragment>
  vec3 n = normalize(vN);
  if (!gl_FrontFacing) n = -n;
  vec3 toEye = cameraPosition - vP;
  float dist = length(toEye);
  vec3 v = toEye / dist;
  float kind = floor(vC.a + 0.5);
  vec3 c = vC.rgb;
  float rough = 0.55, metal = 0.0;
  float px = length(fwidth(vO));
  if (kind == ${SKIN}.0) {
    float a = atan(vO.z, vO.x) / 6.2831853;
    vec2 uv = vec2(0.5 - a, vO.y / ${PAINTED}.0);
    vec2 dx = dFdx(uv), dy = dFdy(uv);
    dx.x -= floor(dx.x + 0.5); dy.x -= floor(dy.x + 0.5);
    c = textureGrad(uPaint, uv, dx, dy).rgb;
    c = c * c * 0.86;
    // ribbed where there is no tank behind the skin
    float h = vO.y;
    float ribs = step(5.5, h) * step(h, 11.8) + step(18.3, h) * step(h, 24.8) + step(38.3, h) * step(h, 47.5) + step(66.95, h) * step(h, 75.3) + step(82.5, h) * step(h, 84.7);
    float w = a * 216.0, sharp = (1.0 - smoothstep(0.12, 0.5, px * 216.0 / 31.6));
    vec3 side = normalize(vec3(-vO.z, 0.0, vO.x));
    if (ribs > 0.5) {
      n = normalize(n + mat3(1.0) * normalize(cross(vec3(0.0, 1.0, 0.0), n)) * sin(w * 6.2831853) * 0.55 * sharp);
      c *= 1.0 - 0.18 * smoothstep(0.2, 0.9, -cos(w * 6.2831853)) * sharp;
    }
    // frost on the cold tanks, dirt below it
    float cold = step(24.9, h) * step(h, 38.0) + step(48.5, h) * step(h, 66.0) * 0.5 + step(75.4, h) * step(h, 82.0) * 0.7;
    float f = texture(uNoise, vec3(vO.xz * 0.12, h * 0.05)).r + 0.5 * texture(uNoise, vec3(vO.xz * 0.7, h * 0.35)).g;
    c = mix(c, vec3(0.80, 0.84, 0.88), cold * uFrost * smoothstep(0.55, 1.05, f) * 0.75);
    rough = mix(0.34, 0.7, cold * uFrost);
  } else if (kind == ${METAL}.0) { metal = 0.55; rough = 0.36; }
  else if (kind == ${FOIL}.0) {
    metal = 0.8; rough = 0.45;
    vec3 k = texture(uNoise, vO * 0.55).rgb - 0.5;
    n = normalize(n + k * 1.1 * (1.0 - smoothstep(0.1, 0.6, px)));
  } else if (kind == ${PITCH}.0) {
    vec3 k = texture(uNoise, vO * 0.02).rgb;
    float m = texture(uNoise, vO * 0.16).r;
    c *= 0.72 + 0.35 * k.r + 0.25 * (m - 0.5);
    c *= mix(1.0, 0.45, (1.0 - smoothstep(6.0, 34.0, length(vO.xz))) * (0.6 + 0.6 * k.b)); // burnt by earlier launches
    rough = 0.9;
    vec2 slab = abs(fract(vO.xz / 7.5) - 0.5);
    if (abs(vN.y) > 0.7) c *= 1.0 - 0.25 * smoothstep(0.485, 0.497, max(slab.x, slab.y)) * (1.0 - smoothstep(0.1, 0.5, px));
  } else {
    c *= 0.9 + 0.2 * texture(uNoise, vO * 0.09).r;
  }
  float shade = uNear > 0.0 ? mix(1.0, sunAt(vPad + normalize(uSun) * 0.25, 1.0), uNear) : 1.0;
  float open_ = mix(0.3, 1.0, vOpen);
  float nl = max(dot(n, uSunHere), 0.0), nv = max(dot(n, v), 1e-3);
  vec3 h = normalize(uSunHere + v);
  float nh = max(dot(n, h), 0.0), a2 = sq(rough * rough);
  float spec = a2 / (3.1416 * sq(nh * nh * (a2 - 1.0) + 1.0)) * nl / (4.0 * mix(nl, 1.0, 0.3) * mix(nv, 1.0, 0.3) + 1e-3);
  vec3 f0 = mix(vec3(0.04), c, metal);
  vec3 f = f0 + (max(vec3(1.0 - rough), f0) - f0) * pow(1.0 - nv, 5.0);
  vec3 fill = mix(uEarthC, uSkyC, 0.5 + 0.5 * n.y);
  vec3 col = c * (1.0 - metal) * (uSunC * nl * shade + fill * open_);
  col += f * (around(reflect(-v, n), rough) * open_ + uSunC * min(spec, 5.0) * shade);
  // the fire under it
  if (uFire > 0.0) {
    vec3 to = uFireHere - vP;
    float d2 = dot(to, to);
    col += (c * 0.9 + 0.04) * vec3(1.0, 0.5, 0.18) * uFire * 900.0 / (d2 + 260.0) * (0.25 + 0.75 * max(dot(n, to / sqrt(d2)), 0.0)) * open_;
  }
  if (uHot.z > 0.0) col += vec3(1.0, 0.32, 0.07) * uHot.z * smoothstep(uHot.x + uHot.y, uHot.x, vO.y) * (1.0 - smoothstep(0.4, 1.0, vOpen + 0.3)) * 0.9;
  // haze
  col = mix(col, uHaze, 1.0 - exp(-dist * uThick));
  outColor = vec4(film(col), 1.0);
}`;

/** Only depth, as the sun sees it. */
export const SHADE_V = /* glsl */ `
void main() { gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }`;
export const SHADE_F = /* glsl */ `
out vec4 outColor;
void main() { outColor = vec4(1.0); }`;

/** The jet of an engine: a box round it, and for each dot a walk through the fire. Along -y from the nozzles. */
export const JET_V = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
uniform vec4 uForm;   // length, width at the end, width at the start, how many engines
uniform mat4 uBack;
out vec3 vL;
flat out vec3 vEye;
flat out vec4 vFar;
void main() {
  float w = max(uForm.y, uForm.z) * 1.25;
  vec3 p = vec3(position.x * w, (position.y - 0.5) * uForm.x, position.z * w);
  vL = p;
  vEye = (uBack * vec4(cameraPosition, 1.0)).xyz;
  mat4 all_ = transpose(projectionMatrix * modelViewMatrix);
  vFar = all_[3];
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  #include <logdepthbuf_vertex>
}`;
export const JET_F = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
precision highp sampler3D;
uniform vec4 uForm;
uniform vec4 uKind;   // kerosene or hydrogen, thinness of the air, strength, ring of the outer engines
uniform sampler3D uNoise;
uniform float uTime;
in vec3 vL;
flat in vec3 vEye;
flat in vec4 vFar;
out vec4 outColor;
float sq(float x) { return x * x; }
void main() {
  vec3 d = normalize(vL - vEye);
  float w = max(uForm.y, uForm.z) * 1.25, L = uForm.x;
  // in and out of the box; this is its far side
  vec3 inv = 1.0 / (d + vec3(1e-6)), lo = (vec3(-w, -L, -w) - vEye) * inv, hi = (vec3(w, 0.0, w) - vEye) * inv;
  vec3 a = min(lo, hi), b = max(lo, hi);
  float t0 = max(0.0, max(a.x, max(a.y, a.z))), t1 = min(b.x, min(b.y, b.z));
  if (t1 <= t0) discard;
  // what stands in front of its middle hides it, what stands behind does not
  float mid = clamp(-dot(vEye.xz, d.xz) / max(1e-5, dot(d.xz, d.xz)), t0, t1);
  gl_FragDepth = log2(1.0 + 1e6 * max(0.0, dot(vFar, vec4(vEye + d * mid, 1.0)))) * vIsPerspective * 0.5;
  const int N = 30;
  float s = (t1 - t0) / float(N);
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + uTime * 7.0);
  vec3 glow = vec3(0.0);
  float through = 1.0;
  float thin = uKind.y, five = step(2.0, uForm.w);
  for (int i = 0; i < N; i++) {
    vec3 p = vEye + d * (t0 + (float(i) + grain) * s);
    float y = -p.y, k = y / L;
    float r = length(p.xz);
    // near the nozzles there are five jets, further down one
    float one = r;
    if (five > 0.5) {
      vec2 q = abs(p.xz);
      vec2 o = q.x > q.y ? vec2(q.x - uKind.w, q.y) : vec2(q.x, q.y - uKind.w);
      float split = min(r, length(o));
      one = mix(split + uForm.z - 1.9 - y * 0.05, r, smoothstep(0.0, uForm.z * 4.0, y));
    }
    float wide = mix(uForm.z, uForm.y, 1.0 - exp(-k * mix(2.0, 4.5, thin))) * (1.0 - 0.25 * k);
    float flow = y * mix(0.03, 0.008, thin) - uTime * mix(4.2, 2.2, thin);
    vec3 at = vec3(p.x / wide * 0.32, flow, p.z / wide * 0.32);
    float n = textureLod(uNoise, at, 0.0).r, m = textureLod(uNoise, at * vec3(3.1, 2.3, 3.1), 0.0).g;
    float edge = one / wide + (n - 0.5) * (0.5 + 0.8 * k) + (m - 0.45) * 0.35;
    float body = (1.0 - smoothstep(0.45, 1.0, edge)) * (1.0 - smoothstep(0.55, 1.0, k + (n - 0.5) * 0.45));
    if (body <= 0.0) continue;
    float core = (1.0 - smoothstep(0.0, 0.75, edge));
    vec3 c;
    float dense;
    if (uKind.x > 0.5) {
      // burning kerosene: a dull start, then blinding, then sooty orange
      float early = smoothstep(0.0, 4.0, y);
      float heat = smoothstep(0.0, 0.62, core) * (1.0 - 0.7 * smoothstep(0.25, 1.0, k)) * mix(0.3, 1.0, early);
      c = mix(vec3(0.85, 0.20, 0.03), vec3(1.0, 0.62, 0.22), smoothstep(0.05, 0.5, heat));
      c = mix(c, vec3(1.0, 0.93, 0.76), smoothstep(0.3, 0.8, heat)) * mix(0.7, 3.4, heat);
      dense = body * mix(0.26, 0.012, thin) * (0.5 + 0.9 * m);
      c *= mix(1.0, 1.5, thin);
    } else {
      // hydrogen burns almost without colour
      c = mix(vec3(0.24, 0.36, 0.85), vec3(0.85, 0.80, 0.95), exp(-k * 14.0) * core);
      dense = body * (0.010 * exp(-k * 3.0) + 0.16 * exp(-y * 0.55) * core);
    }
    float cut = exp(-dense * s);
    glow += through * c * (1.0 - cut);
    through *= cut;
  }
  float cover = (1.0 - through) * (uKind.x > 0.5 ? mix(0.95, 0.25, thin) : 0.1);
  glow *= uKind.z;
  glow = mix(glow, 1.0 - exp(-glow), 0.5);
  outColor = vec4(glow, cover * uKind.z);
}`;

/** Smoke, steam and fireballs: round puffs lit by the sun. */
export const PUFF_V = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
in vec4 aAt;    // where, and how wide
in vec4 aLook;  // age 0..1, a number of its own, heat, how dense
out vec2 vQ;
out vec3 vR, vU, vF, vP;
flat out vec4 vLook;
void main() {
  vQ = position.xy;
  vLook = aLook;
  vec3 f = normalize(cameraPosition - aAt.xyz);
  vec3 r = normalize(cross(vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]), f)), u = cross(f, r);
  vR = r; vU = u; vF = f;
  vec3 p = aAt.xyz + (r * position.x + u * position.y) * aAt.w;
  vP = p;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  #include <logdepthbuf_vertex>
}`;
export const PUFF_F = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
precision highp sampler3D;
uniform sampler3D uNoise;
uniform vec3 uSunHere, uSunC, uSkyC, uHaze;
uniform vec3 uFireHere;
uniform float uFire, uThick;
in vec2 vQ;
in vec3 vR, vU, vF, vP;
flat in vec4 vLook;
out vec4 outColor;
${TONE}
void main() {
  #include <logdepthbuf_fragment>
  float r = length(vQ);
  if (r > 1.0) discard;
  vec3 seed = vec3(vLook.y * 7.13, vLook.y * 3.7, vLook.y * 5.9 + vLook.x * 0.35);
  vec4 a = texture(uNoise, vec3(vQ * 0.17, 0.0) + seed), b = texture(uNoise, vec3(vQ * 0.52, 0.3) + seed * 1.7);
  float lump = a.r * 0.6 + b.g * 0.4;
  float edge = r + (0.5 - lump) * 0.95;
  float body = (1.0 - smoothstep(0.35, 0.95, edge)) * (1.0 - smoothstep(0.8, 1.0, r));
  if (body < 0.01) discard;
  vec3 n = vec3(vQ * 1.05 + (vec2(a.b, b.r) - 0.5) * 1.3, 0.0);
  n.z = sqrt(max(0.05, 1.0 - min(dot(n.xy, n.xy), 0.95)));
  vec3 N = normalize(vR * n.x + vU * n.y + vF * n.z);
  float lit = clamp(dot(N, uSunHere) * 0.6 + 0.42, 0.0, 1.0);
  vec3 tint = mix(vec3(0.86, 0.85, 0.83), vec3(0.62, 0.57, 0.50), (1.0 - smoothstep(0.0, 0.5, vLook.x)) * 0.6);
  vec3 c = tint * (uSunC * lit * 0.62 + uSkyC * (0.55 + 0.35 * N.y)) * (0.62 + 0.55 * lump);
  vec3 to = uFireHere - vP;
  c += vec3(1.0, 0.46, 0.14) * uFire * 2600.0 / (dot(to, to) + 1400.0) * (0.5 + 0.5 * dot(N, normalize(to)));
  // still burning
  float hot = vLook.z * smoothstep(0.2, 0.75, lump + 0.25 * vLook.z);
  c = mix(c, mix(vec3(2.0, 0.55, 0.09), vec3(5.0, 3.9, 2.3), sq(hot)), min(1.0, hot * 1.7));
  c = mix(c, uHaze, 1.0 - exp(-length(cameraPosition - vP) * uThick));
  float alpha = body * vLook.w;
  outColor = vec4(film(c) * alpha, alpha);
}`;

/** Flakes of ice that fall off the cold tanks. */
export const ICE_V = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
in vec4 aIce;       // angle, height, when, a number of its own
uniform float uG;   // seconds after lift-off
uniform float uRise;// how high the rocket is over where the flakes came off
uniform float uScreen;
uniform mat4 uRocket;
out float vShow;
flat out float vSeed;
void main() {
  vSeed = aIce.w;
  float t = uG - aIce.z;
  float out_ = 5.2 + 1.4 * t * fract(aIce.w * 7.0) + 0.3 * t * t;
  vec3 p = vec3(cos(aIce.x) * out_, aIce.y - 4.6 * t * t - 1.0 * t, sin(aIce.x) * out_);
  p.xz += 0.35 * vec2(sin(t * 9.0 + aIce.w * 40.0), cos(t * 8.0 + aIce.w * 70.0));
  vShow = step(0.0, t) * step(p.y, 70.0) * (1.0 - smoothstep(2.4, 3.4, t));
  vec4 w = uRocket * vec4(p, 1.0);
  gl_Position = projectionMatrix * viewMatrix * w;
  gl_PointSize = clamp(uScreen * (0.12 + 0.3 * fract(aIce.w * 13.0)) / gl_Position.w, 0.0, 14.0) * vShow;
  vShow *= clamp(uScreen * 0.3 / gl_Position.w, 0.0, 1.0);
  #include <logdepthbuf_vertex>
}`;
export const ICE_F = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 uSunC;
in float vShow;
flat in float vSeed;
out vec4 outColor;
void main() {
  #include <logdepthbuf_fragment>
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  // a splinter with three to five corners
  float a0 = atan(q.y, q.x) + vSeed * 40.0, n = 6.2831853 / floor(3.0 + 2.99 * fract(vSeed * 17.0));
  if (vShow < 0.02 || length(q * vec2(1.0, 1.0 + fract(vSeed * 5.0))) * cos(mod(a0, n) - 0.5 * n) > 0.5) discard;
  float a = 0.9 * vShow;
  outColor = vec4(min(vec3(1.0), uSunC * 0.42 + 0.15) * a, a);
}`;
