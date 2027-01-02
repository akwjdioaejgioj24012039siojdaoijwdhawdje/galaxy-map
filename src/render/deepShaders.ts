import { FOIL, GLASS, LAMP, METAL, PAINT } from './shipShaders';

/** Water, and what is in it. Nothing here writes its own depth, as the map's other materials do: then hidden parts of a wreck cost nothing, and a few hundred metres need no logarithm.
 * The scene is in metres round the submersible, y up; the sea's surface lies `uDepth` over it. Colours are ready for the screen after `film`. */

/** What a surface is made of, over the kinds that the ships have. */
export const [RUST, PLANKS, SILT, SKIN_WET, RUSTICLE, PALE] = [20, 21, 22, 23, 24, 25];

export const WAVES: readonly (readonly [x: number, z: number, size: number, speed: number])[] = [[0.11, 0.05, 1, 1.05], [-0.09, 0.19, 0.55, 1.42], [0.31, -0.17, 0.3, 1.86], [0.24, 0.52, 0.16, 2.37], [-0.83, 0.41, 0.075, 3.0]];
/** Height of the sea there, as the shaders have it. */
export const waveAt = (x: number, z: number, time: number, rough: number): number => rough * WAVES.reduce((s, [a, b, h, w]) => s + h * Math.sin(a * x + b * z + w * time), 0);

const WATER = /* glsl */ `
precision highp sampler3D;
uniform sampler3D uNoise;
uniform float uTime, uDepth, uRough;   // seconds, metres of water over the submersible, height of the waves
uniform vec3 uDown, uWater, uClear;    // daylight from above; colour of the water sideways; how fast it swallows light, per metre
uniform vec3 uSun;                     // where the sun is, over the water
uniform float uGrey;                   // 0: a clear sky, 1: overcast
uniform vec3 uLampAt, uLampDir;
uniform float uLamp, uBeam;             // how bright they are, and how much of their beam shows
uniform vec2 uFlood;                   // light to see a whole wreck or a small animal by: strength, reach
uniform vec3 uFloodAt;
float sq(float x) { return x * x; }
vec3 film(vec3 c) {
  c = 1.0 - exp(-max(c, 0.0) * 1.05);
  float l = dot(c, vec3(0.3, 0.55, 0.15));
  return clamp(mix(vec3(l), c, 1.1), 0.0, 1.0);
}
const vec3 FADE = vec3(0.17, 0.046, 0.021);  // of daylight, per metre down
float wave(vec2 p) {
  float h = 0.0;
${WAVES.map(([a, b, h, w]) => `  h += ${h.toFixed(4)} * sin(dot(p, vec2(${a.toFixed(3)}, ${b.toFixed(3)})) + ${w.toFixed(3)} * uTime);`).join('\n')}
  return h * uRough;
}
vec2 slope(vec2 p) {
  vec2 s = vec2(0.0);
${WAVES.map(([a, b, h, w]) => `  s += ${h.toFixed(4)} * vec2(${a.toFixed(3)}, ${b.toFixed(3)}) * cos(dot(p, vec2(${a.toFixed(3)}, ${b.toFixed(3)})) + ${w.toFixed(3)} * uTime);`).join('\n')}
  return s * uRough;
}
vec3 sunIn() { return normalize(vec3(uSun.x * 0.75, sqrt(1.0 - 0.5625 * (1.0 - uSun.y * uSun.y)), uSun.z * 0.75)); }
vec3 dayAt(float y) { return uDown * exp(clamp(y, -50.0, min(60.0, uDepth)) * FADE); }
vec3 lampAt(vec3 p) {
  vec3 d = p - uLampAt;
  float r2 = dot(d, d), r = sqrt(r2);
  float c = dot(d, uLampDir) / max(r, 1e-3);
  float cone = 0.9 * smoothstep(0.45, 0.93, c) + 0.1 * smoothstep(-0.5, 0.6, c) + 0.03;
  return vec3(1.0, 0.97, 0.90) * uLamp * cone * 26.0 / (r2 + 5.0) * exp(-r * (uClear + vec3(0.03, 0.008, 0.004)));
}
// the lamps' beam, seen from the side, up to 'far'
vec3 beam(vec3 o, vec3 d, float far, float grain) {
  if (uLamp < 0.01) return vec3(0.0);
  float near = dot(uLampAt - o, d);
  float D = max(0.35, length(o + d * near - uLampAt));
  float a = atan(-near / D), b = atan((min(far, 90.0) - near) / D);
  vec3 s = vec3(0.0);
  for (int i = 0; i < 9; i++) {
    float t = D * tan(mix(a, b, (float(i) + grain) / 9.0));
    vec3 p = o + d * (near + t);
    s += lampAt(p) * (D * D + t * t) / D * exp(-max(0.0, near + t) * uClear);
  }
  return s * uBeam * (b - a) / 9.0 * vec3(0.0065, 0.0085, 0.0095);
}
// the water itself in that direction
vec3 waterTo(vec3 d) {
  return uWater * exp(clamp(d.y * 1.25 + 0.3 * max(0.0, dot(d, sunIn())), -1.5, 0.95));
}
vec3 skyTo(vec3 d) {
  float y = max(d.y, 0.0);
  vec3 blue = mix(vec3(1.0, 1.18, 1.35), vec3(0.24, 0.56, 1.15), 1.0 - exp(-y * 3.4));
  vec3 grey = mix(vec3(0.98, 1.05, 1.1), vec3(0.58, 0.68, 0.78), sqrt(y));
  vec3 c = mix(blue, grey, uGrey);
  float s = max(dot(d, uSun), 0.0);
  c += vec3(1.0, 0.86, 0.62) * (0.25 * pow(s, 9.0) + 0.5 * pow(s, 90.0)) * (1.0 - 0.75 * uGrey);
  c += vec3(1.0, 0.95, 0.84) * smoothstep(0.99955, 0.9998, s) * 9.0 * (1.0 - uGrey);
  if (y > 0.012) {
    vec2 q = d.xz / (y + 0.09);
    float n = texture(uNoise, vec3(q * 0.09 + uTime * 0.0006, 0.3)).r * 0.65 + texture(uNoise, vec3(q * 0.31, 0.7)).b * 0.35;
    float cloud = smoothstep(mix(0.46, 0.3, uGrey), mix(0.68, 0.72, uGrey), n) * smoothstep(0.012, 0.16, y);
    float body = texture(uNoise, vec3(q * 0.09 + uSun.xz * 0.05, 0.42)).r;
    c = mix(c, mix(vec3(1.9, 1.85, 1.8), vec3(0.85, 0.95, 1.08), smoothstep(0.35, 0.8, body)) * mix(1.0, 0.86, uGrey), cloud * 0.85);
  }
  return c;
}
float caustic(vec3 p) {
  vec2 q = (p.xz - sunIn().xz / sunIn().y * p.y) * 0.17;
  float a = texture(uNoise, vec3(q, uTime * 0.035)).g, b = texture(uNoise, vec3(q.yx * 1.37 + 0.4, uTime * 0.043)).g;
  return pow(min(a, b) * 1.55, 4.0);
}`;

