import { LOG_FC, logZ } from './depth';
import { TOWN_GLSL } from './houseShapes';
import { EARTH_GLSL } from './earthShaders';
import { HEIGHT_GLSL } from './heightMap';

/** Shaders of the walk on the ground: sky, ground, rocks, liquid and their shadows. World units are metres, Y is up. */

const AIR = /* glsl */ `
uniform vec3 uSun;       // toward the star
uniform vec3 uSunColor;
uniform float uSunSize;  // angular radius, rad
uniform float uDensity; // of the air around you; thinner the higher you fly
uniform float uVeil;    // of the air at the ground
uniform vec3 uZenith, uHorizon, uSunset;
uniform float uClouds;
uniform vec3 uCloudColor;
uniform float uFlash; // lightning, 0..1
uniform float uDim;   // daylight left during an eclipse, 1: no eclipse
uniform float uDip; // how far below eye height the horizon lies, as you are high up
float sq(float x) { return x * x; }
uniform float uUrban; // light of towns round here on air and ground at night, 0..1
float dayLight() { return smoothstep(-0.2, 0.12, uSun.y) * uDim; }
// from high up the sky overhead is black, but a bright band of air still lies along the horizon
float airIn(vec3 dir) { return mix(uDensity, uVeil, exp(-max(dir.y + uDip, 0.0) * 13.0)); }
// light scattered by the air in this direction
vec3 airColor(vec3 dir) {
  float up = max(dir.y + uDip, 0.0);
  float day = dayLight();
  float mu = dot(dir, uSun);
  vec3 c = mix(uHorizon, uZenith, pow(up, 0.42)) * day;
  float low = exp(-sq(max(uSun.y, -0.1) / 0.17)) * smoothstep(-0.3, -0.02, uSun.y) * uDim;
  float side = 0.5 + 0.5 * dot(normalize(vec3(dir.x, 0.001, dir.z)), normalize(vec3(uSun.x, 0.001, uSun.z)));
  c *= 1.0 - 0.45 * low * (1.0 - side);
  c = mix(c, uSunset * (0.35 + 0.65 * smoothstep(-0.25, 0.05, uSun.y)), low * pow(side, 2.5) * exp(-up * 4.5) * 0.85 * (1.0 - step(0.99, uClouds) * 0.6));
  float veil = 1.0 - 0.75 * step(0.99, uClouds);
  c += uSunColor * (0.32 * pow(max(mu, 0.0), 90.0) + 0.14 * pow(max(mu, 0.0), 7.0)) * veil * smoothstep(-0.25, 0.1, uSun.y);
  // outside the Moon's shadow it is still day: a sunset all the way round
  c += (uSunset * vec3(1.0, 0.8, 0.7) * 0.62 * exp(-up * 6.0) + uZenith * 0.09) * sq(1.0 - uDim);
  c += vec3(0.085, 0.068, 0.056) * uUrban * (1.0 - day) * (0.12 + 0.88 * exp(-up * 7.0));
  return c * airIn(dir) + vec3(0.5, 0.56, 0.72) * uFlash * (0.35 + 0.65 * up);
}
vec3 shoulder(vec3 c) { // keep bright things from clipping to flat white
  vec3 over = max(c - 0.75, 0.0);
  return min(c, 0.75) + 0.25 * (1.0 - exp(-over / 0.25));
}
`;

export const HEAD_V = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
uniform vec3 uEye;
uniform float uBend;
vec3 bent(vec3 p) { vec2 d = p.xz - uEye.xz; return vec3(p.x, p.y - dot(d, d) * uBend, p.z); }
`;
export const HEAD_F = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
precision highp sampler3D;
uniform vec3 uEye;
uniform sampler3D uNoise;
uniform float uMirror; // while the picture in the water is drawn: the height of the water, else -1e6
// nothing under the water belongs in its mirror
void aboveWater(vec3 p) { if (p.y < uMirror - 0.25) discard; }
${AIR}
`;

export const SKY_V = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

/** Stars (a picture of the real sky from this place) and the star of this system. Drawn first. */
export const STARS_F = /* glsl */ `
precision highp sampler3D;
uniform samplerCube uSky;
uniform mat3 uToScene;
uniform vec2 uStarsUp; // how bright the stars are in space, and how near it is
varying vec3 vDir;
${AIR}
void main() {
  vec3 d = normalize(vDir);
  float seen = 1.0 - clamp(uDensity * 2.4, 0.0, 1.0) * smoothstep(-0.32, -0.02, uSun.y) * mix(0.72, 1.0, pow(uDim, 0.3));
  seen *= (1.0 - 0.92 * step(0.99, uClouds)) * (1.0 - smoothstep(0.76, 0.9, uClouds) * step(uClouds, 0.988) * smoothstep(0.1, 0.5, uDensity));
  // high up by day the eye is used to the sunlit ground: few stars show
  float bright = 0.9 * (1.0 - 0.72 * smoothstep(-0.12, 0.1, uSun.y) * step(0.05, uVeil));
  // at the edge of space they are what they will be out there
  vec3 col = textureCube(uSky, uToScene * d).rgb * mix(bright, uStarsUp.x, uStarsUp.y) * seen;
  gl_FragColor = vec4(col, 1.0);
}
`;

/** The air, the sun's disc and clouds, laid over the stars and moons. */
export const AIR_F = /* glsl */ `
precision highp sampler3D;
uniform sampler3D uNoise;
uniform float uTime;
uniform vec3 uBolt; // way to the lightning (x, z) and its shape
uniform vec4 uMoonAt; // the Moon before the Sun, and how large; 0: no eclipse
uniform vec4 uBefore; // the world that stands before the sun, and how large; 0: none
uniform vec3 uStarlight; // the sun's own colour, which no eclipse changes
uniform float uStorm;
uniform vec4 uBigMoon; // the largest thing up there, and how large
varying vec3 vDir;
${AIR}
void main() {
  vec3 d = normalize(vDir);
  float day = dayLight();
  vec3 col = airColor(d);
  float cover = airIn(d) * day * 0.97;
  // a bright moon still shows by day
  cover *= 1.0 - 0.5 * (1.0 - smoothstep(uBigMoon.w * 0.98, uBigMoon.w * 1.03 + 0.001, acos(clamp(dot(d, uBigMoon.xyz), -1.0, 1.0)))) * step(0.001, uBigMoon.w);
  float ang = acos(clamp(dot(d, uSun), -1.0, 1.0));
  float size = max(uSunSize, 0.0011);
  float thick = step(0.99, uClouds);
  // sun: disc, then glare
  float disc = 1.0 - smoothstep(size * 0.96, size * 1.03, ang);
  float limb = sqrt(max(0.0, 1.0 - sq(min(ang / size, 1.0))));
  vec3 hot = mix(uStarlight, vec3(1.0), 0.55);
  float redden = uDensity * exp(-max(uSun.y, 0.0) * 9.0);
  vec3 sunCol = mix(hot, hot * vec3(1.0, 0.62, 0.32), redden * 0.8);
  vec3 sun = sunCol * disc * (0.75 + 0.5 * limb);
  if (uBefore.w > 0.0) sun *= smoothstep(uBefore.w * 0.997, uBefore.w * 1.003, acos(clamp(dot(d, uBefore.xyz), -1.0, 1.0)));
  float g = max(ang - size, 0.0);
  float moon = 0.0;
  if (uMoonAt.w > 0.0) {
    float off = acos(clamp(dot(d, uMoonAt.xyz), -1.0, 1.0));
    moon = 1.0 - smoothstep(uMoonAt.w * 0.985, uMoonAt.w * 1.005, off);
    sun *= 1.0 - moon;
    // the corona: threads of gas along the Sun's magnetic field
    vec3 e = normalize(cross(uSun, vec3(0.2, 1.0, 0.1)));
    vec2 q = vec2(dot(d, e), dot(d, cross(e, uSun)));
    vec2 w = q / max(length(q), 1e-6);
    float x = max(ang / size - 1.0, 0.0);
    float threads = 0.45 + 1.1 * texture(uNoise, vec3(w * 0.8, 0.3 + x * 0.04)).r * texture(uNoise, vec3(w * 2.6, 0.7 + x * 0.02)).g * 2.0;
    float wide = 0.55 + 0.75 * sq(w.x) + 0.35 * (texture(uNoise, vec3(w * 0.35, 0.9)).b - 0.5);
    float total = pow(1.0 - uDim, 14.0);
    sun += vec3(0.86, 0.92, 1.0) * total * (1.0 - moon) * (0.95 * exp(-x * 3.4 / wide) + 0.3 * threads * exp(-x * 1.05 / wide)) * threads;
    sun += vec3(1.0, 0.25, 0.3) * total * (1.0 - moon) * exp(-x * 26.0) * smoothstep(0.55, 0.8, texture(uNoise, vec3(w * 1.7, 0.15)).r) * 2.0;
    // the last bit of the Sun shines like a diamond on a ring
    vec3 rim = normalize(uSun + normalize(uSun - uMoonAt.xyz + 1e-6) * size * 0.98);
    float bead = acos(clamp(dot(d, rim), -1.0, 1.0)) / size;
    sun += sunCol * (1.0 - smoothstep(0.05, 0.24, uDim)) * smoothstep(0.006, 0.016, uDim) * (3.2 * exp(-bead * 3.4) + 0.4 * exp(-bead * 1.1));
  }
  sun += sunCol * pow(uDim, 0.6) * (0.55 * exp(-g * 55.0) + 0.16 * exp(-g * 11.0)) * mix(0.75, 1.0, uDensity) * smoothstep(0.0, 0.004, uSunSize + 0.0028);
  float ground = smoothstep(-0.02, 0.004, d.y);
  // under a full cover no blue, no stars and no moon come through
  float shut = max(smoothstep(0.76, 0.9, uClouds), smoothstep(0.3, 0.8, uStorm)) * smoothstep(0.1, 0.5, uDensity);
  if (uClouds > 0.0 && d.y > 0.0) {
    if (thick > 0.5) {
      float n = texture(uNoise, vec3(d.xz / (d.y + 0.25) * 0.22 + uTime * 0.0006, 0.3)).r;
      col *= 0.9 + 0.2 * n;
      sun *= 0.05;
      sun += sunCol * 0.32 * exp(-ang * 4.0);
      cover = 1.0;
      col *= mix(0.05, 1.0, day);
    } else {
      vec2 q = d.xz / (d.y + 0.09) * 0.16 + uTime * vec2(0.0011, 0.0004);
      float n = 0.62 * texture(uNoise, vec3(q, 0.2)).r + 0.3 * texture(uNoise, vec3(q * 2.7, 0.55)).b + 0.13 * texture(uNoise, vec3(q * 7.1, 0.8)).r;
      float a = smoothstep(0.66 - 0.3 * uClouds, 0.9 - 0.25 * uClouds, n) * smoothstep(0.015, 0.16, d.y);
      a = mix(a, smoothstep(0.0, 0.07, d.y), shut);
      float thin = 1.0 - a;
      vec3 lit = uCloudColor * mix(0.72, 1.0, (1.0 - smoothstep(0.55, 0.95, n))) * day;
      float low = exp(-sq(uSun.y / 0.2));
      lit = mix(lit, uSunset * day, low * 0.55 * (0.4 + 0.6 * max(dot(d, uSun), 0.0)));
      lit += sunCol * 0.45 * pow(max(dot(d, uSun), 0.0), 14.0) * thin;
      col = mix(col, lit, a * 0.9);
      sun *= 1.0 - 0.9 * a;
      cover = max(cover, a * 0.9);
    }
  }
  cover = max(cover, shut);
  col += sun * ground;
  col *= 1.0 - 0.97 * moon * sq(1.0 - uDim);
  cover = max(cover, moon * ground); // no stars through the Moon
  if (uFlash > 0.02 && d.y > -0.02) {
    vec2 h = normalize(d.xz);
    float side = h.x * uBolt.y - h.y * uBolt.x;
    float bend = 0.16 * (texture(uNoise, vec3(d.y * 0.9, uBolt.z, 0.1)).r - 0.5) + 0.05 * (texture(uNoise, vec3(d.y * 5.0, uBolt.z, 0.6)).r - 0.5);
    float fork = bend + 0.35 * max(0.0, 0.28 - d.y) * (uBolt.z - 0.5) + 0.03 * (texture(uNoise, vec3(d.y * 7.0, uBolt.z, 0.3)).r - 0.5);
    float line = 0.0011 / (abs(side - bend) + 0.0006) + 0.45 * step(d.y, 0.28) * 0.0007 / (abs(side - fork) + 0.0006);
    col += vec3(0.82, 0.87, 1.0) * line * uFlash * step(0.0, dot(h, uBolt.xy)) * (1.0 - smoothstep(0.42, 0.62, d.y));
    cover = max(cover, uFlash * 0.6);
  }
  gl_FragColor = vec4(shoulder(col), cover);
}
`;

