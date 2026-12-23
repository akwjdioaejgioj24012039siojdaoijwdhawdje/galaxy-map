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
float sq(float x) { return x * x; }
float dayLight() { return smoothstep(-0.2, 0.12, uSun.y); }
// from high up the sky overhead is black, but a bright band of air still lies along the horizon
float airIn(vec3 dir) { return mix(uDensity, uVeil, exp(-max(dir.y, 0.0) * 13.0)); }
// light scattered by the air in this direction
vec3 airColor(vec3 dir) {
  float up = max(dir.y, 0.0);
  float day = dayLight();
  float mu = dot(dir, uSun);
  vec3 c = mix(uHorizon, uZenith, pow(up, 0.42)) * day;
  float low = exp(-sq(max(uSun.y, -0.1) / 0.17)) * smoothstep(-0.3, -0.02, uSun.y);
  float side = 0.5 + 0.5 * dot(normalize(vec3(dir.x, 0.001, dir.z)), normalize(vec3(uSun.x, 0.001, uSun.z)));
  c *= 1.0 - 0.45 * low * (1.0 - side);
  c = mix(c, uSunset * (0.35 + 0.65 * smoothstep(-0.25, 0.05, uSun.y)), low * pow(side, 2.5) * exp(-up * 4.5) * 0.85 * (1.0 - step(0.99, uClouds) * 0.6));
  float veil = 1.0 - 0.75 * step(0.99, uClouds);
  c += uSunColor * (0.32 * pow(max(mu, 0.0), 90.0) + 0.14 * pow(max(mu, 0.0), 7.0)) * veil * smoothstep(-0.25, 0.1, uSun.y);
  return c * airIn(dir) + vec3(0.5, 0.56, 0.72) * uFlash * (0.35 + 0.65 * up);
}
vec3 shoulder(vec3 c) { // keep bright things from clipping to flat white
  vec3 over = max(c - 0.75, 0.0);
  return min(c, 0.75) + 0.25 * (1.0 - exp(-over / 0.25));
}
`;

const HEAD_V = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
uniform vec3 uEye;
uniform float uBend;
vec3 bent(vec3 p) { vec2 d = p.xz - uEye.xz; return vec3(p.x, p.y - dot(d, d) * uBend, p.z); }
`;
const HEAD_F = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
precision highp sampler3D;
uniform vec3 uEye;
uniform sampler3D uNoise;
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
varying vec3 vDir;
${AIR}
void main() {
  vec3 d = normalize(vDir);
  float seen = 1.0 - clamp(uDensity * 2.4, 0.0, 1.0) * smoothstep(-0.32, -0.02, uSun.y);
  seen *= 1.0 - 0.92 * step(0.99, uClouds);
  vec3 col = textureCube(uSky, uToScene * d).rgb * 0.9 * seen;
  gl_FragColor = vec4(col, 1.0);
}
`;

/** The air, the sun's disc and clouds, laid over the stars and moons. */
export const AIR_F = /* glsl */ `
precision highp sampler3D;
uniform sampler3D uNoise;
uniform float uTime;
uniform vec3 uBolt; // way to the lightning (x, z) and its shape
varying vec3 vDir;
${AIR}
void main() {
  vec3 d = normalize(vDir);
  float day = dayLight();
  vec3 col = airColor(d);
  float cover = airIn(d) * day * 0.92;
  float ang = acos(clamp(dot(d, uSun), -1.0, 1.0));
  float size = max(uSunSize, 0.0011);
  float thick = step(0.99, uClouds);
  // sun: disc, then glare
  float disc = 1.0 - smoothstep(size * 0.96, size * 1.03, ang);
  float limb = sqrt(max(0.0, 1.0 - sq(min(ang / size, 1.0))));
  vec3 hot = mix(uSunColor, vec3(1.0), 0.55);
  float redden = uDensity * exp(-max(uSun.y, 0.0) * 9.0);
  vec3 sunCol = mix(hot, hot * vec3(1.0, 0.62, 0.32), redden * 0.8);
  vec3 sun = sunCol * disc * (0.75 + 0.5 * limb);
  float g = max(ang - size, 0.0);
  sun += sunCol * (0.55 * exp(-g * 55.0) + 0.16 * exp(-g * 11.0)) * mix(0.75, 1.0, uDensity) * smoothstep(0.0, 0.004, uSunSize + 0.0028);
  float ground = smoothstep(-0.02, 0.004, d.y);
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
  col += sun * ground;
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

const SHADOW_F = /* glsl */ `
uniform sampler2D uShadow;
uniform mat4 uShadowMatrix;
float sunlight(vec3 p, float dist) {
  if (dist > 85.0) return 1.0;
  vec4 s = uShadowMatrix * vec4(p, 1.0);
  vec3 c = s.xyz * 0.5 + 0.5;
  if (c.x < 0.0 || c.x > 1.0 || c.y < 0.0 || c.y > 1.0 || c.z > 1.0) return 1.0;
  float sum = 0.0;
  for (int i = -1; i <= 1; i++)
  for (int j = -1; j <= 1; j++)
    sum += step(c.z - 0.0009, texture2D(uShadow, c.xy + vec2(float(i), float(j)) / 2048.0).r);
  return mix(sum / 9.0, 1.0, smoothstep(65.0, 85.0, dist));
}
`;

const LIT = /* glsl */ `
uniform float uFog; // 1 / metres
uniform vec3 uGlow; // light from a planet in the sky
uniform vec3 uGlowDir;
vec3 light(vec3 n, float shade) {
  float up = 0.5 + 0.5 * n.y;
  float day = dayLight();
  float thick = step(0.99, uClouds);
  float high = smoothstep(-0.012, 0.035, uSun.y);
  float direct = max(dot(n, uSun), 0.0) * shade * high * (1.0 - 0.88 * thick);
  vec3 warm = mix(vec3(1.0), vec3(1.0, 0.68, 0.42), uDensity * exp(-max(uSun.y, 0.0) * 8.0) * (1.0 - thick));
  vec3 amb = mix(uHorizon, uZenith, 0.35 * up) * uVeil * day * (0.3 + 0.42 * up + 0.35 * thick);
  // light thrown back by the ground around you, and enough starlight to find your way
  vec3 bounce = uSunColor * 0.045 * high * (1.0 - 0.5 * n.y);
  return uSunColor * warm * direct * 1.5 + amb + bounce + uGlow * (0.15 + max(dot(n, uGlowDir), 0.0)) + vec3(0.03, 0.034, 0.044) + vec3(0.4, 0.45, 0.6) * uFlash * up;
}
vec3 haze(vec3 c, vec3 p, float dist) {
  if (uVeil <= 0.0) return c;
  vec3 d = (p - uEye) / max(dist, 1e-3);
  float a = 1.0 - exp(-pow(dist * uFog, 1.15));
  return mix(c, airColor(normalize(vec3(d.x, max(d.y, 0.0) + 0.01, d.z))), a * min(1.0, uVeil * 1.3) * mix(0.25, 1.0, dayLight()));
}
`;

export const GROUND_V = /* glsl */ `
${HEAD_V}
varying vec3 vP;
varying vec3 vN;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vP = w.xyz;
  vN = normal;
  gl_Position = projectionMatrix * viewMatrix * vec4(bent(w.xyz), 1.0);
  #include <logdepthbuf_vertex>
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
uniform float uTime;
uniform float uWet;  // rain on the ground
uniform float uBlow; // dust or snow blowing over it
uniform vec3 uHaze;  // its colour
uniform float uDunes;
uniform vec2 uDuneDir;
varying vec3 vP;
varying vec3 vN;
float grain(vec2 p, float z) { return texture(uNoise, vec3(p, z), -1.4).r; } // sharper than the default: the ground is seen edge-on
void main() {
  vec3 p = vP;
  float dist = length(p - uEye);
  vec3 n = normalize(vN);
  float steep = 1.0 - n.y;
  // the same noise at several sizes, each only as far as it can be seen
  float big = grain(p.xz / 5200.0, 0.11);
  float wide = grain(p.xz / 640.0, 0.37);
  float mid = grain(p.xz / 71.0, 0.63);
  float f1 = exp(-dist / 420.0), f2 = exp(-dist / 90.0), f3 = exp(-dist / 18.0);
  float e = 0.012;
  // turned against each other and slid through the volume from place to place, so that nothing visibly repeats
  vec2 q1 = p.xz / 47.0, q2 = mat2(0.8, 0.6, -0.6, 0.8) * p.xz / 8.3, q3 = mat2(0.28, 0.96, -0.96, 0.28) * p.xz / 1.7;
  float z1 = 0.2 + wide, z2 = 0.5 + 1.7 * mid, z3 = 0.8 + 2.3 * mid;
  float a1 = grain(q1, z1), a2 = grain(q2, z2), a3 = grain(q3, z3);
  vec2 g1 = vec2(grain(q1 + vec2(e, 0.0), z1) - a1, grain(q1 + vec2(0.0, e), z1) - a1) / e;
  vec2 g2 = vec2(grain(q2 + vec2(e, 0.0), z2) - a2, grain(q2 + vec2(0.0, e), z2) - a2) / e;
  vec2 g3 = vec2(grain(q3 + vec2(e, 0.0), z3) - a3, grain(q3 + vec2(0.0, e), z3) - a3) / e;
  g2 = g2 * mat2(0.8, 0.6, -0.6, 0.8);
  g3 = g3 * mat2(0.28, 0.96, -0.96, 0.28);
  float soft = uDunes * (1.0 - smoothstep(0.12, 0.3, steep));
  vec2 g = g1 * 0.035 * f1 * (1.0 - 0.8 * soft) + g2 * 0.04 * f2 * (1.0 - 0.6 * soft) + g3 * 0.06 * f3;
  // sand ripples
  if (soft > 0.0) {
    float w = dot(p.xz, uDuneDir) * 21.0 + 7.0 * grain(p.xz / 5.0, 0.4) + 3.0 * mid * 6.0;
    g += uDuneDir * cos(w) * 0.12 * soft * exp(-dist / 13.0) * (0.4 + 1.2 * a1);
  }
  // cracked plates
  float gap = 0.0;
  if (uBlock > 0.0) {
    float r = texture(uNoise, vec3(p.xz / 7.5, 0.42)).g;
    gap = smoothstep(0.8, 0.93, r) * uBlock * exp(-dist / 60.0) * (1.0 - smoothstep(0.1, 0.35, steep));
  }
  n = normalize(n - vec3(g.x, 0.0, g.y));
  float k = 0.5 * wide + 0.3 * mid + 0.2 * mix(0.5, a1, f1);
  vec3 col = mix(uLow, uMid, smoothstep(0.3, 0.68, k + 0.25 * (big - 0.5)));
  col = mix(col, uHigh, smoothstep(0.52, 0.85, 0.6 * k + 0.4 * a2 * f2 + 0.2 * big));
  // bare rock shows on slopes, with layers
  float rock = smoothstep(0.1, 0.32, steep + 0.12 * (mid - 0.5));
  float layer = grain(vec2(p.y / 38.0, 0.3 + wide * 0.35), 0.9);
  col = mix(col, mix(uLow * 0.82, uPeak, layer * 0.75) * (0.82 + 0.3 * a1), rock * (1.0 - soft));
  if (uLife > 0.0) {
    float sit = p.y - uSea;
    float green = uLife * (1.0 - smoothstep(0.16, 0.34, steep + 0.1 * (a1 - 0.5))) * smoothstep(2.2, 5.5, sit + 3.0 * mid) * (1.0 - smoothstep(uSnow * 0.55, uSnow * 0.85, p.y + 90.0 * wide));
    vec3 grass = mix(uGreen, vec3(dot(uGreen, vec3(0.33))), 0.22) * (0.6 + 0.55 * wide + 0.4 * mix(0.5, a2, f2));
    grass = mix(grass, uGreen * vec3(1.45, 1.1, 0.75), smoothstep(0.5, 0.8, mid) * 0.5);
    col = mix(col, grass, green);
  }
  col = mix(col, vec3(0.93, 0.95, 0.98), smoothstep(uSnow * 0.9, uSnow * 1.12, p.y + 130.0 * (wide - 0.5) + 30.0 * (mid - 0.5)) * (1.0 - smoothstep(0.3, 0.5, steep)));
  col *= 0.82 + 0.36 * mix(0.5, a3, f3) + 0.12 * mix(0.0, a2 - 0.5, f2);
  col = mix(col, col * vec3(0.72, 0.88, 1.08), uIcy * smoothstep(0.08, 0.4, steep) * 0.7);
  // pebbles
  float peb = smoothstep(0.66, 0.72, grain(q3 * 2.6 + 3.1, z3 + 0.4)) * f3 * (1.0 - soft) * (1.0 - uLife * 0.8);
  col = mix(col, mix(uLow * 0.7, uPeak, fract(a2 * 7.0)), peb * 0.55);
  col *= 1.0 - 0.55 * gap;
  // wet edge of the water
  float wet = (1.0 - smoothstep(0.1, 1.4, p.y - uSea)) * (1.0 - uLava);
  wet = max(wet, uWet * (0.35 + 0.65 * smoothstep(0.42, 0.6, mid + 0.25 * (a2 - 0.5))) * (1.0 - smoothstep(0.05, 0.3, steep)));
  col *= 1.0 - 0.4 * wet;
  float shade = sunlight(p + n * 0.05, dist);
  vec3 c = col * light(n, shade);
  if (uIcy > 0.0 || wet > 0.0) {
    vec3 h = normalize(uSun + normalize(uEye - p));
    c += uSunColor * pow(max(dot(n, h), 0.0), 60.0) * 0.35 * max(uIcy, wet) * shade * smoothstep(-0.01, 0.05, uSun.y);
  }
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
  #include <logdepthbuf_fragment>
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
varying vec3 vP;
varying vec3 vN;
varying vec3 vO;
varying float vTint;
void main() {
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
  gl_FragColor = vec4(shoulder(haze(col * light(n, shade), vP, dist)), 1.0);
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
  #include <logdepthbuf_vertex>
}
`;

export const LIQUID_F = /* glsl */ `
${HEAD_F}
${LIT}
${WAVES}
uniform float uTime, uLava, uFrozen, uStorm;
uniform vec3 uDeep, uShallow;
varying vec3 vP;
varying float vCrest;
float swell(vec2 p) {
  float t = uTime;
  return texture(uNoise, vec3(p / 23.0 + t * 0.011, t * 0.012)).r + 0.45 * texture(uNoise, vec3(p.yx / 7.3 - t * 0.02, t * 0.021 + 0.4)).b + 0.2 * texture(uNoise, vec3(p / 2.1 + t * 0.05, t * 0.04 + 0.7)).r;
}
void main() {
  float dist = length(vP - uEye);
  vec3 v = normalize(uEye - vP);
  if (uLava > 0.5) {
    float a = texture(uNoise, vec3(vP.xz / 31.0 + uTime * 0.0021, uTime * 0.002)).g;
    float b = texture(uNoise, vec3(vP.xz / 6.5 - uTime * 0.003, 0.5)).r;
    float hot = smoothstep(0.62, 0.95, a + 0.25 * (b - 0.5));
    vec3 c = mix(vec3(0.07, 0.03, 0.02) * (0.6 + b), vec3(1.0, 0.33, 0.04), hot) + vec3(0.4, 0.4, 0.12) * pow(hot, 5.0);
    c += vec3(0.22, 0.045, 0.0) * (1.0 - hot);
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
    vec3 sky = airColor(normalize(r));
    vec3 body = mix(uShallow, uDeep, (0.35 + 0.65 * smoothstep(0.0, 0.5, v.y)) * smoothstep(-0.5, 5.0, depth)) * (light(vec3(0.0, 1.0, 0.0), 1.0));
    vec3 c = mix(body, sky, min(f, 0.85));
    vec3 hv = normalize(uSun + v);
    c += uSunColor * (pow(max(dot(n, hv), 0.0), 380.0) * 2.2 + pow(max(dot(n, hv), 0.0), 40.0) * 0.12) * smoothstep(-0.01, 0.04, uSun.y) * (1.0 - 0.95 * step(0.99, uClouds));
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
  #include <logdepthbuf_fragment>
}
`;

/** Depth from the sun, for shadows. */
export const DEPTH_V = /* glsl */ `
uniform vec3 uEye;
uniform float uBend;
void main() {
  vec4 p = vec4(position, 1.0);
  #ifdef USE_INSTANCING
  p = instanceMatrix * p;
  #endif
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * p;
}
`;
export const DEPTH_F = /* glsl */ `void main() { gl_FragColor = vec4(1.0); }`;

export const PLANT_V = /* glsl */ `
${HEAD_V}
attribute vec4 aColor;
attribute float aTint;
uniform float uReach, uSwing, uSway, uWind;
uniform vec2 uDuneDir;
varying vec3 vP;
varying vec3 vN;
varying vec4 vColor;
void main() {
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
varying vec3 vP;
varying vec3 vN;
varying vec4 vColor;
void main() {
  // the same patch of grass goes with you, but every tuft stays where it stands
  vec2 at = uEye.xz + mod(aSeed.xy - uEye.xz + 32.0, 64.0) - 32.0;
  float dist = length(at - uEye.xz);
  float y = groundAt(at);
  float steep = length(vec2(groundAt(at + vec2(0.7, 0.0)) - y, groundAt(at + vec2(0.0, 0.7)) - y)) / 0.7;
  float mid = textureLod(uNoise, vec3(at / 71.0, 0.63), 0.0).r;
  float wide = textureLod(uNoise, vec3(at / 640.0, 0.37), 0.0).r;
  float grows = smoothstep(2.2, 5.5, y - uSea + 3.0 * mid) * (1.0 - smoothstep(0.3, 0.6, steep)) * (1.0 - smoothstep(uSnow * 0.5, uSnow * 0.75, y)) * smoothstep(0.25, 0.5, mid + 0.4 * aSeed.z) * smoothstep(0.2, 0.7, uLife);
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
  vColor = vec4(g * mix(0.55, 1.35, t), 0.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(bent(p), 1.0);
  #include <logdepthbuf_vertex>
}
`;

export const PLANT_F = /* glsl */ `
${HEAD_F}
${SHADOW_F}
${LIT}
varying vec3 vP;
varying vec3 vN;
varying vec4 vColor;
void main() {
  float dist = length(vP - uEye);
  vec3 v = normalize(uEye - vP);
  vec3 n = normalize(vN);
  if (dot(n, v) < 0.0) n = -n;
  float fine = texture(uNoise, vP * 0.9).r;
  n = normalize(n + 0.5 * (vec3(fine, texture(uNoise, vP.yzx * 0.9 + 0.3).r, texture(uNoise, vP.zxy * 0.9 + 0.6).r) - 0.5) * exp(-dist / 40.0));
  float shade = sunlight(vP + n * 0.06, dist);
  vec3 col = vColor.rgb * (0.75 + 0.5 * fine);
  // light that comes through the leaves
  float through = pow(max(dot(-v, uSun), 0.0), 3.0) * 0.6 + 0.15 * max(-dot(n, uSun), 0.0);
  vec3 c = col * (light(n, shade) + uSunColor * through * shade * smoothstep(-0.012, 0.035, uSun.y));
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

export const SHIP_V = /* glsl */ `
${HEAD_V}
attribute vec4 aColor;
varying vec3 vP;
varying vec3 vN;
varying vec3 vO;
varying vec4 vColor;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vP = w.xyz;
  vO = position;
  vN = normalize(mat3(modelMatrix) * normal);
  vColor = aColor;
  gl_Position = projectionMatrix * viewMatrix * vec4(bent(w.xyz), 1.0);
  #include <logdepthbuf_vertex>
}
`;
export const SHIP_F = /* glsl */ `
${HEAD_F}
${SHADOW_F}
${LIT}
uniform float uThrust, uHeat, uTime;
varying vec3 vP;
varying vec3 vN;
varying vec3 vO;
varying vec4 vColor;
void main() {
  vec3 v = normalize(uEye - vP);
  vec3 n = normalize(vN);
  float dist = length(vP - uEye);
  float glass = step(1.5, vColor.a);
  float lamp = step(0.5, vColor.a) * (1.0 - glass);
  float dirt = texture(uNoise, vO * 0.23).r;
  // seams between the panels
  vec2 seam = abs(fract(vec2(vO.z * 0.62 + 0.25, vO.x * 0.48 + 0.5)) - 0.5);
  vec2 thin = fwidth(vec2(vO.z * 0.62, vO.x * 0.48)) + 0.006;
  float line = 1.0 - min(smoothstep(0.0, thin.x, 0.5 - seam.x), smoothstep(0.0, thin.y, 0.5 - seam.y));
  vec3 col = vColor.rgb * (0.82 + 0.3 * dirt) * (1.0 - 0.45 * line * (1.0 - glass) * exp(-dist / 45.0));
  float shade = sunlight(vP + n * 0.09, dist);
  float f = pow(1.0 - max(dot(n, v), 0.0), 5.0);
  vec3 r = reflect(-v, n);
  vec3 sky = r.y > 0.0 ? airColor(normalize(r)) : uHorizon * uDensity * 0.25 * dayLight();
  float shine = mix(0.05 + 0.4 * f, 0.12 + 0.8 * f, glass);
  vec3 c = mix(col * light(n, shade), sky + 0.02, shine);
  vec3 h = normalize(uSun + v);
  c += uSunColor * pow(max(dot(n, h), 0.0), mix(60.0, 420.0, glass)) * mix(0.35, 2.0, glass) * shade * smoothstep(-0.012, 0.035, uSun.y);
  c = mix(c, vColor.rgb * mix(1.0, 0.35 + uThrust, step(vColor.r + 0.01, vColor.b)), lamp);
  // the air glows around it on the way down
  float front = max(dot(n, normalize(vec3(n.x, 0.0, n.z) + 1e-4)), 0.0);
  c += vec3(1.0, 0.42, 0.12) * uHeat * (0.12 + 1.6 * sq(1.0 - max(dot(n, v), 0.0))) * (1.0 - smoothstep(-5.0, 3.0, vO.z)) * (0.75 + 0.5 * texture(uNoise, vec3(vO.xy * 0.4, vO.z * 0.2 + uTime * 2.5)).r) * (0.6 + 0.4 * front);
  gl_FragColor = vec4(shoulder(haze(c, vP, dist)), 1.0);
  #include <logdepthbuf_fragment>
}
`;

export const PLUME_V = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying float vAlong, vEdge;
void main() {
  vAlong = position.z;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vEdge = abs(dot(normalize(normalMatrix * normal), normalize(mv.xyz)));
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}
`;
export const PLUME_F = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform float uThrust, uTime;
varying float vAlong, vEdge;
void main() {
  float beat = 0.88 + 0.12 * sin(uTime * 61.0 + vAlong * 9.0);
  float rings = 0.8 + 0.35 * sin(vAlong * 34.0 - uTime * 5.0) * (1.0 - vAlong);
  float a = (1.0 - vAlong) * (1.0 - vAlong) * (0.35 + 0.65 * vEdge * vEdge) * beat * rings * smoothstep(0.0, 0.25, uThrust);
  gl_FragColor = vec4(mix(vec3(0.25, 0.5, 1.0), vec3(0.85, 0.95, 1.0), (1.0 - vAlong) * vEdge) * a, a);
  #include <logdepthbuf_fragment>
}
`;

/** The clouds from above, or as you go through them. */
export const DECK_F = /* glsl */ `
${HEAD_F}
uniform float uTime, uCover, uShow;
varying vec3 vP;
void main() {
  float dist = length(vP - uEye);
  vec2 q = vP.xz / 5200.0 + uTime * vec2(0.0006, 0.0002);
  float n = 0.6 * texture(uNoise, vec3(q, 0.2)).r + 0.28 * texture(uNoise, vec3(q * 3.1, 0.55)).b + 0.16 * texture(uNoise, vec3(q * 9.7, 0.8)).r;
  float a = smoothstep(0.7 - 0.45 * uCover, 0.95 - 0.35 * uCover, n);
  a = mix(a, 1.0, step(0.99, uCover));
  float relief = 0.6 * (texture(uNoise, vec3(q + uSun.xz * 0.006, 0.2)).r - texture(uNoise, vec3(q, 0.2)).r) + 0.25 * (texture(uNoise, vec3(q * 3.1 + uSun.xz * 0.012, 0.55)).b - texture(uNoise, vec3(q * 3.1, 0.55)).b);
  vec3 c = uCloudColor * dayLight() * clamp(0.86 - relief * 1.6, 0.35, 1.1);
  float far = 1.0 - exp(-dist / 90000.0);
  c = mix(c, uHorizon * dayLight(), far * 0.6);
  gl_FragColor = vec4(shoulder(c), a * uShow * 0.94 * smoothstep(40.0, 500.0, dist) * (1.0 - smoothstep(60000.0, 190000.0, dist)));
  #include <logdepthbuf_fragment>
}
`;
