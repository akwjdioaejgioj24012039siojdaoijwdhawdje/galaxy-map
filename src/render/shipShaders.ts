import { HEAD_F, HEAD_V, LIT, SHADOW_F } from './surfaceShaders';

/** Kinds of surface, in the fourth value of aColor. */
export const [PAINT, LAMP, GLASS, METAL, NOZZLE] = [0, 1, 2, 3, 4];
/** Where the engines end, and how wide they are there. */
export const ENGINE = { x: 1.78, y: 0.16, z: 4.3, r: 0.37 };

const n = (v: number): string => v.toFixed(3);

export const SHIP_V = /* glsl */ `
${HEAD_V}
attribute vec4 aColor;
varying vec3 vP;
varying vec3 vN;
varying vec3 vO;
varying vec3 vNo;
varying vec4 vColor;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vP = w.xyz;
  vO = position;
  vNo = normal;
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
varying vec3 vNo;
varying vec4 vColor;
// 1 on a band from a to b, with edges as sharp as the screen allows
float band(float v, float a, float b, float w) { return smoothstep(a - w, a + w, v) * (1.0 - smoothstep(b - w, b + w, v)); }
float cell(vec2 c) { return fract(sin(dot(c, vec2(12.9898, 78.233))) * 43758.5453); }
// seams between panels in rows of different lengths: x the seam, y a number for each panel
vec2 panels(vec2 p, float px) {
  float row = floor(p.y);
  float along = p.x * (0.6 + 0.5 * cell(vec2(row, 3.0))) + cell(vec2(row, 7.0)) * 5.0;
  vec2 f = vec2(fract(along), fract(p.y));
  vec2 e = min(f, 1.0 - f);
  float w = px + 0.009;
  float seam = 1.0 - min(smoothstep(w * 0.35, w, e.x), smoothstep(w * 0.35, w, e.y));
  return vec2(seam, cell(vec2(floor(along), row)));
}
void main() {
  vec3 v = normalize(uEye - vP);
  vec3 n = normalize(vN);
  float dist = length(vP - uEye);
  float kind = floor(vColor.a + 0.5);
  float paint = step(kind, 0.5);
  float glass = step(1.5, kind) * step(kind, 2.5);
  float metal = step(2.5, kind) * step(kind, 3.5);
  vec3 a = abs(vNo);
  // unrolled along the ship, from whichever side this is
  vec2 flat_ = a.y > max(a.x, a.z) ? vec2(vO.z, vO.x) : a.x > a.z ? vec2(vO.z, vO.y + 0.31) : vec2(vO.x, vO.y);
  float px = max(length(fwidth(vO)), 1e-4);
  float near = 1.0 - smoothstep(0.008, 0.06, px);
  vec3 col = vColor.rgb;
  float shiny = 0.0, rough = 60.0, glow = 0.0;
  if (paint > 0.5) {
    float side = abs(vO.x);
    float light_ = step(0.4, col.r);
    vec3 red = vec3(0.6, 0.13, 0.06);
    // the livery: a band across each wing, a ring on the nose and one on each engine, a line down the back
    float swept = vO.z - 0.62 * side;
    float red_ = band(side, 3.05, 3.75, px) * step(0.5, a.y) + band(vO.z, -4.75, -4.35, px) * step(side, 0.8);
    red_ += band(side, 3.9, 4.0, px) * step(0.5, a.y);
    red_ += band(vO.z, 1.5, 2.1, px) * step(1.15, side) * step(side, 2.45) * step(-0.45, vO.y);
    float trim = band(vO.z, 2.2, 2.28, px) * step(1.15, side) * step(side, 2.45) + band(vO.z, -4.27, -4.19, px) * step(side, 0.8);
    col = mix(col, red, clamp(red_, 0.0, 1.0) * light_);
    col = mix(col, vec3(0.1), clamp(trim, 0.0, 1.0) * light_);
    // flaps on the trailing edge of the wings
    float hinge = band(vO.z - 0.3 * side, 1.78, 1.83, px * 0.5 + 0.004) * step(1.9, side) * step(side, 4.4) * step(0.5, a.y);
    vec2 big = panels(flat_ * vec2(0.62, 1.1), px * 0.55);
    vec2 fine = panels(flat_ * vec2(1.9, 3.1) + 3.3, px * 1.6);
    col *= 0.93 + 0.13 * big.y;
    col = mix(col, vec3(0.2, 0.21, 0.22), step(0.955, fine.y) * 0.6 * light_);
    float seam = max(max(big.x, hinge), fine.x * 0.35 * step(0.6, big.y));
    // worn paint: grime that runs back from the seams, bare metal on the sharp edges
    float grime = texture(uNoise, vec3(vO.xy * 0.9, vO.z * 0.16)).r;
    float chips = texture(uNoise, vO * 0.9 + 0.4).b;
    col *= 0.8 + 0.3 * smoothstep(0.2, 0.75, grime);
    col = mix(col, vec3(0.42, 0.42, 0.43), smoothstep(0.66, 0.7, chips) * near * 0.6 * light_);
    // scorched by coming down through the air
    col *= 1.0 - 0.55 * (1.0 - smoothstep(-6.2, -4.9, vO.z + 0.5 * grime));
    col *= 1.0 - 0.6 * seam * mix(0.12, 1.0, near);
    shiny = 0.05;
  } else if (metal > 0.5) {
    float ribs = 0.5 + 0.5 * cos(atan(vO.y - ${n(ENGINE.y)}, abs(vO.x) - ${n(ENGINE.x)}) * 18.0);
    float tail = smoothstep(3.25, 4.3, vO.z) * step(1.2, abs(vO.x)) * step(abs(vO.x), 2.4);
    col *= mix(1.0, 0.55 + 0.6 * smoothstep(0.1, 0.5, ribs), tail);
    // steel turns straw, then blue, with heat
    col *= mix(vec3(1.0), mix(vec3(1.05, 0.82, 0.55), vec3(0.55, 0.62, 0.95), smoothstep(0.45, 0.95, tail)), tail);
    shiny = 0.38;
    rough = 34.0;
  } else if (glass > 0.5) {
    // struts of the canopy
    float arch = min(abs(vO.z + 2.55), abs(vO.z + 1.05));
    float frame = 1.0 - smoothstep(0.045, 0.045 + px * 1.5, min(arch, abs(vO.x) + 0.02));
    glass = 1.0 - frame;
    col = mix(col, vec3(0.16, 0.165, 0.17), frame);
    shiny = 0.05;
  }
  float shade = sunlight(vP + n * 0.09, dist);
  float f = pow(1.0 - max(dot(n, v), 0.0), 5.0);
  vec3 r = reflect(-v, n);
  vec3 low = mix(uHorizon * uVeil * 0.35, uSunColor * 0.12, 0.4) * dayLight();
  vec3 sky = mix(low, airColor(normalize(vec3(r.x, abs(r.y) + 0.01, r.z))), smoothstep(-0.12, 0.12, r.y));
  float shine = mix(shiny + 0.4 * f, 0.14 + 0.8 * f, glass);
  vec3 c = mix(col * light(n, shade) * (0.78 + 0.22 * smoothstep(-0.7, 0.5, vNo.y)), (sky + 0.02) * mix(vec3(1.0), col * 2.0, metal), shine);
  vec3 h = normalize(uSun + v);
  c += uSunColor * pow(max(dot(n, h), 0.0), mix(rough, 520.0, glass)) * mix(0.3 + 0.6 * metal, 2.4, glass) * shade * smoothstep(-0.012, 0.035, uSun.y);
  // the light of the cockpit, and of the engines on what is near them
  c += vec3(1.0, 0.62, 0.3) * 0.06 * glass * (1.0 - f) * (1.0 - smoothstep(0.45, 0.95, vO.y));
  vec3 to = vec3((abs(vO.x) - ${n(ENGINE.x)}) , vO.y - ${n(ENGINE.y)}, vO.z - ${n(ENGINE.z + 0.35)});
  c += col * vec3(0.3, 0.6, 1.0) * uThrust * 0.9 / (0.35 + 3.0 * dot(to, to)) * step(0.0, dot(to, to));
  if (kind > 3.5) {
    // inside the engine: dark at the lip, white hot at the back
    float deep = 1.0 - smoothstep(3.45, ${n(ENGINE.z)}, vO.z);
    float swirl = 0.95 + 0.05 * sin(atan(vO.y - ${n(ENGINE.y)}, abs(vO.x) - ${n(ENGINE.x)}) * 9.0 + uTime * 9.0);
    float hot = 0.25 + 0.75 * uThrust;
    c = vec3(0.05, 0.05, 0.055) + (vec3(0.12, 0.4, 1.0) * deep * 1.5 + vec3(0.8, 0.9, 1.0) * deep * deep * deep * deep) * hot * swirl;
  } else if (kind > 0.5 && kind < 1.5) {
    // wing-tip lamps wink
    float wink = vO.z > 0.0 ? 0.35 + 1.4 * smoothstep(0.8, 0.95, sin(uTime * 3.4 + step(0.0, vO.x) * 3.14)) : 1.0;
    c = vColor.rgb * wink + pow(max(dot(n, v), 0.0), 3.0) * 0.4 * wink;
  }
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
  float beat = 0.9 + 0.1 * sin(uTime * 61.0 + vAlong * 9.0);
  // shock diamonds near the engine
  float gems = 1.0 + 0.9 * pow(0.5 + 0.5 * cos(vAlong * 46.0 - 0.6), 3.0) * (1.0 - smoothstep(0.0, 0.5, vAlong));
  float body = vEdge * vEdge;
  float a = pow(1.0 - vAlong, 1.7) * (0.1 + 0.9 * body) * beat * gems * smoothstep(0.0, 0.25, uThrust);
  vec3 c = mix(vec3(0.12, 0.35, 1.0), vec3(0.75, 0.9, 1.0), body * body * (1.0 - vAlong));
  gl_FragColor = vec4(c * a, a);
  #include <logdepthbuf_fragment>
}
`;