/** The clouds you fly over, for their own picture and for the shadows they throw on the land. */
const CLOUDS = /* glsl */ `
uniform vec4 uDeck; // how far they have drifted (x, z), how high they are, and how many there are
// xy: the place, in cloud sizes; z: a cut through the noise, so that no cloud comes twice; w: how cloudy it is there. Clear skies here, fields of cloud there
vec4 cloudBase(vec2 p) {
  vec2 q = p / 5200.0 + uDeck.xy;
  float weather = texture(uNoise, vec3(q / 13.0, 0.35)).r + 0.4 * (texture(uNoise, vec3(q / 4.7, 0.7)).r - 0.5), z = 0.2 + 2.3 * texture(uNoise, vec3(q / 7.3, 0.6)).r;
  return vec4(mat2(0.8, 0.6, -0.6, 0.8) * q + 0.7 * vec2(weather, z), z, 0.62 * (weather - 0.5) * (1.0 - step(0.99, uDeck.w)));
}
float cloudBody(vec2 q, vec2 z) {
  return z.y + 0.6 * texture(uNoise, vec3(q, z.x)).r + 0.28 * texture(uNoise, vec3(q * 3.1, z.x + 0.35)).b;
}
`;

export const SHADOW_F = /* glsl */ `
${CLOUDS}
uniform sampler2D uShadow;
uniform float uFine; // 1: soft shadows, 0: plain ones for slower machines
uniform mat4 uShadowMatrix;
uniform float uSpan; // the picture of shadows covers this many times 88 m
uniform float uGap;  // how deep it is, m, by the same measure
// the edge of the Moon's shadow sweeping over the land: its way (x, z), where it starts and where it ends
uniform vec4 uUmbra;
// all of a city's shadows in one coarse picture, for what lies farther off than the fine one
uniform sampler2D uShadowFar;
uniform mat4 uFarMatrix;
uniform float uFarOn; // metres to each side, 0: none
uniform float uLoose; // m by which the land may still differ from that picture, while finer land comes in
uniform vec3 uDrift;  // shadows of clouds: how far they have gone (x, z), and how dark they are
float farShade(vec3 p, float turn) {
  if (uFarOn <= 0.0) return 1.0;
  // lifted by a dot and a half of the picture, or level ground would throw shadows on itself when the sun is low
  vec3 c = (uFarMatrix * vec4(p + uSun * 2.5 + vec3(0.0, uFarOn * 0.0015 + uLoose, 0.0), 1.0)).xyz * 0.5 + 0.5;
  vec2 edge = abs(c.xy - 0.5);
  if (max(edge.x, edge.y) > 0.5 || c.z > 1.0) return 1.0;
  float sum = 0.0, slack = uFarOn > 2000.0 ? 0.0004 : 0.0009;
  vec2 w = vec2(cos(turn), sin(turn)) * 1.1 / 2048.0;
  sum += step(c.z - slack, texture2D(uShadowFar, c.xy + w).r) + step(c.z - slack, texture2D(uShadowFar, c.xy - w).r);
  if (uFine > 0.5) {
    w = vec2(-w.y, w.x) * 1.4;
    sum = 0.5 * (sum + step(c.z - slack, texture2D(uShadowFar, c.xy + w).r) + step(c.z - slack, texture2D(uShadowFar, c.xy - w).r));
  }
  return mix(0.5 * sum, 1.0, smoothstep(0.44, 0.5, max(edge.x, edge.y)));
}
float cloudShade(vec3 p) {
  if (uDrift.z <= 0.0) return 1.0;
  // right under the clouds you see from above
  float up = uDeck.z - p.y;
  if (up < 0.0) return 1.0;
  vec4 at = cloudBase(p.xz + uSun.xz / max(uSun.y, 0.2) * up);
  float edge = 0.78 - 0.45 * uDeck.w;
  return 1.0 - uDrift.z * smoothstep(edge, edge + 0.26, cloudBody(at.xy, at.zw) + 0.08);
}
float sunlight(vec3 p, float dist) {
  float cloud = cloudShade(p);
  if (uUmbra.w > uUmbra.z) {
    float s = dot(p.xz - uEye.xz, uUmbra.xy);
    float dark = smoothstep(uUmbra.z - 900.0, uUmbra.z + 900.0, s) * (1.0 - smoothstep(uUmbra.w - 900.0, uUmbra.w + 900.0, s));
    if (dark > 0.98) return 0.02;
    if (dist > 85.0 * uSpan) return 1.0 - 0.98 * dark;
  }
  float turn = 6.2832 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  if (dist > 85.0 * uSpan) return cloud * farShade(p, turn);
  vec4 s = uShadowMatrix * vec4(p.x, p.y + 0.12 * max(0.0, uSpan - 1.5), p.z, 1.0); // as in farShade
  vec3 c = s.xyz * 0.5 + 0.5;
  if (c.x < 0.0 || c.x > 1.0 || c.y < 0.0 || c.y > 1.0 || c.z > 1.0) return cloud * farShade(p, turn);
  // how far the thing that throws the shadow is: near its foot a shadow is sharp, farther out it is soft, and more so
  // under a big sun
  float gap = 0.0, hits = 0.0;
  if (dist < 60.0 * uSpan && uFine > 0.5) {
    for (int i = 0; i < 6; i++) {
      float r = sqrt((float(i) + 0.5) / 6.0) * 14.0, a = turn + float(i) * 2.39996;
      float z = texture2D(uShadow, c.xy + vec2(cos(a), sin(a)) * r / 2048.0).r;
      float in_ = step(z, c.z - 0.0016);
      gap += (c.z - z) * in_;
      hits += in_;
    }
    // nothing in the way, or nothing but shade all round: no need to look closer
    if (hits < 0.5 || hits > 5.5) {
      float all = hits < 0.5 ? 1.0 : 0.0, end = smoothstep(65.0 * uSpan, 85.0 * uSpan, dist);
      return cloud * (end > 0.0 ? mix(all, farShade(p, turn), end) : all);
    }
    gap = gap / hits * uGap;
  }
  // metres of soft edge, in dots of the shadow picture
  float wide = clamp(gap * uSunSize * 2.0 * 11.6, 1.5, 16.0);
  float slack = 0.0008 + 0.00022 * wide;
  float sum = 0.0;
  // a spiral of looks, turned a little from pixel to pixel: soft edges without steps
  int looks = uFine > 0.5 ? 10 : 5;
  for (int i = 0; i < looks; i++) {
    float r = sqrt((float(i) + 0.5) / float(looks)) * wide, a = turn + float(i) * 2.39996;
    sum += step(c.z - slack, texture2D(uShadow, c.xy + vec2(cos(a), sin(a)) * r / 2048.0).r);
  }
  sum /= float(looks);
  float off = smoothstep(65.0 * uSpan, 85.0 * uSpan, dist);
  return cloud * (off > 0.0 ? mix(sum, farShade(p, turn), off) : sum);
}
`;