const WET = /* glsl */ `
float grainAt(vec2 f) { return fract(52.9829189 * fract(dot(f, vec2(0.06711056, 0.00583715)))); }
vec3 wet(vec3 col, vec3 p) {
  vec3 d = p - cameraPosition;
  float far = length(d);
  d /= far;
  vec3 k = exp(-far * uClear);
  return col * k + waterTo(d) * (1.0 - k) + beam(cameraPosition, d, far, grainAt(gl_FragCoord.xy));
}`;

/** Sky, sea and open water behind everything. */
export const SEA_V = /* glsl */ `
out vec2 vQ;
void main() { vQ = position.xy; gl_Position = vec4(position.xy, 1.0, 1.0); }`;
export const SEA_F = /* glsl */ `
#include <common>
uniform vec3 uRayF, uRayX, uRayY;
uniform float uPx;
in vec2 vQ;
out vec4 outColor;
${WATER}${WET}
vec3 normalAt(vec2 p, float t) {
  vec2 s = slope(p);
  float fine = exp(-t * uPx * 9.0);
  vec3 a = texture(uNoise, vec3(p * 0.055 + uTime * 0.011, uTime * 0.06)).rgb - 0.5, b = texture(uNoise, vec3(p.yx * 0.23 - uTime * 0.02, uTime * 0.11)).rba - 0.5;
  s += (a.xz * 0.42 + b.xy * 0.34 * fine) * (0.35 + uRough) * exp(-t * 0.0012);
  return normalize(vec3(-s.x, 1.0, -s.y));
}
void main() {
  vec3 d = normalize(uRayF + uRayX * vQ.x + uRayY * vQ.y), o = cameraPosition;
  float grain = grainAt(gl_FragCoord.xy);
  vec3 start = o + d * 0.3;
  bool under = start.y - uDepth < wave(start.xz);
  vec3 col;
  if (!under) {
    col = skyTo(d);
    if (d.y < 0.0) {
      float t = min(6000.0, (o.y - uDepth) / -d.y);
      for (int i = 0; i < 5; i++) {
        vec3 p = o + d * t;
        t = clamp(t + (p.y - uDepth - wave(p.xz)) / max(0.05, -d.y) * 0.7, 0.0, 6000.0);
      }
      vec3 p = o + d * t;
      vec3 n = normalAt(p.xz, t);
      float f = 0.02 + 0.98 * pow(1.0 - clamp(dot(n, -d), 0.0, 1.0), 5.0);
      vec3 r = reflect(d, n);
      r.y = abs(r.y) + 0.02;
      vec3 deep = mix(vec3(0.01, 0.17, 0.36), vec3(0.05, 0.14, 0.17), uGrey);
      vec3 thin = mix(vec3(0.03, 0.50, 0.58), vec3(0.10, 0.28, 0.28), uGrey);
      float crest = smoothstep(-0.2, 1.3, wave(p.xz) / max(uRough, 0.01) + dot(n, vec3(0.5, 0.0, 0.5)));
      vec3 sea = mix(deep, thin, crest * 0.45) * (0.75 + 0.4 * max(dot(n, uSun), 0.0));
      sea = mix(sea, skyTo(normalize(r)) * 0.94, min(f, 0.85));
      float foam = smoothstep(0.66, 0.86, texture(uNoise, vec3(p.xz * 0.045, uTime * 0.02)).g * (0.62 + 0.5 * crest)) * smoothstep(0.35, 0.65, texture(uNoise, vec3(p.xz * 0.6, uTime * 0.1)).r);
      sea = mix(sea, vec3(0.88, 0.93, 0.95), foam * uRough * 0.9 * exp(-t * 0.004));
      col = mix(skyTo(normalize(vec3(d.x, 0.012, d.z))), sea, exp(-t * mix(0.00045, 0.0011, uGrey)));
    }
  } else {
    col = waterTo(d);
    float up = uDepth - o.y;
    if (d.y > 0.02 && up < 130.0) {
      float t = max(0.0, up) / d.y;
      for (int i = 0; i < 3; i++) { vec3 q = o + d * t; t = max(0.0, t + (uDepth + wave(q.xz) - q.y) / max(0.12, d.y) * 0.7); }
      vec3 p = o + d * t;
      vec3 n = normalAt(p.xz, t * 0.12);
      vec3 out_ = refract(d, -n, 1.33);
      vec3 mirror = reflect(d, -n);
      float through = dot(out_, out_) > 0.0 ? 1.0 - pow(1.0 - clamp(out_.y, 0.0, 1.0), 4.0) : 0.0;
      vec3 seen = mix(waterTo(mirror) * 0.9, skyTo(normalize(out_ + vec3(0.0, 1e-4, 0.0))) * 0.72, through);
      vec3 k = exp(-t * uClear * 1.25);
      col = seen * k + col * (1.0 - k);
    }
    // shafts of sunlight
    float shafts = exp(-uDepth * 0.016) * (1.0 - 0.8 * uGrey) * step(0.5, uDepth);
    if (shafts > 0.02) {
      vec3 s = sunIn();
      float sum = 0.0;
      for (int i = 0; i < 7; i++) {
        float t = 2.0 + (float(i) + grain) * 6.5;
        vec3 p = o + d * t;
        if (p.y > uDepth) break;
        vec2 q = p.xz - s.xz / s.y * p.y;
        sum += smoothstep(0.52, 0.9, texture(uNoise, vec3(q * 0.032, uTime * 0.016)).r * 0.6 + texture(uNoise, vec3(q * 0.11, uTime * 0.03)).b * 0.4) * exp(-t * 0.035);
      }
      col += uWater * sum * shafts * (0.35 + 1.5 * pow(max(dot(d, s), 0.0), 3.0)) * 0.9;
    }
    col += beam(o, d, 90.0, grain);
  }
  col = film(col);
  outColor = vec4(col + (grain - 0.5) / 200.0, 1.0);
}`;