/** Ribbons left behind in the air. They always face you, and widen and fade with age. */
export const TRAIL_V = /* glsl */ `
${HEAD_V}
attribute vec3 aDir;
attribute vec4 aTrail; // side -1 or 1, age 0..1, how much light, how much mist
uniform vec2 uWidth;   // when new and when old, m
varying float vSide;
varying vec3 vTrail;
varying vec3 vP;
void main() {
  vP = position;
  vec3 across = cross(aDir, position - uEye);
  float l = length(across);
  float wide = mix(uWidth.x, uWidth.y, sqrt(aTrail.y));
  // never thinner than a pixel or so
  wide = max(wide, distance(position, uEye) * 0.0016);
  vec3 p = position + (l > 1e-4 ? across / l : vec3(0.0)) * aTrail.x * wide;
  vSide = aTrail.x;
  vTrail = aTrail.yzw;
  gl_Position = projectionMatrix * viewMatrix * vec4(bent(p), 1.0);
  #include <logdepthbuf_vertex>
}
`;
export const TRAIL_F = /* glsl */ `
${HEAD_F}
uniform vec3 uTint;
varying float vSide;
varying vec3 vTrail;
varying vec3 vP;
void main() {
  float s = 1.0 - vSide * vSide;
  float left = sq(1.0 - vTrail.x) * smoothstep(0.0, 0.006, vTrail.x) * smoothstep(2.0, 11.0, length(vP - uEye));
  // engine light first, then what is left of it: mist lit by the sky
  float glow = s * s * s * left * sq(1.0 - vTrail.x) * vTrail.y;
  float puff = texture(uNoise, vP * 0.03).r;
  float mist = s * left * vTrail.z * (0.2 + 1.1 * puff) * 0.4;
  vec3 air = (uCloudColor * 0.8 + 0.2) * dayLight() + 0.02;
  gl_FragColor = vec4(uTint * glow + mix(uTint, vec3(1.0), 0.6) * glow * s * s * 0.6 + shoulder(air) * mist, mist);
  #include <logdepthbuf_fragment>
}
`;