export const LIT = /* glsl */ `
uniform float uFog; // 1 / metres
uniform vec3 uGlow; // light from a planet in the sky
uniform vec3 uGlowDir;
uniform vec4 uLampAt;  // the ship's headlights, and how bright they are
uniform vec3 uLampDir;
uniform vec4 uParked;  // where the ship is, and how much it shades the ground right under it
uniform samplerCube uSky;
uniform mat3 uToScene;
// set before light() is called: how open to the sky the place is, and how deep light sinks in (snow, ice)
float gOpen = 1.0;
float gDeep = 0.0;
// how tall a city is, seen from above (tall.ts)
uniform sampler2D uTall;
uniform float uTallOn;
vec4 tallAt(vec2 p) { vec4 t = texture2D(uTall, p / 4800.0 + 0.5); return t * t * 600.0; }
// how much of the sky a place between buildings sees; n: the way it faces
float between(vec3 p, vec3 n) {
  if (uTallOn < 0.5 || max(abs(p.x), abs(p.z)) > 2380.0) return 1.0;
  vec4 t = tallAt(p.xz + n.xz * 9.0);
  float y = p.y - t.b;
  return (1.0 / (1.0 + max(0.0, t.r - y) / 20.0)) * (1.0 / (1.0 + max(0.0, t.g - y) / 42.0));
}
float gSun = 1.5, gFill = 1.0; // how strong the sun is, and the light of the sky in the shade
float gGrey = 0.0; // how much of the light in the shade comes from walls and streets instead of the blue sky
vec3 headlights(vec3 p, vec3 n) {
  if (uLampAt.w <= 0.0) return vec3(0.0);
  vec3 to = uLampAt.xyz - p;
  float d = length(to);
  to /= d;
  float cone = smoothstep(0.78, 0.975, dot(-to, uLampDir));
  return vec3(1.0, 0.95, 0.84) * cone * (0.25 + 0.75 * max(dot(n, to), 0.0)) * uLampAt.w * 60.0 / (60.0 + 0.03 * d * d + d);
}
float underShip(vec3 p) {
  vec3 d = p - uParked.xyz;
  return 1.0 - uParked.w * exp(-dot(d.xz, d.xz) / 14.0) * exp(-abs(d.y) / 5.0);
}
// the sky as a smooth surface mirrors it: air and, when it's dark, the real stars
vec3 skyMirror(vec3 r) {
  r.y = abs(r.y) + 0.004;
  r = normalize(r);
  float seen = (1.0 - clamp(uDensity * 2.4, 0.0, 1.0) * smoothstep(-0.32, -0.02, uSun.y)) * (1.0 - max(0.92 * step(0.99, uClouds), smoothstep(0.76, 0.9, uClouds)));
  return airColor(r) + textureCube(uSky, uToScene * r).rgb * 0.8 * seen;
}
// how a rough or smooth surface throws back the sun (GGX, without its finer points)
float glint(vec3 n, vec3 v, float rough) {
  float a2 = sq(rough * rough) + 1e-5;
  float nh = max(dot(n, normalize(uSun + v)), 0.0);
  return min(a2 / (3.1416 * sq(nh * nh * (a2 - 1.0) + 1.0)), 60.0) * 0.25 * max(dot(n, uSun), 0.0);
}
vec3 light(vec3 n, float shade) {
  float up = 0.5 + 0.5 * n.y;
  float day = dayLight();
  float thick = step(0.99, uClouds);
  float high = smoothstep(-0.012, 0.035, uSun.y);
  float facing = dot(n, uSun);
  float direct = max(facing, 0.0) * shade * high * (1.0 - 0.88 * thick) * mix(1.0, gOpen, 0.35);
  // light that went in elsewhere and comes out here, bluer the farther it went
  vec3 sunk = gDeep * vec3(0.24, 0.4, 0.62) * smoothstep(-0.7, 0.5, facing) * (1.0 - 0.6 * max(facing, 0.0)) * (0.35 + 0.65 * shade) * high * (1.0 - 0.8 * thick);
  vec3 warm = mix(vec3(1.0), vec3(1.0, 0.68, 0.42), uDensity * exp(-max(uSun.y, 0.0) * 3.0) * (1.0 - thick));
  vec3 amb = mix(uHorizon, uZenith, 0.35 * up) * uVeil * day * (0.3 + 0.42 * up + 0.35 * thick);
  amb = mix(amb, dot(amb, vec3(0.3, 0.59, 0.11)) * vec3(1.17, 1.1, 1.02), gGrey);
  // light thrown back by the ground around you, and enough starlight to find your way
  vec3 bounce = uSunColor * 0.045 * high * (1.0 - 0.5 * n.y);
  #ifdef EARTH
  // the light of a pale moon from one side, so that hills keep their shape at night
  vec3 pale = vec3(0.06, 0.08, 0.125) * (0.3 + 1.1 * max(dot(n, vec3(0.64, 0.6, 0.48)), 0.0)) * (1.0 - day) * (1.0 - 0.6 * thick);
  #else
  vec3 pale = vec3(0.0);
  #endif
  return uSunColor * warm * (direct * gSun + sunk) + gOpen * (pale + amb * gFill + bounce + uGlow * (0.15 + max(dot(n, uGlowDir), 0.0)) + vec3(0.03, 0.034, 0.044) + vec3(0.11, 0.1, 0.1) * uUrban * (1.0 - day) + (uSunset * 0.1 + uZenith * 0.05) * sq(1.0 - uDim)) + vec3(0.4, 0.45, 0.6) * uFlash * up;
}
uniform float uBend, uGround; // how fast the ground drops away, and how high it is here
vec3 haze(vec3 c, vec3 p, float dist) {
  if (uVeil <= 0.0) return c;
  vec3 d = (p - uEye) / max(dist, 1e-3);
  float a = 1.0 - exp(-pow(dist * uFog, 1.15));
  // toward the edge of the world you look through more and more air
  float edge = dist * dist * uBend / max(uEye.y - uGround, 60.0);
  a = max(a, 0.97 * smoothstep(0.0, 0.75, edge));
  return mix(c, airColor(normalize(vec3(d.x, max(d.y - dist * uBend, -uDip) + 0.01, d.z))), a * min(1.0, uVeil * 1.3) * mix(0.25, 1.0, dayLight()));
}
`;

export const DECK_V = /* glsl */ `
${HEAD_V}
varying vec3 vP;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vP = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * vec4(bent(w.xyz), 1.0);
  #include <logdepthbuf_vertex>
}
`;

/** The ground, all tiles of it in one batch. With FAR, depth is worked out for the corners of triangles instead of for every pixel: out there it comes to
 *  the same, and the graphics card can then skip land behind hills before it colours it. */
export const GROUND_V = /* glsl */ `
${HEAD_V}
#include <batching_pars_vertex>
attribute vec4 aSlope; // lean of the ground in x and z, and how hollow it is
#ifdef FAR
${LOG_FC}
uniform float uSea;
#endif
varying vec3 vP;
varying vec3 vN;
varying float vHollow;
void main() {
  vec4 w = getBatchingMatrix(getIndirectIndex(gl_DrawID)) * vec4(position, 1.0);
  vP = w.xyz;
  vN = vec3(aSlope.x, sqrt(max(0.0, 1.0 - aSlope.x * aSlope.x - aSlope.y * aSlope.y)), aSlope.y);
  vHollow = aSlope.z;
  gl_Position = projectionMatrix * viewMatrix * vec4(bent(w.xyz), 1.0);
  #ifdef FAR
  // the bottom of the sea counts as a little farther off: seen from high up, some metres of water are less than what depths between corners are out by
  float away = gl_Position.w * (1.0 + 0.006 * smoothstep(0.2, 2.5, uSea - w.y));
  gl_Position.z = ${logZ('away')} * gl_Position.w;
  #else
  #include <logdepthbuf_vertex>
  #endif
}
`;

const PALETTE = /* glsl */ `
uniform vec3 uLow, uMid, uHigh, uPeak;
uniform float uSnow;   // height above which snow lies, m
uniform float uLife;   // 0..1 green ground
uniform vec3 uGreen;
uniform float uIcy;
uniform float uSea;    // height of the liquid, or -1e5
uniform float uLava;
uniform float uBlock;  // broken, plated ground
`;