/** How each creature moves, for 'uMode'. */
export const MOVE = { still: 0, fish: 1, wings: 2, bell: 3, arms: 4, whale: 5, dumbo: 6, legs: 7 } as const;
const SWIM = /* glsl */ `
uniform int uMode;
uniform vec4 uSwim;  // how far, how many waves in it, how fast, length of the body
vec3 swim(vec3 p, float phase) {
  float w = uTime * uSwim.z + phase, L = uSwim.w;
  if (uMode == 1) { float k = 0.5 - p.x / L; p.z += uSwim.x * k * k * sin(w - k * uSwim.y); }
  else if (uMode == 2) { float k = abs(p.z) / L; p.y += uSwim.x * k * k * sin(w - k * uSwim.y); }
  else if (uMode == 3) {
    float beat = sin(w), k = clamp(-p.y / L, 0.0, 1.0);
    p.xz *= 1.0 + uSwim.x * beat * (1.0 - 0.6 * k);
    p.y *= 1.0 - 0.5 * uSwim.x * beat;
    p.xz += k * k * L * 0.16 * vec2(sin(w * 0.5 - k * uSwim.y), cos(w * 0.43 - k * uSwim.y));
  }
  else if (uMode == 4) { float k = clamp(-p.x / L, 0.0, 1.0); p.yz += k * k * uSwim.x * vec2(sin(w - k * uSwim.y + p.z * 2.0), cos(w * 0.8 - k * uSwim.y + p.y * 2.0)); }
  else if (uMode == 5) { float k = clamp(0.3 - p.x / L, 0.0, 1.0); p.y += uSwim.x * k * k * sin(w - k * uSwim.y); }
  else if (uMode == 6) {
    float ear = max(0.0, abs(p.z) - 0.1) * step(0.02, p.y), k = clamp(-p.y / L, 0.0, 1.0);
    p.y += ear * uSwim.x * sin(w);
    p.xz *= 1.0 + 0.16 * k * sin(w * 0.5 + 1.0);
  }
  else if (uMode == 7) { float k = max(0.0, -p.y / L); p.x += k * uSwim.x * sin(w * 3.0 + p.x * uSwim.y / L); }
  return p;
}`;