/** Dust or spray blown up when the ship is low. */
export const BLAST_V = /* glsl */ `
${HEAD_V}
attribute vec4 aPuff; // age 0..1, size m, strength, a number of its own
uniform float uLife;
uniform float uPixels; // height of the picture over the height of the view at 1 m
varying vec2 vPuff;
varying float vKey;
void main() {
  vec4 mv = viewMatrix * vec4(bent(position), 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = min(aPuff.y * (0.35 + 1.5 * sqrt(aPuff.x)) * uPixels / max(-mv.z, 0.5), 420.0);
  vPuff = vec2(aPuff.x, aPuff.z * (1.0 - 0.6 * step(0.05, uLife)) * smoothstep(1.5, 6.0, -mv.z));
  vKey = aPuff.w;
  if (aPuff.z < 0.01 || aPuff.x >= 1.0) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
  #include <logdepthbuf_vertex>
}
`;
export const BLAST_F = /* glsl */ `
${HEAD_F}
uniform vec3 uDust;
varying vec2 vPuff;
varying float vKey;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float n = texture(uNoise, vec3(p * 0.22 + vKey * 7.0, vKey + vPuff.x * 0.2)).r;
  float a = (1.0 - smoothstep(0.1, 1.0, length(p) + (n - 0.5) * 0.9)) * sq(1.0 - vPuff.x) * smoothstep(0.0, 0.06, vPuff.x) * vPuff.y;
  if (a < 0.004) discard;
  vec3 c = uDust * (uSunColor * (0.75 + 0.35 * n - 0.2 * p.y) * smoothstep(-0.05, 0.1, uSun.y) + uHorizon * uVeil * dayLight() * 0.35 + 0.03);
  gl_FragColor = vec4(shoulder(c), a);
  #include <logdepthbuf_fragment>
}
`;