export const GROUND_F = /* glsl */ `
${HEAD_F}
${SHADOW_F}
${LIT}
${PALETTE}
${EARTH_GLSL}
#if defined(EARTH) || defined(WORLD)
#define REAL
#endif
#ifdef REAL
// the colours change from place to place
vec3 eLow, eMid, eHigh, ePeak, eGreen;
float eLife;
#define uLow eLow
#define uMid eMid
#define uHigh eHigh
#define uPeak ePeak
#define uGreen eGreen
#define uLife eLife
#endif
${HEIGHT_GLSL}
uniform float uTime;
uniform float uWet;  // rain on the ground
uniform float uWhite; // snow on the ground
uniform float uBlow; // dust or snow blowing over it
uniform vec3 uHaze;  // its colour
uniform float uDunes;
uniform vec2 uDuneDir;
varying vec3 vP;
varying vec3 vN;
varying float vHollow;
// how h rises along the surface. Only for what follows the place itself: anything made from the normal jumps from one
// triangle to the next
vec3 slope(vec3 p, float h) {
  vec3 px = dFdx(p), py = dFdy(p);
  vec3 m = cross(px, py);
  float area = dot(m, m);
  return (dFdx(h) * cross(py, m) + dFdy(h) * cross(m, px)) / max(area, 1e-12);
}
float grain(vec2 p, float z) { return texture(uNoise, vec3(p, z), -1.4).r; } // sharper than the default: the ground is seen edge-on
void main() {
  vec3 p = vP;
  aboveWater(p);
  float dist = length(p - uEye);
  vec3 n = normalize(vN);
  float steep = 1.0 - n.y;
  // the same noise at several sizes, each only as far as it can be seen
  #ifdef REAL
  float vast = grain(p.xz / 43000.0, 0.23);
  float big = grain(p.xz / 5200.0, 0.11 + 2.0 * vast);
  float wide = grain(p.xz / 640.0, 0.37 + 2.7 * big);
  #else
  float big = grain(p.xz / 5200.0, 0.11);
  float wide = grain(p.xz / 640.0, 0.37);
  #endif
  float mid = grain(p.xz / 71.0, 0.63);
  #ifdef REAL
  // what is finer than a point of the screen is left out: seen from high up it would show as a pattern of dots
  float size = max(length(dFdx(p.xz)), length(dFdy(p.xz)));
  mid = mix(mid, 0.5, smoothstep(6.0, 22.0, size));
  wide = mix(wide, 0.5, smoothstep(12.0, 60.0, size));
  big = mix(big, 0.5, smoothstep(110.0, 450.0, size));
  vast = mix(vast, 0.5, smoothstep(900.0, 3500.0, size));
  #endif
  // the fine sizes end before the simpler tiles farther out begin (FAR, 119 m and more away), which leave them out
  #ifdef FAR
  float close = 0.0;
  #else
  float close = 1.0 - smoothstep(70.0, 118.0, dist);
  #endif
  float f1 = exp(-dist / 420.0), f2 = exp(-dist / 90.0) * (1.0 - smoothstep(280.0, 420.0, dist)), f3 = exp(-dist / 18.0) * close;
  float e = 0.012;
  // turned against each other and slid through the volume from place to place, so that nothing visibly repeats
  vec2 q1 = p.xz / 47.0, q2 = mat2(0.8, 0.6, -0.6, 0.8) * p.xz / 8.3, q3 = mat2(0.28, 0.96, -0.96, 0.28) * p.xz / 1.7;
  float z1 = 0.2 + wide, z2 = 0.5 + 1.7 * mid, z3 = 0.8 + 2.3 * mid;
  float a1 = 0.5, a2 = 0.5, a3 = 0.5;
  vec2 g1 = vec2(0.0);
  if (dist < 1900.0) {
    a1 = grain(q1, z1);
    if (f1 > 0.03) g1 = vec2(grain(q1 + vec2(e, 0.0), z1) - a1, grain(q1 + vec2(0.0, e), z1) - a1) / e * smoothstep(0.03, 0.08, f1);
    float far1 = smoothstep(1200.0, 1900.0, dist);
    #ifdef REAL
    far1 = max(far1, smoothstep(5.0, 16.0, size));
    #endif
    a1 = mix(a1, 0.5, far1);
  }
  vec2 g2 = vec2(0.0), g3 = vec2(0.0);
  if (dist < 420.0) {
    a2 = grain(q2, z2);
    g2 = vec2(grain(q2 + vec2(e, 0.0), z2) - a2, grain(q2 + vec2(0.0, e), z2) - a2) / e * mat2(0.8, 0.6, -0.6, 0.8);
  }
  #ifndef FAR
  if (close > 0.0) {
    a3 = grain(q3, z3);
    g3 = vec2(grain(q3 + vec2(e, 0.0), z3) - a3, grain(q3 + vec2(0.0, e), z3) - a3) / e * mat2(0.28, 0.96, -0.96, 0.28);
  }
  #endif
  float soft = uDunes * (1.0 - smoothstep(0.12, 0.3, steep));
  vec2 g = g1 * 0.035 * f1 * (1.0 - 0.8 * soft) + g2 * 0.05 * f2 * (1.0 - 0.6 * soft) + g3 * 0.075 * f3;
  float gap = 0.0;
  #ifndef FAR
  // one size finer still, at your feet
  float f4 = exp(-dist / 5.0);
  if (f4 > 0.05 && uFine > 0.5) {
    vec2 q4 = p.xz / 0.37;
    float z4 = 0.1 + 2.9 * a2, a4 = grain(q4, z4);
    g += vec2(grain(q4 + vec2(0.03, 0.0), z4) - a4, grain(q4 + vec2(0.0, 0.03), z4) - a4) / 0.03 * 0.055 * f4 * (1.0 - 0.5 * soft);
  }
  // sand ripples
  if (soft > 0.0 && dist < 80.0) {
    float w = dot(p.xz, uDuneDir) * 21.0 + 7.0 * grain(p.xz / 5.0, 0.4) + 3.0 * mid * 6.0;
    g += uDuneDir * cos(w) * 0.12 * soft * exp(-dist / 13.0) * (0.4 + 1.2 * a1);
  }
  // cracked plates
  if (uBlock > 0.0 && close > 0.0) {
    float r = texture(uNoise, vec3(p.xz / 7.5, 0.42)).g;
    gap = smoothstep(0.8, 0.93, r) * uBlock * exp(-dist / 60.0) * close * (1.0 - smoothstep(0.1, 0.35, steep));
  }
  #endif
  n = normalize(n - vec3(g.x, 0.0, g.y));
  float k = 0.5 * wide + 0.3 * mid + 0.2 * mix(0.5, a1, f1);
  #ifdef EARTH
  vec3 seen = earthPicture(p.xz);
  float leaf = leafy(seen);
  eLife = leaf * exp(-dist / 2500.0);
  eGreen = mix(seen * 1.15, vec3(0.2, 0.33, 0.1), 0.6);
  vec3 soil = mix(seen, vec3(0.45, 0.38, 0.29) * (0.55 + dot(seen, vec3(0.6))), 0.7 * eLife);
  eLow = soil * 0.72; eMid = soil * 0.96; eHigh = soil * 1.14; ePeak = soil * 1.3;
  #endif
  #ifdef WORLD
  float photo = livePhoto(p.xz);
  vec3 soil = worldPicture(p.xz) * mix(1.0, photo, 0.65);
  eLife = 0.0; eGreen = soil;
  eLow = soil * 0.84; eMid = soil * 0.97; eHigh = soil * 1.08; ePeak = soil * 1.2;
  #endif
  vec3 col = mix(uLow, uMid, smoothstep(0.3, 0.68, k + 0.25 * (big - 0.5)));
  col = mix(col, uHigh, smoothstep(0.52, 0.85, 0.6 * k + 0.4 * a2 * f2 + 0.2 * big));
  // bare rock shows on slopes, with layers
  float rock = smoothstep(0.1, 0.32, steep + 0.12 * (mid - 0.5));
  // beds of rock, tilted and broken up, with gullies running down them; sampled in the round, so that cliffs don't smear
  float f0 = exp(-dist / 2600.0);
  vec3 pw = p;
  #ifdef REAL
  pw.y += 900.0 * big; // so that nothing repeats on level ground
  #endif
  vec3 tilted = vec3(p.x, pw.y + 0.09 * p.x + 60.0 * (wide - 0.5), p.z);
  float layer = 0.5, gully = 0.5;
  if (rock > 0.0) {
    layer = 0.62 * texture(uNoise, tilted / vec3(1300.0, 74.0, 1300.0)).r + 0.38 * texture(uNoise, tilted / vec3(420.0, 17.0, 420.0) + 0.37).b;
    gully = texture(uNoise, pw / vec3(120.0, 520.0, 120.0) + 0.11).g;
  }
  float rough = texture(uNoise, pw / 31.0).r;
  #ifdef REAL
  rough = mix(rough, 0.5, smoothstep(3.0, 11.0, size)); gully = mix(gully, 0.5, smoothstep(14.0, 50.0, size) * 0.8);
  #endif
  #ifdef EARTH
  // rock is greyer than what grows on it, unless the whole land is bare
  eLow = mix(eLow, vec3(0.34, 0.32, 0.3), 0.75 * leaf); ePeak = mix(ePeak, vec3(0.58, 0.56, 0.53), 0.75 * leaf);
  #endif
  #ifdef AIRLESS
  layer = 0.5; // no water or wind laid down beds here
  #endif
  vec3 stone = mix(uLow * 0.74, uPeak * 0.95, smoothstep(0.3, 0.72, layer)) * (0.66 + 0.42 * gully + 0.3 * (rough - 0.5) * (f0 + 0.3));
  float bare = rock * (1.0 - soft);
  col = mix(col, stone, bare);
  vec3 rise = mix(slope(p, wide) * 9.0 * f0 * (1.0 - 0.7 * soft), slope(p, gully * 11.0 + layer * 7.0) * f0 + slope(p, rough) * 2.4 * exp(-dist / 500.0), bare);
  float much = length(rise);
  n = normalize(n - rise * min(1.0, 0.8 / max(much, 1e-6)));
  if (uLife > 0.0) {
    float sit = p.y - uSea;
    float green = uLife * (1.0 - smoothstep(0.16, 0.34, steep + 0.1 * (a1 - 0.5))) * smoothstep(2.2, 5.5, sit + 3.0 * mid) * (1.0 - smoothstep(uSnow * 0.55, uSnow * 0.85, p.y + 90.0 * wide));
    vec3 grass = mix(uGreen, vec3(dot(uGreen, vec3(0.33))), 0.22) * (0.6 + 0.5 * wide + 0.4 * mix(0.5, a2, f2)) * (0.78 + 0.44 * rough);
    grass = mix(grass, uGreen * vec3(1.45, 1.1, 0.75), smoothstep(0.5, 0.8, mid) * 0.5);
    col = mix(col, grass, green);
  }
  #ifdef EARTH
  vec4 town = vec4(0.0);
  float known, lamp;
  vec4 real = liveGround(p.xz, known, lamp);
  vec2 built = vec2(0.0);
  // where the real map lies, all of this would be covered by it
  if (known < 0.999) {
    built = townAt(p.xz);
    built.x *= 1.0 - known;
    // woods, and fields where the land is gentle and not too dry
    // from high up the edges blur, and then it all runs together
    float up = smoothstep(14.0, 120.0, size), blur = 0.03 + 0.12 * up;
    float woods = smoothstep(0.53 - blur, 0.53 + blur, grain(p.xz / 3300.0, 0.52 + 1.9 * vast) + 0.35 * (mid - 0.5) * f0 + 0.3 * (0.33 - dot(seen, vec3(0.33))) + 0.2 * (wide - 0.5));
    woods = mix(woods, 0.4, smoothstep(50.0, 230.0, size));
    woods *= 1.0 - known;
    float tilled = (1.0 - known) * leaf * (1.0 - woods) * (1.0 - smoothstep(0.05, 0.14, steep)) * (1.0 - smoothstep(900.0, 1700.0, p.y)) * smoothstep(3.0, 9.0, p.y) * (1.0 - smoothstep(90.0, 260.0, size)) * smoothstep(0.36, 0.5, grain(p.xz / 14000.0, 0.3 + vast));
    vec4 farm = fields(p.xz, size);
    col = mix(col, seen * mix(farm.rgb, vec3(1.05, 1.03, 0.85), 0.3 + 0.6 * up) * (0.93 + 0.14 * rough), tilled * mix(0.45, 1.0, smoothstep(60.0, 400.0, dist)));
    col = mix(col, seen * vec3(0.42, 0.55, 0.42), tilled * farm.a * 0.8);
    float tufts = 0.5 * (grain(mat2(0.8, 0.6, -0.6, 0.8) * p.xz / 71.0, 0.9 + 3.0 * wide) + grain(p.xz / 203.0, 0.1 + 3.0 * big));
    tufts = mix(tufts, 0.5, smoothstep(9.0, 45.0, size));
    col = mix(col, seen * mix(vec3(0.62, 0.74, 0.58), vec3(0.72, 0.78, 0.68), up) * (0.65 + 0.7 * tufts), leaf * woods * (1.0 - bare) * (1.0 - 0.45 * up) * smoothstep(250.0, 900.0, dist));
    // woods stand up from the land: a bright side and a dark one, and crowns with light and shade between them
    vec3 crowns = slope(p, woods) * 9.0 * (1.0 - smoothstep(30.0, 90.0, size)) + slope(p, tufts) * 14.0 * woods;
    float tall_ = length(crowns);
    n = normalize(n - leaf * (1.0 - known) * (1.0 - bare) * smoothstep(250.0, 900.0, dist) * crowns * min(1.0, 0.6 / max(tall_, 1e-6)));
    if (built.x > 0.0) {
      town = streets(p.xz, built, size);
      built.x *= 1.0 - smoothstep(0.12, 0.25, steep);
      col = mix(col, town.rgb, built.x);
    }
  }
  float pool = 0.0;
  if (known > 0.0) {
    // a single field is lost from high up: the land takes the colour it has from space
    float grown = smoothstep(0.1, 0.3, (max(real.r, max(real.g, real.b)) - min(real.r, min(real.g, real.b))) / max(max(real.r, real.g), 0.02)) * (1.0 - smoothstep(0.1, 0.2, real.b - real.r));
    real.rgb = mix(real.rgb, seen * (0.84 + 0.32 * wide) * max(real.a, 0.01), 0.85 * smoothstep(5.0, 24.0, size) * grown);
    real.rgb = mix(vec3(dot(real.rgb, vec3(0.3, 0.59, 0.11))), real.rgb, 1.0 - 0.3 * smoothstep(1.0, 8.0, size));
    float hold = known > 0.0 ? 1.0 - 0.55 * smoothstep(0.35, 0.6, steep) : 1.0;
    pool = smoothstep(0.12, 0.2, real.b - real.r);
    // asphalt and concrete are even: no bumps, only fine grains
    float hi = max(real.r, max(real.g, real.b)), lo = min(real.r, min(real.g, real.b));
    float paved = known * real.a * (1.0 - smoothstep(0.1, 0.26, (hi - lo) / max(hi, 0.02))) * (1.0 - pool) * (1.0 - smoothstep(0.14, 0.3, steep));
    n = normalize(mix(n, vec3(0.0, 1.0, 0.0), 0.88 * paved));
    col = col * (1.0 - real.a * hold) + real.rgb * 0.92 * hold * mix(0.9 + 0.2 * rough, 0.97 + 0.06 * a2, paved);
  }
  #endif
  #ifdef EARTH
  float plough = known * smoothstep(0.1, 0.5, lamp) * 0.55; // streets are cleared
  #else
  float plough = 0.0;
  #endif
  float white = uWhite * (1.0 - smoothstep(0.25, 0.5, steep)) * (1.0 - plough) * (0.72 + 0.28 * smoothstep(0.25, 0.5, mid + 0.2 * (a2 - 0.5)));
  float line = uSnow;
  #ifdef EARTH
  // dry highlands such as Tibet stay bare far above the height where wet ones turn white: the picture from space knows which
  float pale = max(seen.r, max(seen.g, seen.b)), dull = 1.0 - min(seen.r, min(seen.g, seen.b)) / max(pale, 0.02);
  float iced = smoothstep(0.4, 0.62, pale) * (1.0 - smoothstep(0.12, 0.26, dull));
  line += (1.0 - iced) * min(1900.0, 0.45 * uSnow);
  #endif
  float snow = smoothstep(line * 0.9, line * 1.12, p.y + 130.0 * (wide - 0.5) + 30.0 * (mid - 0.5)) * (1.0 - smoothstep(0.3, 0.5, steep));
  snow = max(snow, white);
  col = mix(col, vec3(0.93, 0.95, 0.98), snow);
  #ifdef EARTH
  col *= 1.0 - 0.24 * smoothstep(0.55, 0.85, dot(col, vec3(0.33))); // so that hills of snow keep their shape
  #endif
  col *= 0.82 + 0.36 * mix(0.5, a3, f3) + 0.12 * mix(0.0, a2 - 0.5, f2);
  col = mix(col, col * vec3(0.72, 0.88, 1.08), uIcy * smoothstep(0.08, 0.4, steep) * 0.7);
  // pebbles
  if (f3 > 0.004) {
    float peb = smoothstep(0.66, 0.72, grain(q3 * 2.6 + 3.1, z3 + 0.4)) * f3 * (1.0 - soft) * (1.0 - uLife * 0.8);
    col = mix(col, mix(uLow * 0.7, uPeak, fract(a2 * 7.0)), peb * 0.55);
  }
  col *= 1.0 - 0.55 * gap;
  // wet edge of the water
  float wet = (1.0 - smoothstep(0.1, 1.4, p.y - uSea)) * (1.0 - uLava);
  wet = max(wet, uWet * (0.35 + 0.65 * smoothstep(0.42, 0.6, mid + 0.25 * (a2 - 0.5))) * (1.0 - smoothstep(0.05, 0.3, steep)));
  col *= 1.0 - 0.4 * wet;
  float shade = sunlight(p + n * 0.05, dist);
  // shade in hollows, from the shape of the land near you and from its grain everywhere
  gOpen = 1.0 - 0.35 * f1 * (1.0 - smoothstep(0.2, 0.55, a1)) - 0.3 * f3 * (1.0 - smoothstep(0.15, 0.5, a3)) - 0.3 * bare * f0 * (1.0 - smoothstep(0.25, 0.5, gully));
  float dip = vHollow;
  #ifndef FAR
  if (dist < 62.0) dip = mix(landAt(p.xz).y, dip, smoothstep(45.0, 62.0, dist));
  #endif
  gOpen *= 1.0 - clamp(dip, -0.12, 0.6);
  gOpen = clamp(gOpen * underShip(p), 0.12, 1.1);
  #ifdef EARTH
  // streets and yards are flat, and the walls round them throw light into the shade
  gOpen = mix(gOpen, max(gOpen, 0.82) * 1.45 * clamp(underShip(p), 0.2, 1.0), known * (1.0 - snow) * (1.0 - smoothstep(0.1, 0.3, steep)) * mix(1.0 - smoothstep(4.0, 25.0, size), 1.0, dayLight()));
  #endif
  float frost = max(snow, uIcy);
  gDeep = frost * (0.75 - 0.35 * bare);
  vec3 c = col * (light(n, shade) + headlights(p, n));
  if (frost > 0.0 || wet > 0.0) {
    vec3 v = normalize(uEye - p);
    // where it is smooth and where it isn't: bare ice and puddles shine, snow and mud don't
    float sleek = max(uIcy * smoothstep(0.42, 0.68, 0.55 * mid + 0.45 * a1), wet * (0.55 + 0.45 * smoothstep(0.35, 0.6, a2)));
    float rough = mix(0.62, 0.16, sleek);
    vec3 flat_ = normalize(mix(n, vec3(0.0, 1.0, 0.0), 0.6 * sleek));
    float day = smoothstep(-0.01, 0.05, uSun.y) * (1.0 - 0.9 * step(0.99, uClouds));
    c += uSunColor * glint(flat_, v, rough) * max(frost, wet) * (0.12 + 0.25 * sleek) * shade * day;
    float f = 0.03 + 0.97 * pow(1.0 - max(dot(flat_, v), 0.0), 5.0);
    c = mix(c, skyMirror(reflect(-v, flat_)), min(f, 0.7) * sleek * gOpen);
    // crystals that catch the sun as you move
    vec2 k2 = floor(p.xz * 55.0);
    float spark = fract(sin(dot(k2, vec2(12.9898, 78.233))) * 43758.5453);
    float turn2 = fract(spark * 91.7 + dot(v, vec3(7.0, 5.0, 9.0)));
    c += uSunColor * step(0.992, spark) * smoothstep(0.8, 1.0, turn2) * frost * shade * day * exp(-dist / 9.0) * 1.2;
  }
  #ifdef EARTH
  // lakes and rivers above the sea
  if (pool > 0.0) {
    vec3 v = normalize(uEye - p);
    vec3 w = normalize(vec3(texture(uNoise, vec3(p.xz / 2.1, uTime * 0.03)).r - 0.5, 9.0 + 0.1 * dist, texture(uNoise, vec3(p.zx / 2.7, uTime * 0.04)).r - 0.5));
    c = mix(c, mix(vec3(0.05, 0.1, 0.11) * light(w, shade), skyMirror(reflect(-v, w)), 0.1 + 0.85 * pow(1.0 - max(dot(v, w), 0.0), 4.0)), pool * (1.0 - snow));
  }
  float late = 1.0 - smoothstep(-0.12, 0.06, uSun.y);
  c += vec3(1.0, 0.7, 0.36) * town.a * built.x * late * 0.9 * (1.0 - smoothstep(5.0, 25.0, size));
  // farther off the lights are where they are from space; close by the streets of the real map have their own
  float off_ = max(1.0 - max(known, built.x), smoothstep(5.0, 25.0, size));
  if (late * off_ > 0.0) c += cityLights(p.xz, size) * late * off_ * (1.0 - step(p.y, uSea));
  float glow_ = late > 0.0 && size < 25.0 ? max(lamp, lampAt(p.xz, size)) : 0.0;
  if (glow_ > 0.0) c += lampLight(p.xz, col, size) * glow_ * late * (1.0 - smoothstep(5.0, 25.0, size));
  #endif
  if (uLava > 0.0) {
    float r = texture(uNoise, vec3(p.xz / 44.0, 0.17)).g;
    float low = (1.0 - smoothstep(-8.0, 26.0, p.y - uSea));
    float crack = smoothstep(0.8, 0.97, r + 0.05 * (a1 - 0.5)) * low * (1.0 - rock);
    float edge = (1.0 - smoothstep(0.0, 1.6, p.y - uSea));
    float heat = max(crack, edge * 0.8) * (0.8 + 0.2 * sin(uTime * 0.7 + 12.0 * mid));
    c += vec3(1.0, 0.27, 0.035) * heat * 1.5 + vec3(0.5, 0.35, 0.1) * pow(heat, 4.0);
  }
  if (uBlow > 0.0) {
    // thin sheets of it snaking along the ground with the wind
    vec2 w = vec2(dot(p.xz, uDuneDir), dot(p.xz, vec2(-uDuneDir.y, uDuneDir.x)));
    w.y += 2.5 * (grain(w / 60.0, 0.7) - 0.5) * 6.0;
    float run = uTime * (5.0 + 9.0 * uBlow);
    float s1 = texture(uNoise, vec3((w.x - run) / 70.0, w.y / 7.0, 0.2 + uTime * 0.02)).r;
    float s2 = texture(uNoise, vec3((w.x - run * 1.3) / 23.0, w.y / 2.6, 0.6)).r;
    float sheet = smoothstep(0.62 - 0.22 * uBlow, 0.95 - 0.2 * uBlow, 0.7 * s1 + 0.4 * s2);
    c = mix(c, uHaze * light(vec3(0.0, 1.0, 0.0), 0.7), sheet * min(0.75, 0.15 + 0.7 * uBlow) * exp(-dist / 260.0) * (1.0 - smoothstep(0.25, 0.6, steep)));
  }
  gl_FragColor = vec4(shoulder(haze(c, p, dist)), 1.0);
  #ifndef FAR
  #include <logdepthbuf_fragment>
  #endif
}
`;