/** Everything solid: the submersible, rock, rust and most animals. With 'FLOCK' many at once. */
export const SOLID_V = /* glsl */ `
#include <common>
in vec4 aColor;
in float aOpen;
#ifdef FLOCK
in vec4 aAt;   // where, and a number of its own
in vec4 aTurn; // the three sizes, and the turn about the vertical
#endif
uniform float uTime;
out vec3 vP, vN, vO;
out vec4 vC;
out float vOpen;
${SWIM}
void main() {
  vec3 p = position, n = normal;
  float own = 0.0;
  vO = position;
#ifdef FLOCK
  own = aAt.w;
  p = swim(p, own * 6.283) * aTurn.xyz;
  float s = sin(aTurn.w), c = cos(aTurn.w);
  p = vec3(c * p.x + s * p.z, p.y, c * p.z - s * p.x) + aAt.xyz;
  n = normalize(n / aTurn.xyz);
  n = vec3(c * n.x + s * n.z, n.y, c * n.z - s * n.x);
  vO += aAt.xyz;
#else
  p = swim(p, 0.0);
#endif
  vec4 w = modelMatrix * vec4(p, 1.0);
  vP = w.xyz;
  vN = mat3(modelMatrix) * n;
  vC = aColor;
  vOpen = aOpen;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
export const SOLID_F = /* glsl */ `
#include <common>
in vec3 vP, vN, vO;
in vec4 vC;
in float vOpen;
out vec4 outColor;
uniform float uShow;
uniform float uGlass;  // lit from inside
uniform vec2 uFill;    // some light of its own, and how much it gets of the light for the wreck
${WATER}${WET}
vec3 bump(vec3 n, vec3 at, float much) {
  vec3 k = texture(uNoise, at).rbg - 0.5;
  return normalize(n + (k - n * dot(k, n)) * much);
}
void main() {
  vec3 n = normalize(vN);
  if (!gl_FrontFacing) n = -n;
  vec3 v = cameraPosition - vP;
  float far = length(v);
  v /= far;
#ifdef FADES
  if (grainAt(gl_FragCoord.xy) > uShow) discard;
#endif
  float kind = floor(vC.a + 0.5), px = length(fwidth(vO));
  vec3 c = vC.rgb;
  float rough = 0.5, metal = 0.0, wrap = 0.0;
  vec3 glow = vec3(0.0);
  if (kind == ${RUST}.0) {
    // plates of steel under a hundred years of rust that runs down in streaks
    float run = texture(uNoise, vec3(vO.x * 0.22, vO.y * 0.022, vO.z * 0.22)).r, fine = texture(uNoise, vec3(vO.x * 0.9, vO.y * 0.11, vO.z * 0.9)).b, spots = texture(uNoise, vO * 0.07).g;
    vec3 r = mix(vec3(0.115, 0.052, 0.027), vec3(0.34, 0.155, 0.06), smoothstep(0.3, 0.72, run * 0.6 + fine * 0.4));
    r = mix(r, vec3(0.46, 0.27, 0.12), smoothstep(0.62, 0.86, fine) * 0.6);
    r = mix(r, vec3(0.075, 0.075, 0.07), smoothstep(0.52, 0.8, spots) * 0.75);
    c = r * (0.55 + 0.9 * c);
    // silt lies on all that faces up
    float dust = texture(uNoise, vO.zxy * 0.83).r;
    c = mix(c, vec3(0.37, 0.35, 0.29) * (0.72 + 0.5 * dust), smoothstep(0.45, 0.9, n.y) * (0.3 + 0.6 * smoothstep(0.35, 0.65, run * 0.6 + dust * 0.4)));
    vec2 plate = abs(fract(vec2(vO.x / 9.1 + 0.5 * step(0.5, fract(vO.y / 3.6)), vO.y / 1.8)) - 0.5);
    float seam = (1.0 - smoothstep(0.05, 0.4, px)) * smoothstep(0.47, 0.495, max(plate.x * 1.008, plate.y));
    c *= 1.0 - 0.45 * seam;
    n = bump(n, vec3(vO.x * 0.35, vO.y * 0.06, vO.z * 0.35), 0.9);
    n = bump(n, vec3(vO.x * 1.3, vO.y * 0.3, vO.z * 1.3), 0.8 * (1.0 - smoothstep(0.1, 0.6, px)));
    rough = 0.85;
  } else if (kind == ${PLANKS}.0) {
    float l = vO.z * 7.0;
    float gone = smoothstep(0.42, 0.6, texture(uNoise, vec3(vO.xz * 0.06, 0.2)).r), line = smoothstep(0.38, 0.5, abs(fract(l) - 0.5)) * (1.0 - smoothstep(0.02, 0.09, px));
    c = mix(vec3(0.19, 0.15, 0.10), vec3(0.16, 0.085, 0.045), gone) * (0.7 + 0.6 * texture(uNoise, vec3(vO.x * 0.3, floor(l) * 0.37, 0.0)).r) * (1.0 - 0.6 * line);
    c = mix(c, vec3(0.37, 0.35, 0.29), 0.65 * smoothstep(0.4, 0.7, texture(uNoise, vO * 0.13).b));
    n = bump(n, vO * 0.5, 0.5);
    rough = 0.9;
  } else if (kind == ${SILT}.0) {
    vec3 o = mat3(0.80, 0.36, 0.48, -0.60, 0.48, 0.64, 0.0, -0.80, 0.60) * vO;
    float a = texture(uNoise, o * 0.045).r, b = texture(uNoise, o * 0.31).b, s = texture(uNoise, o.zxy * 1.7).r;
    c *= 0.62 + 0.45 * a + 0.3 * b;
    c *= 1.0 - 0.35 * smoothstep(0.66, 0.8, s) * (1.0 - smoothstep(0.01, 0.12, px));
    n = bump(n, o * 0.13, 0.55);
    n = bump(n, o.yzx * 0.8, 0.6 * (1.0 - smoothstep(0.04, 0.35, px)));
    n = bump(n, o.zxy * 3.1, 0.5 * (1.0 - smoothstep(0.01, 0.08, px)));
    rough = 1.0;
  } else if (kind == ${RUSTICLE}.0) { c *= 0.6 + 0.8 * texture(uNoise, vO * 0.6).r; rough = 0.9; wrap = 0.35; }
  else if (kind == ${SKIN_WET}.0) { c *= 0.86 + 0.3 * texture(uNoise, vO * 0.9).r; rough = 0.42; wrap = 0.25; }
  else if (kind == ${PALE}.0) { rough = 0.35; wrap = 0.6; }
  else if (kind == ${METAL}.0) { metal = 0.6; rough = 0.35; }
  else if (kind == ${FOIL}.0) { metal = 0.85; rough = 0.3; c *= 0.8 + 0.4 * texture(uNoise, vO * 0.5).r; }
  else if (kind == ${GLASS}.0) { metal = 0.0; rough = 0.08; c = vec3(0.01); glow = vec3(1.0, 0.7, 0.4) * uGlass * pow(max(dot(n, v), 0.0), 6.0) * 0.55; }
  else if (kind == ${LAMP}.0) glow = vec3(1.0, 0.97, 0.9) * (0.08 + 5.0 * min(uLamp, 1.2));
  else if (kind == ${PAINT}.0) { c *= 0.93 + 0.14 * texture(uNoise, vO * 0.35).r; rough = 0.34; }
  float open_ = mix(0.25, 1.0, vOpen);
  // over the water: the sun and the sky
  float air = smoothstep(-0.05, 0.1, vP.y - uDepth - wave(vP.xz));
  vec3 s = air > 0.5 ? uSun : sunIn();
  vec3 day = mix(dayAt(vP.y), vec3(1.5, 1.42, 1.3) * (1.0 - 0.6 * uGrey), air);
  float ripple = uDepth < 60.0 ? mix(1.0, 0.55 + 1.3 * caustic(vP), exp(-max(0.0, uDepth - vP.y) * 0.05) * (1.0 - air) * (1.0 - uGrey)) : 1.0;
  float nl = clamp((dot(n, s) + wrap) / (1.0 + wrap), 0.0, 1.0);
  vec3 fill = mix(waterTo(vec3(0.0, n.y, 0.0)), skyTo(vec3(0.0, 0.25, 1.0)) * (0.35 + 0.35 * n.y), air);
  vec3 light = day * nl * ripple * (1.0 - 0.5 * uGrey) + fill * 0.9 * open_;
  // the lamps, and the light for a whole wreck
  vec3 to = uLampAt - vP;
  vec3 ld = normalize(to);
  vec3 lamp = lampAt(vP);
  light += lamp * clamp((dot(n, ld) + wrap) / (1.0 + wrap), 0.0, 1.0);
  if (uFlood.x > 0.0) {
    float reach = exp(-sq(distance(vP, uFloodAt) / uFlood.y));
    light += vec3(0.62, 0.86, 1.0) * uFlood.x * uFill.y * reach * (0.14 + 0.5 * max(dot(n, normalize(vec3(-0.45, 0.8, 0.4))), 0.0) + 0.42 * max(dot(n, v), 0.0)) * open_;
  }
  light += vec3(0.6, 0.85, 1.0) * uFill.x * (0.3 + 0.7 * max(dot(n, v), 0.0)) * open_;
  vec3 f0 = mix(vec3(0.03), c, metal);
  vec3 h = normalize(s + v), hl = normalize(ld + v);
  float a2 = sq(rough * rough), nv = max(dot(n, v), 1e-3);
  float d1 = a2 / (3.1416 * sq(sq(max(dot(n, h), 0.0)) * (a2 - 1.0) + 1.0)), d2 = a2 / (3.1416 * sq(sq(max(dot(n, hl), 0.0)) * (a2 - 1.0) + 1.0));
  vec3 fr = f0 + (max(vec3(1.0 - rough), f0) - f0) * pow(1.0 - nv, 5.0);
  vec3 r = reflect(-v, n);
  vec3 col = c * (1.0 - metal) * light;
  col += fr * ((air > 0.5 ? skyTo(vec3(r.x, abs(r.y), r.z)) : waterTo(r)) * open_ + day * min(d1, 4.0) * 0.25 * nl * ripple + lamp * min(d2, 6.0) * 0.25);
  col += glow;
  float alpha = 1.0;
  float eyeIn = step(cameraPosition.y - uDepth, wave(cameraPosition.xz));
  if (eyeIn > 0.5) col = air > 0.5 ? col : wet(col, vP);
  else if (air < 0.5) {
    // looking down into the sea at it
    float below = max(0.0, uDepth + wave(vP.xz) - vP.y) / max(0.15, v.y);
    float side_ = clamp(v.y + 0.06 * (texture(uNoise, vec3(vP.xz * 0.3, uTime * 0.2)).r - 0.5), 0.0, 1.0);
    alpha = exp(-below * 0.32) * (1.0 - min(0.96, 0.02 + 0.98 * pow(1.0 - side_, 4.0)));
    col *= vec3(0.55, 0.9, 0.95);
  }
  outColor = vec4(film(col) * alpha, alpha);
}`;

/** Jellyfish and other clear things: light that shines through them, and their own glow. */
export const CLEAR_F = /* glsl */ `
#include <common>
in vec3 vP, vN, vO;
in vec4 vC;
in float vOpen;
out vec4 outColor;
uniform float uShow, uOwn;
${WATER}${WET}
void main() {
  vec3 n = normalize(vN), v = cameraPosition - vP;
  float far = length(v);
  v /= far;
  float rim = pow(1.0 - abs(dot(n, v)), 1.6);
  float thick = vC.a * (0.16 + 0.84 * rim);
  vec3 light = dayAt(vP.y) * 0.9 + lampAt(vP) * 1.1 + uFlood.x * 0.3;
  float pulse = 0.55 + 0.45 * sin(uTime * 1.7 - vO.y * 2.2 + atan(vO.z, vO.x) * 3.0);
  vec3 col = vC.rgb * light * thick + vC.rgb * uOwn * pulse * (0.15 + rim) * vC.a;
  vec3 k = exp(-far * uClear);
  outColor = vec4(film(col * k) * uShow, clamp(thick * 0.45, 0.0, 1.0) * uShow * k.g);
}`;

/** Drifting specks. The box of them goes along with the camera. */
export const SNOW_V = /* glsl */ `
#include <common>
uniform vec3 uShift;
uniform float uBox, uSize, uSparks;
out vec3 vL;
${WATER}
void main() {
  vec3 seed = position;
  float own = fract(seed.x * 91.7 + seed.y * 37.1);
  vec3 q = seed * uBox + uShift * (0.85 + 0.3 * own) + 0.5 * vec3(sin(uTime * 0.21 + own * 40.0), 0.0, cos(uTime * 0.17 + own * 70.0));
  vec3 p = mod(q - cameraPosition, uBox) - 0.5 * uBox + cameraPosition;
  float far = distance(p, cameraPosition);
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float big = own * own * own;
  gl_PointSize = clamp(uSize * (0.006 + 0.022 * big) / max(0.3, far), 1.0, 14.0);
  float thin = min(1.0, uSize * (0.006 + 0.022 * big) / max(0.3, far));
  vec3 k = exp(-far * uClear);
  float edge = (1.0 - smoothstep(0.36, 0.5, far / uBox)) * smoothstep(0.35, 1.2, far);
  vL = (dayAt(p.y) * 0.35 + lampAt(p) * 1.1 + vec3(0.5, 0.75, 0.9) * uFlood.x * 0.14) * k * edge * thin;
  // a few of them are alive and flash
  float flash = pow(max(0.0, sin(uTime * (0.35 + own) + own * 200.0)), 24.0) * step(0.9, fract(own * 57.3));
  vL += vec3(0.12, 0.62, 1.0) * flash * uSparks * k * edge * 2.2;
  if (p.y > uDepth - 0.2) vL = vec3(0.0);
}`;
export const SNOW_F = /* glsl */ `
#include <common>
in vec3 vL;
out vec4 outColor;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r = dot(q, q);
  if (r > 1.0) discard;
  outColor = vec4(1.0 - exp(-vL * (1.0 - r)), 0.0);
}`;

/** Clouds of silt. */
export const CLOUD_V = /* glsl */ `
#include <common>
in vec4 aAt;
in vec2 aLook;  // how dense, a number of its own
out vec2 vQ;
out vec3 vP;
flat out vec2 vLook;
void main() {
  vQ = position.xy;
  vLook = aLook;
  vec3 r = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), u = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vP = aAt.xyz + (r * position.x + u * position.y) * aAt.w;
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`;
export const CLOUD_F = /* glsl */ `
#include <common>
in vec2 vQ;
in vec3 vP;
flat in vec2 vLook;
out vec4 outColor;
${WATER}${WET}
void main() {
  float n = texture(uNoise, vec3(vQ * 0.28 + vLook.y * 7.0, vLook.y + uTime * 0.02)).r;
  float a = vLook.x * (1.0 - smoothstep(0.25, 1.0, length(vQ) + (n - 0.5) * 0.9));
  if (a < 0.01) discard;
  vec3 c = vec3(0.42, 0.37, 0.28) * (lampAt(vP) * 0.7 + uFlood.x * vec3(0.3, 0.42, 0.5) + uWater);
  outColor = vec4(film(wet(c, vP)) * a, a);
}`;

/** The sea floor with the water taken away. Kilometres. */
export const RELIEF_V = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
in float aDeep;
out vec3 vN, vP;
out float vDeep;
void main() {
  vDeep = aDeep;
  vN = normal;
  vP = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
}`;
export const RELIEF_F = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
precision highp sampler3D;
uniform sampler3D uNoise;
uniform vec2 uRange;  // the least and the greatest depth
in vec3 vN, vP;
in float vDeep;
out vec4 outColor;
float sq(float x) { return x * x; }
void main() {
  #include <logdepthbuf_fragment>
  float k = clamp((vDeep - uRange.x) / (uRange.y - uRange.x), 0.0, 1.0);
  vec3 c = mix(vec3(0.62, 0.60, 0.50), vec3(0.17, 0.42, 0.46), smoothstep(0.0, 0.34, k));
  c = mix(c, vec3(0.06, 0.20, 0.38), smoothstep(0.28, 0.62, k));
  c = mix(c, vec3(0.05, 0.05, 0.17), smoothstep(0.58, 0.97, k));
  vec3 g = texture(uNoise, vP * 0.06).rgb - 0.5;
  vec3 n = normalize(vN + g * 0.22);
  float l = max(dot(n, normalize(vec3(-0.6, 0.62, -0.5))), 0.0);
  vec3 v = normalize(cameraPosition - vP);
  vec3 col = c * (0.24 + 1.25 * l) + vec3(0.25, 0.45, 0.65) * 0.16 * pow(1.0 - max(dot(n, v), 0.0), 3.0);
  // lines of equal depth, one each kilometre
  float q = vDeep / 1000.0, w = fwidth(q);
  col *= 1.0 - 0.35 * (1.0 - smoothstep(0.0, 1.4, abs(fract(q - 0.5) - 0.5) / max(w, 1e-4))) * (1.0 - smoothstep(0.15, 0.5, w));
  float edge = max(abs(vP.x), abs(vP.z));
  col *= (1.0 - smoothstep(118.0, 130.5, edge));
  outColor = vec4(1.0 - exp(-col * 1.25), 1.0);
}`;

/** From inside: the round window, and the dark round it. */
export const PORT_F = /* glsl */ `
#include <common>
uniform vec2 uView, uMid;   // size of the picture, and the middle of it that is free
uniform float uShow, uTime;
in vec2 vQ;
out vec4 outColor;
void main() {
  float wide = uView.x / uView.y;
  float R = min(1.1, 0.97 * wide * (1.0 - abs(uMid.x)));
  vec2 q = (vQ - uMid) * vec2(wide, 1.0);
  float r = length(q) / R, a = atan(q.y, q.x);
  float w = fwidth(r) * 1.5;
  float wall = smoothstep(1.0 - w, 1.0 + w, r);
  // the thick edge of the window shows a bent, bright ring
  vec3 c = vec3(0.0);
  float ring = smoothstep(0.86, 1.0, r) * (1.0 - wall);
  float dark = ring * 0.75;
  c += vec3(0.25, 0.4, 0.5) * 0.10 * smoothstep(0.9, 0.97, r) * (1.0 - smoothstep(0.97, 0.985, r));
  // steel round it, with bolts, lit by small lamps inside
  float lit = 0.35 + 0.65 * smoothstep(-0.6, 1.0, sin(a + 0.6));
  vec3 steel = vec3(0.105, 0.112, 0.12) * lit * (1.0 - 0.5 * smoothstep(1.0, 1.9, r));
  steel *= 1.0 + 0.8 * exp(-abs(r - 1.02) * 60.0) + 0.35 * exp(-abs(r - 1.13) * 90.0) - 0.5 * exp(-abs(r - 1.145) * 90.0);
  vec2 b = vec2((fract(a / 6.2831853 * 18.0) - 0.5) * 6.2831853 / 18.0 * 1.075, r - 1.075);
  float bolt = length(b);
  steel = mix(steel, vec3(0.19, 0.195, 0.2) * (0.6 + 9.0 * b.y + lit * 0.5), 1.0 - smoothstep(0.019, 0.019 + w, bolt));
  steel *= 1.0 - 0.55 * smoothstep(0.019, 0.022, bolt) * (1.0 - smoothstep(0.022, 0.034, bolt));
  c = mix(c, steel, wall);
  // a faint mirror of the inside
  float shine = (1.0 - smoothstep(0.0, 0.35, abs(length(q - vec2(-0.35, 0.5) * R) - 0.3) * 6.0)) * 0.02 * (1.0 - wall);
  outColor = vec4((c + shine) * uShow, max(wall, dark) * uShow);
}`;
