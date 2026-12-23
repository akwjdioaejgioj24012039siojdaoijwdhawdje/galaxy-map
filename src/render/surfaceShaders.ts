/** Shaders of the walk on the ground: sky, ground, rocks, liquid and their shadows. World units are metres, Y is up. */

const AIR = /* glsl */ `
uniform vec3 uSun;       // toward the star
uniform vec3 uSunColor;
uniform float uSunSize;  // angular radius, rad
uniform float uDensity;
uniform vec3 uZenith, uHorizon, uSunset;
uniform float uClouds;
uniform vec3 uCloudColor;
float sq(float x) { return x * x; }
float dayLight() { return smoothstep(-0.2, 0.12, uSun.y); }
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
  return c * uDensity;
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
varying vec3 vDir;
${AIR}
void main() {
  vec3 d = normalize(vDir);
  float day = dayLight();
  vec3 col = airColor(d);
  float cover = uDensity * day * 0.92;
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
  vec3 amb = mix(uHorizon, uZenith, 0.35 * up) * uDensity * day * (0.3 + 0.42 * up + 0.35 * thick);
  // light thrown back by the ground around you, and enough starlight to find your way
  vec3 bounce = uSunColor * 0.045 * high * (1.0 - 0.5 * n.y);
  return uSunColor * warm * direct * 1.5 + amb + bounce + uGlow * (0.15 + max(dot(n, uGlowDir), 0.0)) + vec3(0.018, 0.02, 0.026);
}
vec3 haze(vec3 c, vec3 p, float dist) {
  if (uDensity <= 0.0) return c;
  vec3 d = (p - uEye) / max(dist, 1e-3);
  float a = 1.0 - exp(-pow(dist * uFog, 1.15));
  return mix(c, airColor(normalize(vec3(d.x, max(d.y, 0.0) + 0.01, d.z))), a * min(1.0, uDensity * 1.3) * mix(0.25, 1.0, dayLight()));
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

export const LIQUID_V = /* glsl */ `
${HEAD_V}
varying vec3 vP;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vP = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * vec4(bent(w.xyz), 1.0);
  #include <logdepthbuf_vertex>
}
`;

export const LIQUID_F = /* glsl */ `
${HEAD_F}
${LIT}
uniform float uTime, uLava, uFrozen;
uniform vec3 uDeep, uShallow;
varying vec3 vP;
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
    float f = 0.02 + 0.98 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
    vec3 r = reflect(-v, n);
    r.y = abs(r.y);
    vec3 sky = airColor(normalize(r));
    vec3 body = mix(uShallow, uDeep, 0.35 + 0.65 * smoothstep(0.0, 0.5, v.y)) * (light(vec3(0.0, 1.0, 0.0), 1.0));
    vec3 c = mix(body, sky, min(f, 0.85));
    vec3 hv = normalize(uSun + v);
    c += uSunColor * (pow(max(dot(n, hv), 0.0), 380.0) * 2.2 + pow(max(dot(n, hv), 0.0), 40.0) * 0.12) * smoothstep(-0.01, 0.04, uSun.y) * (1.0 - 0.95 * step(0.99, uClouds));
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