export const ROCKS_V = /* glsl */ `
${HEAD_V}
varying vec3 vP;
varying vec3 vN;
varying vec3 vO;
varying float vTint;
void main() {
  vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vP = w.xyz;
  vO = position + instanceMatrix[3].xyz * 0.37;
  vTint = fract(instanceMatrix[3].x * 7.31 + instanceMatrix[3].z * 3.17);
  vN = normalize(mat3(instanceMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * vec4(bent(w.xyz), 1.0);
  #include <logdepthbuf_vertex>
}
`;

export const ROCKS_F = /* glsl */ `
${HEAD_F}
${SHADOW_F}
${LIT}
${PALETTE}
uniform float uWet;
varying vec3 vP;
varying vec3 vN;
varying vec3 vO;
${HEIGHT_GLSL}
varying float vTint;
void main() {
  aboveWater(vP);
  float dist = length(vP - uEye);
  float near = exp(-dist / 14.0);
  vec3 q = vO * 0.45;
  float a = texture(uNoise, q).r;
  float b = texture(uNoise, q * 4.3).r;
  float e = 0.014;
  vec3 g = vec3(texture(uNoise, q + vec3(e, 0.0, 0.0)).r - a, texture(uNoise, q + vec3(0.0, e, 0.0)).r - a, texture(uNoise, q + vec3(0.0, 0.0, e)).r - a) / e;
  vec3 g2 = vec3(texture(uNoise, q * 4.3 + vec3(e, 0.0, 0.0)).r - b, texture(uNoise, q * 4.3 + vec3(0.0, e, 0.0)).r - b, texture(uNoise, q * 4.3 + vec3(0.0, 0.0, e)).r - b) / e;
  vec3 n = normalize(normalize(vN) - g * 0.12 - g2 * 0.09 * near);
  vec3 col = mix(uLow * 0.8, mix(uMid, uPeak, 0.4), 0.25 + 0.5 * a + 0.35 * (vTint - 0.5)) * (0.75 + 0.45 * mix(0.5, b, near));
  // dust settles on top
  col = mix(col, uMid, smoothstep(0.55, 0.95, n.y) * 0.45 * (1.0 - uIcy));
  float shade = sunlight(vP + n * 0.05, dist);
  // less light reaches cracks, and the foot of the rock
  gOpen = 0.62 + 0.38 * smoothstep(0.25, 0.55, mix(0.5, b, near));
  if (dist < 60.0) gOpen *= mix(0.42, 1.0, smoothstep(-0.05, 0.55, vP.y - groundAt(vP.xz) + 0.25 * n.y));
  gDeep = 0.6 * uIcy;
  vec3 c = col * (light(n, shade) + headlights(vP, n));
  vec3 v = normalize(uEye - vP);
  c += uSunColor * glint(n, v, mix(0.7, 0.35, max(uIcy, uWet) * smoothstep(0.3, 0.6, a))) * (0.05 + 0.2 * max(uIcy, uWet)) * shade * smoothstep(-0.01, 0.05, uSun.y);
  gl_FragColor = vec4(shoulder(haze(c, vP, dist)), 1.0);
  #include <logdepthbuf_fragment>
}
`;

const WAVES = /* glsl */ `
${HEIGHT_GLSL}
uniform float uWave; // height of the waves, m
uniform float uSea;
// how deep the water is; only known near you
float depthAt(vec2 p, float dist) { return mix(uSea - groundAt(p), 30.0, smoothstep(50.0, 72.0, dist)); }
// height in x, slope in y and z
vec3 waves(vec2 p, float t) {
  vec3 s = vec3(0.0);
  vec4 A = vec4(0.42, 0.27, 0.19, 0.12);
  vec4 K = vec4(0.16, 0.27, 0.43, 0.71);
  vec2 D[4] = vec2[4](vec2(0.8, 0.6), vec2(0.95, -0.3), vec2(0.35, 0.94), vec2(-0.5, 0.87));
  for (int i = 0; i < 4; i++) {
    float a = dot(p, D[i]) * K[i] - t * sqrt(9.8 * K[i]) * 0.8;
    s += A[i] * vec3(sin(a) + 0.25 * sin(2.0 * a + 0.8), D[i] * K[i] * (cos(a) + 0.5 * cos(2.0 * a + 0.8)));
  }
  return s;
}
`;

export const LIQUID_V = /* glsl */ `
${HEAD_V}
${WAVES}
uniform float uTime;
#ifdef FAR
${LOG_FC}
#endif
varying vec3 vP;
varying float vCrest;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  float dist = length(w.xz - uEye.xz);
  float a = uWave * (1.0 - smoothstep(150.0, 420.0, dist)) * smoothstep(0.1, 3.5, depthAt(w.xz, dist)) * mix(0.45, 1.0, smoothstep(3.0, 16.0, dist));
  vCrest = waves(w.xz, uTime).x;
  w.y += vCrest * a;
  vP = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * vec4(bent(w.xyz), 1.0);
  // depth as the far ground has it. Were it worked out in the middle of every pixel, water would show through low land seen at a slant
  #ifdef FAR
  gl_Position.z = ${logZ('gl_Position.w')} * gl_Position.w;
  #else
  #include <logdepthbuf_vertex>
  #endif
}
`;

export const LIQUID_F = /* glsl */ `
${HEAD_F}
${LIT}
${WAVES}
uniform float uTime, uLava, uFrozen, uStorm;
uniform vec3 uDeep, uShallow;
uniform sampler2D uReflection;
uniform mat4 uReflect;    // world to the mirror picture
uniform float uReflects;  // 0: there is none
varying vec3 vP;
varying float vCrest;
float swell(vec2 p) {
  float t = uTime;
  return texture(uNoise, vec3(p / 23.0 + t * 0.011, t * 0.012)).r + 0.45 * texture(uNoise, vec3(mat2(0.6, 0.8, -0.8, 0.6) * p / 7.9 - t * 0.02, t * 0.021 + 0.4)).b + 0.2 * texture(uNoise, vec3(mat2(0.94, -0.34, 0.34, 0.94) * p / 2.3 + t * 0.05, t * 0.04 + 0.7)).r;
}
void main() {
  float dist = length(vP - uEye);
  vec3 v = normalize(uEye - vP);
  if (uLava > 0.5) {
    // plates of cooled crust adrift on the melt. Bent by slow, wide noise and laid over each other at sizes that don't
    // fit together, so that no pattern shows
    vec2 far_ = vec2(texture(uNoise, vec3(vP.xz / 410.0, 0.13)).r, texture(uNoise, vec3(vP.zx / 370.0, 0.71)).r) - 0.5;
    vec2 q = vP.xz + far_ * 55.0 + uTime * vec2(0.09, 0.05);
    vec2 t = mat2(0.83, 0.56, -0.56, 0.83) * q;
    float b0 = texture(uNoise, vec3(t / 6.5 - uTime * 0.003, 0.5)).r;
    float b = b0;
    b += (texture(uNoise, vec3(q / 1.9, 0.3)).r - 0.5) * 0.8 * exp(-dist / 30.0);
    float a = texture(uNoise, vec3(q / 37.0, 0.2 + far_.x + uTime * 0.002)).g + 0.22 * (b - 0.5);
    float a2 = texture(uNoise, vec3(t / 13.7, 0.6 + far_.y)).g + 0.2 * (b - 0.5);
    float open_ = smoothstep(0.3, 0.7, texture(uNoise, vec3(q / 160.0, 0.4)).r);
    float line = smoothstep(0.7, 0.97, a), thin = smoothstep(0.8, 0.98, a2) * exp(-dist / 160.0);
    float heat = clamp(max(line, thin * 0.7) + smoothstep(0.62, 0.95, open_) * smoothstep(0.4, 0.75, a), 0.0, 1.0);
    heat *= 0.82 + 0.18 * sin(uTime * 0.8 + 14.0 * far_.x + 5.0 * b);
    // crust that the sun and the glow beside it light up; it dips toward the cracks
    float e = 0.02;
    vec2 g = vec2(texture(uNoise, vec3(t / 6.5 - uTime * 0.003 + vec2(e, 0.0), 0.5)).r, texture(uNoise, vec3(t / 6.5 - uTime * 0.003 + vec2(0.0, e), 0.5)).r) - b0;
    vec3 n = normalize(vec3(-g.x * 3.0, 1.0, -g.y * 3.0));
    vec3 c = vec3(0.075, 0.06, 0.055) * (0.55 + 0.9 * b) * light(n, 1.0);
    c += vec3(0.5, 0.07, 0.008) * smoothstep(0.35, 0.95, max(a, a2 * 0.9)) * 0.55;
    // hotter is brighter and yellower
    c = mix(c, vec3(1.05, 0.2 + 0.62 * heat * heat, 0.02 + 0.4 * pow(heat, 5.0)), smoothstep(0.04, 0.55, heat));
    gl_FragColor = vec4(shoulder(haze(c, vP, dist)), 1.0);
  } else {
    float e = 0.35 + dist * 0.004;
    float h = swell(vP.xz);
    float k = 0.55 / (1.0 + dist * 0.012);
    vec3 n = normalize(vec3((h - swell(vP.xz + vec2(e, 0.0))) * k / e, 1.0, (h - swell(vP.xz + vec2(0.0, e))) * k / e));
    float depth = depthAt(vP.xz, dist);
    float calm = 1.0 - smoothstep(150.0, 900.0, dist);
    n = normalize(n - vec3(waves(vP.xz, uTime).yz * uWave * calm * smoothstep(0.1, 3.5, depth), 0.0).xzy);
    float f = 0.02 + 0.98 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
    vec3 r = reflect(-v, n);
    r.y = abs(r.y);
    vec3 sky = skyMirror(r);
    if (uReflects > 0.0) {
      // the shore, the hills and the ship, upside down and broken up by the waves
      vec4 m = uReflect * vec4(vP + vec3(n.x, 0.0, n.z) * min(3.0 + dist * 0.12, 60.0), 1.0);
      vec2 at = m.xy / max(m.w, 1e-4) * 0.5 + 0.5;
      vec2 edge = smoothstep(vec2(0.0), vec2(0.03), at) * (1.0 - smoothstep(vec2(0.97), vec2(1.0), at));
      vec4 seen = texture2D(uReflection, at);
      sky = mix(sky, seen.rgb, seen.a * edge.x * edge.y * uReflects);
    }
    // the bottom shows from a boat, not from a ship high above; and only a little way out it is unknown
    depth = mix(depth, 30.0, max(smoothstep(8.0, 45.0, uEye.y - uSea), smoothstep(14.0, 66.0, dist)));
    vec3 body = mix(uShallow, uDeep, (0.35 + 0.65 * smoothstep(0.0, 0.5, v.y)) * smoothstep(-0.5, 5.0, depth)) * (light(vec3(0.0, 1.0, 0.0), 1.0));
    vec3 c = mix(body, sky, min(f, 0.85));
    vec3 hv = normalize(uSun + v);
    // from high up the sun lies on the sea as thousands of glints, not as one white spot
    float nh = max(dot(n, hv), 0.0), wide = smoothstep(60.0, 1500.0, dist);
    float glints = texture(uNoise, vec3(vP.xz / (5.0 + dist * 0.016) + uTime * 0.05, uTime * 0.13)).g * texture(uNoise, vec3(vP.zx / (2.6 + dist * 0.009) - uTime * 0.04, 0.4 - uTime * 0.11)).r;
    glints = mix(1.0, 3.4 * smoothstep(0.2, 0.5, glints), 0.25 + 0.75 * wide);
    c += uSunColor * (pow(nh, mix(380.0, 60.0, wide)) * mix(2.2, 0.34, wide) * glints + pow(nh, 22.0) * 0.13) * smoothstep(-0.01, 0.04, uSun.y) * (1.0 - 0.95 * step(0.99, uClouds));
    // foam where waves run up the shore, and on their crests
    float lace = texture(uNoise, vec3(vP.xz / 3.1 + uTime * 0.02, uTime * 0.03)).g * 0.6 + texture(uNoise, vec3(vP.xz / 0.9, 0.3 + uTime * 0.05)).g * 0.4;
    float run = 0.5 + 0.5 * sin(depth * 4.2 + uTime * 1.1 + 5.0 * texture(uNoise, vec3(vP.xz / 19.0, 0.5)).r);
    float shore = (1.0 - smoothstep(0.05, 1.5, depth)) * (0.35 + 0.65 * run * run);
    float caps = smoothstep(0.5 - 0.25 * uStorm, 1.0, vCrest) * smoothstep(0.15, 0.7, uWave) * calm;
    float much = max(shore, caps * 0.8);
    float foam = much * smoothstep(0.6 - 0.45 * much, 0.78 - 0.2 * much, lace);
    c = mix(c, vec3(0.92, 0.95, 0.96) * light(vec3(0.0, 1.0, 0.0), 1.0) * 0.8, foam * 0.85);
    gl_FragColor = vec4(shoulder(haze(c, vP, dist)), 1.0);
  }
  #ifndef FAR
  #include <logdepthbuf_fragment>
  #endif
}
`;

/** Depth from the sun, for shadows. */
export const DEPTH_V = /* glsl */ `
#include <batching_pars_vertex>
// what has none of these gets zeros
attribute vec4 aLeaf;
attribute vec2 aWall;
attribute vec4 aFace;
attribute vec4 aPaint;
attribute vec4 iPlace;
attribute vec4 iSize;
attribute vec4 iWall;
attribute vec4 iRoof;
${TOWN_GLSL}varying vec3 vLeaf;
varying vec2 vWall;
flat varying float vRail;
void main() {
  vLeaf = aLeaf.xyz;
  vWall = aWall;
  vRail = step(68.5, aFace.w) * step(aFace.w, 69.5); // a railing: kind 5, made of 4
  vec4 p = vec4(position, 1.0);
  if (iSize.x > 0.0) p.xyz = iPlace.xyz + town_(position, aFace, aPaint, 1.0);
  #ifdef USE_INSTANCING
  p = instanceMatrix * p;
  #endif
  #ifdef USE_BATCHING
  p = getBatchingMatrix(getIndirectIndex(gl_DrawID)) * p;
  #endif
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * p;
  gl_Position.z = max(gl_Position.z, -gl_Position.w); // towers higher than the sun's eye count as well
}
`;
export const DEPTH_F = /* glsl */ `
uniform sampler2D uLeaf;
varying vec3 vLeaf;
varying vec2 vWall;
flat varying float vRail;
void main() {
  if (vLeaf.z > 0.5 && texture2D(uLeaf, vLeaf.xy).a < 0.4) discard;
  if (vRail > 0.5 && abs(fract(vWall.x / 0.39) - 0.5) > 0.2 && vWall.y < 0.9) discard;
  gl_FragColor = vec4(1.0);
}
`;

export const PLANT_V = /* glsl */ `
${HEAD_V}
attribute vec4 aColor;
attribute float aTint;
uniform float uReach, uSwing, uSway, uWind;
uniform vec2 uDuneDir;
#ifdef LEAVES
attribute vec4 aLeaf;
varying vec3 vLeaf;
#endif
varying vec3 vP;
varying vec3 vN;
varying vec4 vColor;
void main() {
  #ifdef LEAVES
  vLeaf = aLeaf.xyz;
  #endif
  vec3 root = instanceMatrix[3].xyz;
  // grows out of the ground at the edge of what is drawn, instead of popping up
  float size = 1.0 - smoothstep(uReach * 0.8, uReach * 0.97, length(root.xz - uEye.xz));
  vec4 w = instanceMatrix * vec4(position * size, 1.0);
  float up = max(w.y - root.y, 0.0);
  float phase = uSway * 1.7 - dot(root.xz, uDuneDir) * 0.16 + aTint * 2.0;
  float lean = uSwing * uWind * up * up * (0.7 + 0.5 * sin(phase) + 0.2 * sin(phase * 2.7 + up)) / (1.0 + uSwing * 3.0 * up);
  w.xz += uDuneDir * min(lean, up * 0.75);
  vP = w.xyz;
  vN = normalize(mat3(instanceMatrix) * normal);
  vColor = vec4(aColor.rgb * (0.78 + 0.5 * aTint), aColor.a);
  gl_Position = projectionMatrix * viewMatrix * vec4(bent(w.xyz), 1.0);
  #include <logdepthbuf_vertex>
}
`;

export const GRASS_V = /* glsl */ `
${HEAD_V}
${HEIGHT_GLSL}
precision highp sampler3D;
attribute vec4 aSeed;
uniform sampler3D uNoise;
uniform float uSway, uWind, uSea, uSnow, uLife;
uniform vec3 uGreen;
uniform vec2 uDuneDir;
#ifdef PARK
uniform sampler2D uPlan;
#endif
#ifdef LIVE
uniform highp sampler2DArray uLive;
uniform vec4 uLiveAt[4];
#endif
varying vec3 vP;
varying vec3 vN;
varying vec4 vColor;
void main() {
  // the same patch of grass goes with you, but every tuft stays where it stands
  vec2 at = uEye.xz + mod(aSeed.xy * 64.0 - uEye.xz + 32.0, 64.0) - 32.0;
  float dist = length(at - uEye.xz);
  float y = groundAt(at);
  float steep = length(vec2(groundAt(at + vec2(0.7, 0.0)) - y, groundAt(at + vec2(0.0, 0.7)) - y)) / 0.7;
  float mid = textureLod(uNoise, vec3(at / 71.0, 0.63), 0.0).r;
  float wide = textureLod(uNoise, vec3(at / 640.0, 0.37), 0.0).r;
  float grows = smoothstep(2.2, 5.5, y - uSea + 3.0 * mid) * (1.0 - smoothstep(0.3, 0.6, steep)) * (1.0 - smoothstep(uSnow * 0.5, uSnow * 0.75, y)) * smoothstep(0.25, 0.5, mid + 0.4 * aSeed.z) * smoothstep(0.2, 0.7, uLife);
  #ifdef PARK
  // lawns: short, and only where the map is green
  vec3 lawn = textureLod(uPlan, at / 2000.0 + 0.5, 0.0).rgb;
  grows = smoothstep(0.0, 0.025, lawn.g - max(lawn.r, lawn.b)) * step(uSea + 0.5, y) * (0.5 + 0.3 * smoothstep(0.35, 0.7, mid));
  #endif
  #ifdef LIVE
  // none on streets and squares
  vec4 real = vec4(0.0);
  for (int i = 1; i >= 0; i--) {
    vec2 q = uLiveAt[i].z > 0.0 ? (at - uLiveAt[i].xy) / uLiveAt[i].z : vec2(-1.0);
    if (min(q.x, q.y) > 0.01 && max(q.x, q.y) < 0.99) real = textureLod(uLive, vec3(q, uLiveAt[i].w), 0.0);
  }
  grows *= 1.0 - smoothstep(0.25, 0.5, real.a) * (1.0 - smoothstep(0.0, 0.04, real.g - max(real.r, real.b)));
  #endif
  float size = grows * (1.0 - smoothstep(20.0, 31.0, dist)) * (0.5 + 0.9 * aSeed.w * aSeed.w) * 0.42;
  float t = position.y;
  float a = position.z + aSeed.z * 6.283;
  vec2 out2 = vec2(cos(a), sin(a));
  float phase = uSway * 1.9 - dot(at, uDuneDir) * 0.35 + aSeed.z;
  vec2 bend = out2 * (0.12 + 0.4 * t * t) + uDuneDir * min(0.9, 0.045 * uWind * (1.0 + 0.6 * sin(phase))) * t * t;
  vec3 p = vec3(at.x, y - 0.03, at.y);
  p.xz += (bend + vec2(-out2.y, out2.x) * position.x * 0.045 * (1.0 - 0.5 * t)) * size;
  p.y += size * t * (1.0 - 0.3 * dot(bend, bend));
  vP = p;
  vN = normalize(vec3(out2.x * 0.35, 1.0, out2.y * 0.35));
  vec3 g = mix(uGreen, vec3(dot(uGreen, vec3(0.33))), 0.15) * (0.6 + 0.55 * wide + 0.35 * aSeed.w);
  g = mix(g, uGreen * vec3(1.45, 1.1, 0.75), smoothstep(0.5, 0.8, mid) * 0.5);
  #ifdef PARK
  g = lawn * vec3(1.0, 0.98, 0.85) * (0.75 + 0.35 * wide + 0.3 * aSeed.w);
  #endif
  vColor = vec4(g * mix(0.55, 1.35, t), 0.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(bent(p), 1.0);
  #include <logdepthbuf_vertex>
}
`;

/** A far plant: a card that turns to you, with the picture of the side you see. */
export const CARD_V = /* glsl */ `
${HEAD_V}
attribute vec2 aSheet;
attribute float aTint;
uniform float uReach;
varying vec3 vP;
varying vec2 vSheet;
varying vec4 vTurn; // the plant's own x and z axes on the map
varying float vTint;
void main() {
  vec3 root = instanceMatrix[3].xyz;
  vec3 wide = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
  float size = 1.0 - smoothstep(uReach * 0.8, uReach * 0.97, length(root.xz - uEye.xz));
  vec2 to = normalize(uEye.xz - root.xz);
  vTurn = vec4(normalize(instanceMatrix[0].xz), normalize(instanceMatrix[2].xz));
  float side = floor(atan(dot(to, vTurn.zw), dot(to, vTurn.xy)) / 6.28318 * SIDES + 0.5);
  vSheet = vec2((mod(side + SIDES, SIDES) + mix(0.01, 0.99, aSheet.x)) / SIDES, aSheet.y);
  vTint = aTint;
  vec4 w = vec4(root + vec3(to.y, 0.0, -to.x) * position.x * wide.x * size + instanceMatrix[1].xyz * position.y * size, 1.0);
  vP = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * vec4(bent(w.xyz), 1.0);
  #include <logdepthbuf_vertex>
}
`;

/** With CARD: from the two sheets of pictures instead of from the triangles of a real one. */
export const PLANT_F = /* glsl */ `
#ifdef HOMELY
#define THROUGH 0.9
#else
#define THROUGH 1.5
#endif
${HEAD_F}
${SHADOW_F}
${LIT}
#ifdef CARD
uniform sampler2D uSheet, uFacing;
varying vec2 vSheet;
varying vec4 vTurn;
varying float vTint;
#else
varying vec3 vN;
varying vec4 vColor;
#ifdef LEAVES
uniform sampler2D uLeaf;
varying vec3 vLeaf;
#endif
#endif
varying vec3 vP;
uniform float uWhite;
void main() {
  aboveWater(vP);
  float dist = length(vP - uEye);
  vec3 v = normalize(uEye - vP);
  #ifdef CARD
  vec4 look = texture2D(uSheet, vSheet);
  if (look.a < 0.45) discard;
  vec4 face = texture2D(uFacing, vSheet) / look.a;
  face.xyz = face.xyz * 2.0 - 1.0;
  vec3 n = normalize(vec3(face.x * vTurn.x + face.z * vTurn.z, face.y, face.x * vTurn.y + face.z * vTurn.w));
  look.rgb /= look.a; // the empty sheet around it is black
  vec4 vColor = vec4(look.rgb * look.rgb * (0.78 + 0.5 * vTint), face.a);
  #else
  vec3 n = normalize(vN);
  float leafy = 0.0;
  vec3 skin = vec3(1.0);
  #ifdef LEAVES
  if (vLeaf.z > 0.5) {
    vec4 leaf = texture2D(uLeaf, vLeaf.xy);
    // smaller pictures of leaves are thinner: make up for it, or trees go bare far away
    vec2 dots = vLeaf.xy * 512.0;
    float mip = max(0.0, 0.5 * log2(max(dot(dFdx(dots), dFdx(dots)), dot(dFdy(dots), dFdy(dots)))));
    if (leaf.a * (1.0 + 0.3 * mip) < 0.42) discard;
    skin = leaf.rgb * 1.25;
    leafy = 1.0;
  }
  #endif
  vec4 vColor = vec4(vColor.rgb * skin, vColor.a);
  #endif
  #ifndef LEAVES
  if (dot(n, v) < 0.0) n = -n;
  #endif
  #ifdef HOMELY
  gGrey = 0.42; gSun = 1.85; gFill = 1.6; // the same light as on the houses and lawns around them
  #endif
  float fine = texture(uNoise, vP * 0.9).r;
  #ifdef HOMELY
  n = normalize(n + vec3(0.0, 0.35, 0.0) + 0.5 * uSun * smoothstep(-0.1, 0.1, uSun.y)); // light wanders about in a crown
  #endif
  n = normalize(n + 0.5 * (vec3(fine, texture(uNoise, vP.yzx * 0.9 + 0.3).r, texture(uNoise, vP.zxy * 0.9 + 0.6).r) - 0.5) * exp(-dist / 40.0));
  #ifdef HOMELY
  // a crown lets light in: what its own leaves throw on it is soft, and only what stands before the whole tree makes it dark
  float shade = mix(sunlight(vP + n * 0.06, dist), sunlight(vP + uSun * (2.2 + 2.0 * fine) + n * 0.5, dist), 0.72);
  #else
  float shade = sunlight(vP + n * 0.06, dist);
  #endif
  vec3 col = vColor.rgb * (0.75 + 0.5 * fine);
  #ifdef HOMELY
  col = vColor.rgb * (0.88 + 0.24 * fine) * vec3(1.95, 1.85, 1.75);
  #ifdef LEAVES
  col = mix(col, vColor.rgb * (0.8 + 0.3 * fine) * vec3(0.98, 1.0, 0.95) * mix(1.0, 1.7, smoothstep(6.0, 60.0, dist)), leafy); // single leaves up close are not as pale as a whole crown
  #endif
  #endif
  #ifdef HOMELY
  col = mix(col, vec3(0.9, 0.92, 0.95), uWhite * 0.8 * smoothstep(0.25, 0.8, n.y) * smoothstep(0.3, 0.55, fine + 0.1));
  #endif
  // light that comes through the leaves
  float through = pow(max(dot(-v, uSun), 0.0), 3.0) * 0.6 + 0.15 * max(-dot(n, uSun), 0.0);
  gOpen = 0.55 + 0.45 * smoothstep(-0.4, 0.6, n.y) * smoothstep(0.2, 0.6, fine);
  #ifdef LEAVES
  gOpen = mix(gOpen, 0.6 + 0.5 * smoothstep(-0.6, 0.8, n.y), leafy);
  #endif
  vec3 c = col * (light(n, shade) + headlights(vP, n) + uSunColor * vec3(1.05, 1.1, 0.7) * through * THROUGH * shade * smoothstep(-0.012, 0.035, uSun.y));
  c += vColor.rgb * vColor.a * 1.5 * (1.0 - smoothstep(-0.12, 0.12, uSun.y));
  gl_FragColor = vec4(shoulder(haze(c, vP, dist)), 1.0);
  #include <logdepthbuf_fragment>
}
`;

/** Rain, snow, dust and ash: a box of it goes with you, and what leaves on one side comes back on the other. */
export const FALLING_V = /* glsl */ `
${HEAD_V}
attribute vec4 aSeed;
uniform vec3 uMoved, uVel, uBox;
uniform float uWidth, uStreak, uWander, uStorm, uTime;
varying vec2 vQ;
varying float vSeen, vSeed;
void main() {
  vec3 p = mod(aSeed.xyz * uBox + uMoved - uEye, uBox) - uBox * 0.5;
  p += uWander * vec3(sin(uTime * 1.3 + aSeed.w * 40.0), 0.6 * sin(uTime * 1.7 + aSeed.x * 40.0), cos(uTime * 1.1 + aSeed.y * 40.0));
  float d = length(p);
  vSeen = smoothstep(0.6, 2.0, d) * (1.0 - smoothstep(uBox.x * 0.36, uBox.x * 0.5, d)) * step(aSeed.w, smoothstep(0.1, 0.95, uStorm));
  vSeed = fract(aSeed.w * 57.0);
  vQ = position.xy;
  // never thinner than about a pixel: far drops would flicker
  float size = max(uWidth * (0.7 + 0.7 * vSeed), d * 0.0011);
  vec3 side, along;
  if (uStreak > 0.0) {
    along = uVel * uStreak * 0.5;
    side = normalize(cross(along, p)) * size;
  } else {
    side = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]) * size;
    along = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]) * size;
  }
  p += (side * position.x + along * position.y) * step(0.001, vSeen);
  gl_Position = projectionMatrix * viewMatrix * vec4(p + uEye, 1.0);
  #include <logdepthbuf_vertex>
}
`;
export const FALLING_F = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
precision highp sampler3D;
uniform vec3 uTint;
uniform float uAlpha, uEmbers;
varying vec2 vQ;
varying float vSeen, vSeed;
${AIR}
void main() {
  float a = (1.0 - smoothstep(0.2, 1.0, length(vQ))) * vSeen * uAlpha;
  float ember = uEmbers * step(0.8, vSeed);
  vec3 c = uTint * (0.06 + 0.9 * dayLight()) + vec3(0.5, 0.55, 0.7) * uFlash;
  c = mix(c, vec3(1.0, 0.42, 0.08), ember);
  gl_FragColor = vec4(c, a);
  #include <logdepthbuf_fragment>
}
`;

/** The clouds from above, or as you go through them. */
export const DECK_F = /* glsl */ `
${HEAD_F}
${CLOUDS}
uniform float uCover, uShow, uFine;
varying vec3 vP;
void main() {
  float dist = length(vP - uEye);
  vec3 v = (uEye - vP) / dist;
  vec4 where = cloudBase(vP.xz);
  // they have thickness: the view goes down through them in steps, and the first thing it meets hides the rest
  float thick = 800.0 * smoothstep(300.0, 1800.0, uEye.y - vP.y), full = step(0.99, uCover);
  vec2 lean = v.xz / max(v.y, 0.42) * thick / 5200.0, sun = uSun.xz / max(uSun.y, 0.35) * 420.0 / 5200.0;
  float edge = 0.7 - 0.45 * uCover, a = 0.0;
  vec3 c = vec3(0.0);
  float fine = 0.16 * texture(uNoise, vec3(where.xy * 9.7, where.z * 2.0)).r + 0.07 * (texture(uNoise, vec3(where.xy * 23.0, where.z)).r - 0.5);
  int steps = uFine > 0.5 ? 7 : 3;
  float jump = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  if (full < 0.5 && cloudBody(where.xy + 0.5 * lean, where.zw) + fine < edge - 0.16) discard; // clear sky: nothing to go through
  for (int i = 0; i < steps; i++) {
    float h = 1.0 - (float(i) + jump) / float(steps);
    vec2 q = where.xy + lean * h;
    float n = cloudBody(q, where.zw) + fine, here = smoothstep(edge + 0.2 * h, edge + 0.2 * h + 0.2, n);
    here = max(here, full);
    if (here > 0.01) {
      // what stands between this place and the sun
      float over = smoothstep(edge + 0.2 * h, edge + 0.2 * h + 0.34, cloudBody(q + sun * (1.0 - 0.4 * h), where.zw) + fine);
      float lit = (0.35 + 0.65 * h) * (1.0 - 0.75 * over * (1.0 - full)) + 0.25 * (fine - 0.08) / 0.1;
      vec3 one = uCloudColor * dayLight() * mix(vec3(0.42, 0.48, 0.6), vec3(1.05, 1.02, 0.97), clamp(lit, 0.0, 1.0));
      c += (1.0 - a) * here * one;
      a += (1.0 - a) * here;
      if (a > 0.97) break;
    }
  }
  c /= max(a, 1e-3);
  float far = 1.0 - exp(-dist / 90000.0);
  c = mix(c, uHorizon * dayLight(), far * 0.6);
  gl_FragColor = vec4(shoulder(c), a * uShow * 0.94 * smoothstep(40.0, 500.0, dist) * (1.0 - smoothstep(60000.0, 190000.0, dist)));
  #include <logdepthbuf_fragment>
}
`;

/** What hangs in still air: pollen and glowing insects, embers over lava, ice crystals, dust in the sun. */
export const MOTES_V = /* glsl */ `
${HEAD_V}
attribute vec4 aSeed;
uniform vec3 uBox, uDrift;
uniform vec2 uDuneDir;
uniform float uTime, uPixels, uSizeM, uWander;
varying vec4 vMote; // a number of its own, how well it is seen, how high up in the box, another number
void main() {
  vec3 move = vec3(uDuneDir.x, 0.0, uDuneDir.y) * uDrift.x + vec3(0.0, uDrift.y, 0.0);
  vec3 at = aSeed.xyz * uBox + move * uTime * (0.6 + 0.8 * aSeed.w);
  at += uWander * vec3(sin(uTime * 0.7 + aSeed.w * 60.0), 0.5 * sin(uTime * 0.9 + aSeed.x * 60.0), cos(uTime * 0.6 + aSeed.y * 60.0));
  vec3 p = mod(at - uEye, uBox) - uBox * 0.5;
  float d = length(p);
  vMote = vec4(aSeed.w, smoothstep(0.5, 1.6, d) * (1.0 - smoothstep(uBox.x * 0.3, uBox.x * 0.5, d)), (p.y + uBox.y * 0.5) / uBox.y, fract(aSeed.w * 77.0));
  gl_Position = projectionMatrix * viewMatrix * vec4(p + uEye, 1.0);
  gl_PointSize = clamp(uSizeM * (0.6 + 0.9 * vMote.w) * uPixels / max(gl_Position.w, 0.3), 1.6, 34.0);
  #include <logdepthbuf_vertex>
}
`;
export const MOTES_F = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
precision highp sampler3D;
uniform vec3 uEye;
uniform float uTime, uStorm, uMode; // 0 dust, 1 life, 2 embers, 3 ice
uniform vec3 uTint;
varying vec4 vMote;
${AIR}
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r = dot(p, p);
  if (r > 1.0) discard;
  float soft = (1.0 - r) * (1.0 - r);
  float day = dayLight();
  vec3 c;
  if (uMode > 2.5) c = mix(vec3(1.0), uSunColor, 0.4) * pow(0.5 + 0.5 * sin(uTime * (2.0 + 3.0 * vMote.w) + vMote.x * 90.0), 12.0) * 1.3 * day;
  else if (uMode > 1.5) c = mix(vec3(1.0, 0.24, 0.03), vec3(1.0, 0.72, 0.25), vMote.w) * (0.6 + 0.4 * sin(uTime * 7.0 + vMote.x * 90.0)) * (1.0 - 0.7 * vMote.z) * 1.4;
  else {
    c = uTint * uSunColor * 0.3 * day * smoothstep(-0.02, 0.1, uSun.y);
    // after dark some of them shine by themselves, on and off
    float lit = uMode * step(0.6, vMote.x) * pow(0.5 + 0.5 * sin(uTime * (0.7 + vMote.w) + vMote.x * 200.0), 4.0) * (1.0 - smoothstep(-0.12, 0.1, uSun.y));
    c += mix(vec3(0.5, 1.0, 0.25), vec3(0.3, 0.85, 1.0), step(0.5, vMote.w)) * lit * 1.6;
  }
  gl_FragColor = vec4(c * soft * vMote.y * (1.0 - smoothstep(0.1, 0.5, uStorm) * step(uMode, 1.5)), 0.0);
  #include <logdepthbuf_fragment>
}
`;
