import { SHEET_GLSL, STRIPS } from './trimSheet';
import { HEAD_F, HEAD_V, LIT, SHADOW_F } from './surfaceShaders';

/** Kinds of surface, in the fourth value of aColor. */
export const [PAINT, LAMP, GLASS, METAL, NOZZLE, CABIN, SCREEN, GLOW, FOIL, CELLS] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
/** The Kestrel's engines: its paint follows them. */
const ENGINE = { x: 1.78 };

const n = (v: number): string => v.toFixed(3);

export const SHIP_V = /* glsl */ `
${HEAD_V}
attribute vec4 aColor;
attribute float aOpen;
varying float vOpen;
varying vec3 vP;
varying vec3 vN;
varying vec3 vO;
varying vec3 vNo;
varying vec4 vColor;
flat varying mat3 vTurn;
void main() {
  vTurn = mat3(modelMatrix);
  vec4 w = modelMatrix * vec4(position, 1.0);
  vP = w.xyz;
  vO = position;
  vNo = normal;
  vN = normalize(mat3(modelMatrix) * normal);
  vColor = aColor;
  vOpen = aOpen;
  gl_Position = projectionMatrix * viewMatrix * vec4(bent(w.xyz), 1.0);
  #include <logdepthbuf_vertex>
}
`;
/** How real materials throw back light: by how rough they are, and whether they are metal. */
export const PBR = /* glsl */ `
uniform vec3 uMid, uGreen;
uniform float uLife;
// the shine of the sun on a surface (GGX)
float ggx(vec3 n, vec3 v, float rough) {
  vec3 h = normalize(uSun + v);
  float a2 = sq(rough * rough);
  float nh = max(dot(n, h), 0.0), nv = max(dot(n, v), 1e-3), nl = max(dot(n, uSun), 0.0);
  float d = a2 / (PI * sq(nh * nh * (a2 - 1.0) + 1.0));
  float k = sq(rough + 1.0) / 8.0;
  return d * nl / (4.0 * mix(nl, 1.0, k) * mix(nv, 1.0, k) + 1e-4);
}
vec3 fresnel(vec3 f0, float nv, float rough) { return f0 + (max(vec3(1.0 - rough), f0) - f0) * pow(1.0 - nv, 5.0); }
// what is around: ground below, sky above, clouds in it. Rough surfaces see it blurred.
vec3 surroundings(vec3 r, float rough) {
  float sunUp = smoothstep(-0.02, 0.2, uSun.y);
  vec3 soil = mix(uMid, uGreen, 0.8 * uLife);
  soil = 0.8 * mix(soil, vec3(dot(soil, vec3(0.33))), 0.4) * (uSunColor * sunUp * (0.35 + 0.4 * max(uSun.y, 0.0)) + uHorizon * uVeil * dayLight() * 0.3 + 0.02);
  vec3 up = normalize(vec3(r.x, abs(r.y) + 0.01 + 0.5 * rough, r.z));
  vec3 sky = airColor(up);
  // the real stars of this place lie on polished metal when it's dark
  float seen = (1.0 - clamp(uDensity * 2.4, 0.0, 1.0) * smoothstep(-0.32, -0.02, uSun.y)) * (1.0 - uClouds);
  sky += textureCube(uSky, uToScene * up, 5.0 * rough).rgb * 0.8 * seen;
  if (uClouds > 0.0 && uClouds < 0.99) {
    float c = texture(uNoise, vec3(up.xz / (up.y + 0.09) * 0.16, 0.2), 1.0 + 4.0 * rough).r;
    sky = mix(sky, uCloudColor * dayLight() * 0.85, smoothstep(0.6 - 0.3 * uClouds - 0.15 * rough, 0.85 - 0.25 * uClouds + 0.15 * rough, c) * 0.75 * uVeil);
  }
  return mix(soil, sky + 0.012, smoothstep(-0.08 - 0.5 * rough, 0.08 + 0.5 * rough, r.y));
}
`;
export const SHIP_F = /* glsl */ `
${HEAD_F}
${SHADOW_F}
${LIT}
${PBR}
uniform float uThrust, uHeat, uTime, uLivery; // uLivery: 1 on the Kestrel
uniform vec4 uEngines[4]; // the middle of their ends, and how wide
uniform vec3 uFire;
varying float vOpen;
varying vec3 vP;
varying vec3 vN;
varying vec3 vO;
varying vec3 vNo;
varying vec4 vColor;
flat varying mat3 vTurn;
// 1 on a band from a to b, with edges as sharp as the screen allows
float band(float v, float a, float b, float w) { return smoothstep(a - w, a + w, v) * (1.0 - smoothstep(b - w, b + w, v)); }
float cell(vec2 c) { return fract(sin(dot(c, vec2(12.9898, 78.233))) * 43758.5453); }
${SHEET_GLSL}void main() {
  aboveWater(vP);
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
  // the engine nearest to here
  vec4 eng = uEngines[0];
  for (int i = 1; i < 4; i++) if (distance(vO.xy, uEngines[i].xy) < distance(vO.xy, eng.xy)) eng = uEngines[i];
  vec2 off = vO.xy - eng.xy;
  float rough = 0.6, metalness = 0.0, coat = 0.0, strip = 0.0;
  // seams, rivets and small lids come from the sheet that all metal skin here shares; it is read before anything branches
  vec4 big = sheetAt(flat_ * vec2(0.115, 0.275), ${n(STRIPS.plates[0])}, ${n(STRIPS.plates[1] - STRIPS.plates[0])});
  vec4 fine = sheetAt(flat_ * vec2(0.3, 0.775) + 0.3, ${n(STRIPS.small[0])}, ${n(STRIPS.small[1] - STRIPS.small[0])});
  vec4 slits = sheetAt(vec2(vO.z * 0.4, (abs(vO.x) - ${n(ENGINE.x)}) * 1.1 + 0.5), ${n(STRIPS.vents[0])}, ${n(STRIPS.vents[1] - STRIPS.vents[0])});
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
    col = mix(col, red, clamp(red_, 0.0, 1.0) * light_ * uLivery);
    col = mix(col, vec3(0.1), clamp(trim, 0.0, 1.0) * light_ * uLivery);
    // flaps on the trailing edge of the wings
    float hinge = band(vO.z - 0.3 * side, 1.78, 1.83, px * 0.5 + 0.004) * step(1.9, side) * step(side, 4.4) * step(0.5, a.y) * uLivery;
    // vents on top of the engines
    float vent = step(0.75, vNo.y) * band(vO.z, 2.55, 3.35, 0.01) * step(abs(abs(vO.x) - ${n(ENGINE.x)}), 0.4) * light_ * uLivery;
    float some = step(0.86, big.a); // small plates on some of the big ones only
    float shut = 1.0 - smoothstep(0.14, 0.34, big.a);
    float seam = max(max(shut, hinge), (1.0 - smoothstep(0.14, 0.34, fine.a)) * 0.35 * some) * (1.0 - vent);
    col *= 0.9 + 0.16 * max(big.a, 0.6);
    float dull = step(0.955, fine.a) * some;
    col = mix(col, vec3(0.2, 0.21, 0.22), dull * 0.6 * light_);
    col = mix(col, vec3(0.3, 0.31, 0.33) * slits.a, vent);
    // the lean of edges and rivets, laid on whichever side this is
    vec2 lean = (mix(big.xy + (fine.xy - 0.5) * 0.5 * some, slits.xy, vent) * 2.0 - 1.0) * near;
    vec3 tilt = a.y > max(a.x, a.z) ? vec3(lean.y, 0.0, lean.x) : a.x > a.z ? vec3(0.0, lean.y, lean.x) : vec3(lean, 0.0);
    n = normalize(n + 0.55 * (vTurn * tilt));
    // worn paint: grime that runs back from the seams, bare metal on the sharp edges
    float grime = texture(uNoise, vec3(vO.xy * 0.9, vO.z * 0.16)).r;
    #ifdef DUSTY
    float chips = 0.0;
    // dust that came up when it landed
    col = mix(col, uMid * 1.4, 0.35 * (1.0 - smoothstep(0.0, 0.9, vO.y)) + 0.18 * smoothstep(0.35, 0.7, grime) * max(vNo.y, 0.0));
    #else
    float chips = texture(uNoise, vO * 0.9 + 0.4).b;
    #endif
    col *= 0.8 + 0.3 * smoothstep(0.2, 0.75, grime);
    col = mix(col, vec3(0.42, 0.42, 0.43), smoothstep(0.66, 0.7, chips) * near * 0.6 * light_);
    // scorched by coming down through the air
    col *= 1.0 - 0.55 * (1.0 - smoothstep(-6.2, -4.9, vO.z + 0.5 * grime));
    col *= 1.0 - 0.6 * seam * mix(0.12, 1.0, near);
    // lacquer over the paint, dull where it is worn or dirty
    rough = mix(0.62, 0.42, light_) + 0.2 * (grime - 0.5) + 0.15 * dull;
    float bare_ = smoothstep(0.66, 0.7, chips) * near * light_;
    metalness = 0.8 * bare_;
    coat = light_ * (1.0 - bare_) * (1.0 - 0.45 * smoothstep(0.3, 0.7, grime)) * (1.0 - seam * near);
    // glowing strips along the sides and round the engines, brighter when it's dark
    strip = band(vO.y, 0.005, 0.035, px * 0.6) * band(vO.z, -3.1, 1.3, 0.02) * step(side, 1.3) * step(0.8, a.x) * step(0.03, fract(vO.z * 1.4));
    strip += band(vO.z, -0.24, -0.16, px * 0.6) * step(1.2, side) * step(side, 2.5) * (1.0 - light_);
    strip *= uLivery;
    // the floor of the cockpit
    vec2 in_ = vec2(side / 0.47, (vO.z + 1.75) / 1.6);
    if (uLivery > 0.5 && dot(in_, in_) < 1.0 && a.y > 0.6 && vO.y > 0.3) { col = vec3(0.022); rough = 0.85; coat = 0.0; metalness = 0.0; strip = 0.0; }
  } else if (metal > 0.5) {
    float tail = smoothstep(eng.z - 1.5, eng.z, vO.z) * step(length(off), eng.w * 2.0);
    // soot in the gaps, and steel that turned straw and then blue with heat
    float soot = texture(uNoise, vec3(atan(off.y, off.x) * 0.9, length(off), vO.z * 0.25)).r;
    col *= mix(1.0, 0.5 + 0.55 * soot, tail);
    col *= mix(vec3(1.0), mix(vec3(1.0, 0.84, 0.64), vec3(0.74, 0.74, 0.8), smoothstep(0.5, 1.0, tail)), tail);
    metalness = 1.0;
    col = min(col * 1.75, 1.0);
    rough = vColor.r < 0.03 ? 0.06 : mix(0.26, 0.5, tail);
  } else if (kind > 4.5 && kind < 5.5) {
    rough = 0.45;
  } else if (kind > 7.5 && kind < 8.5) {
    // crumpled foil: flat bits that each lean another way
    vec3 q = vO * 5.0;
    vec3 lean = vec3(texture(uNoise, q * 0.21).r, texture(uNoise, q * 0.21 + 0.37).r, texture(uNoise, q * 0.21 + 0.71).r) - 0.5;
    lean += 0.5 * (vec3(texture(uNoise, q * 0.9).g, texture(uNoise, q * 0.9 + 0.3).g, texture(uNoise, q * 0.9 + 0.6).g) - 0.5);
    n = normalize(n + 0.9 * (vTurn * lean) * (0.4 + 0.6 * near));
    metalness = 0.55;
    rough = 0.38;
  } else if (kind > 8.5) {
    // solar cells in a grid of thin light lines
    vec2 g = abs(fract(flat_ * 7.0) - 0.5);
    col = mix(col, vec3(0.32, 0.33, 0.36), (1.0 - smoothstep(0.02, 0.05, 0.5 - max(g.x, g.y))) * near * 0.7);
    rough = 0.22;
    coat = 0.6;
  }
  float shade = sunlight(vP + n * 0.09, dist);
  float open_ = mix(0.35, 1.0, vOpen);
  float nv = max(dot(n, v), 1e-3);
  vec3 r = reflect(-v, n);
  float high = smoothstep(-0.012, 0.035, uSun.y) * (1.0 - 0.88 * step(0.99, uClouds));
  vec3 f0 = mix(vec3(0.04), col, metalness);
  vec3 f = fresnel(f0, nv, rough);
  // the matt part, the shine of the material, then of the lacquer on it
  vec3 c = col * (1.0 - metalness) * (1.0 - f) * light(n, shade) * open_ * (0.86 + 0.14 * smoothstep(-0.7, 0.5, vNo.y));
  float spot = ggx(n, v, rough);
  c += f * (surroundings(r, rough) * open_ + uSunColor * min(spot * 1.5, 6.0) * shade * high);
  if (coat > 0.0) {
    float fc = (0.04 + 0.96 * pow(1.0 - nv, 5.0)) * coat;
    c = c * (1.0 - fc) + fc * surroundings(r, 0.12) * open_ + uSunColor * min(0.04 * ggx(n, v, 0.16) * 1.5, 3.0) * coat * shade * high;
  }
  // by night a little light of its own along the edges, or it would be lost before the black
  c += (col * 0.05 + vec3(0.1, 0.12, 0.155) * pow(1.0 - nv, 2.5)) * open_ * (1.0 - 0.7 * high);
  c += vec3(0.25, 0.75, 1.0) * strip * mix(1.6, 0.55, dayLight());
  // the light of the cockpit, and of the engines on what is near them
  vec3 to = vO - vec3(eng.xy, eng.z + 0.35);
  c += col * uFire * uThrust * 0.9 / (0.35 + 3.0 * dot(to, to));
  if (kind > 7.5) c = c; // foil and cells
  else if (kind > 6.5) c = vColor.rgb * 1.3;
  else if (kind > 5.5) {
    // screens in the cockpit: lines of text and a moving trace
    vec2 q = vec2(vO.x * 90.0, vO.y * 160.0);
    float text_ = step(0.45, cell(floor(q))) * step(0.3, fract(q.y)) * step(0.35, cell(vec2(floor(q.y), floor(uTime * 0.7))));
    c = vColor.rgb * (0.3 + 1.1 * text_);
  } else if (kind > 3.5 && kind < 4.5) {
    // inside the engine: a dark wall with ribs, rings that hold the flame, and the glow of its heart
    float out_ = length(off) / eng.w, turn = atan(off.y, off.x);
    float deep = smoothstep(eng.z, eng.z - 0.85, vO.z);
    float hot = 0.16 + 0.84 * uThrust, swirl = 0.92 + 0.08 * sin(turn * 9.0 + uTime * 9.0);
    float rings = band(out_, 0.3, 0.36, 0.02) + band(out_, 0.56, 0.62, 0.02);
    float spokes = step(0.9, cos(turn * 8.0)) * step(0.16, out_) * step(out_, 0.66);
    float heart = deep * exp(-out_ * out_ * 2.2);
    c = vec3(0.035, 0.034, 0.036) * (0.6 + 0.6 * step(0.5, fract(turn * 3.8197))) * (0.4 + 0.6 * dayLight());
    c += (uFire * (1.1 * heart + 0.35 * deep * (0.4 + 0.6 * step(0.5, fract(turn * 3.8197)))) + mix(uFire, vec3(1.0), 0.7) * 1.3 * pow(heart, 4.0)) * hot * swirl;
    c *= 1.0 - 0.65 * step(0.98, deep) * clamp(rings + spokes, 0.0, 1.0) * (1.0 - 0.6 * uThrust);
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

/** The canopy: what is behind it shows through, tinted, and the sky lies on it. */
export const GLASS_F = /* glsl */ `
${HEAD_F}
${SHADOW_F}
${LIT}
${PBR}
uniform float uHeat;
varying vec3 vP;
varying vec3 vN;
varying vec3 vO;
varying vec4 vColor;
void main() {
  aboveWater(vP);
  vec3 v = normalize(uEye - vP);
  vec3 n = normalize(vN);
  float dist = length(vP - uEye);
  float px = max(length(fwidth(vO)), 1e-4);
  float nv = max(dot(n, v), 1e-3);
  // the frame that holds it
  float arch = min(min(abs(vO.z + 2.55), abs(vO.z + 1.05)), abs(vO.z + 0.42));
  float frame = 1.0 - smoothstep(0.035, 0.035 + px * 1.5, min(arch, abs(vO.x) + 0.012));
  float shade = sunlight(vP + n * 0.12, dist);
  float high = smoothstep(-0.012, 0.035, uSun.y) * (1.0 - 0.88 * step(0.99, uClouds));
  float f = 0.05 + 0.95 * pow(1.0 - nv, 4.0);
  vec3 shine = f * surroundings(reflect(-v, n), 0.02) + uSunColor * min(0.06 * ggx(n, v, 0.07), 4.0) * shade * high;
  // a thin gold film takes some of the light, more where you look through it at a slant
  float dark = mix(0.3, 0.72, pow(1.0 - nv, 1.5));
  vec3 c = shine + vec3(0.05, 0.034, 0.012) * dark * dayLight();
  float a = max(dark, f);
  vec3 bar = vec3(0.17, 0.175, 0.18) * light(n, shade) + 0.08 * surroundings(reflect(-v, n), 0.35);
  c = mix(c, bar, frame);
  a = mix(a, 1.0, frame);
  c += vec3(1.0, 0.42, 0.12) * uHeat * 0.6 * sq(1.0 - nv);
  gl_FragColor = vec4(shoulder(haze(c, vP, dist)), a);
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
uniform vec3 uFire;
varying float vAlong, vEdge;
void main() {
  float beat = 0.9 + 0.1 * sin(uTime * 61.0 + vAlong * 9.0);
  // shock diamonds near the engine
  float gems = 1.0 + 0.9 * pow(0.5 + 0.5 * cos(vAlong * 46.0 - 0.6), 3.0) * (1.0 - smoothstep(0.0, 0.5, vAlong));
  float body = vEdge * vEdge;
  float a = pow(1.0 - vAlong, 1.7) * (0.1 + 0.9 * body) * beat * gems * smoothstep(0.0, 0.25, uThrust);
  vec3 c = mix(uFire * 0.9, mix(uFire, vec3(1.0), 0.72), body * body * (1.0 - vAlong));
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
  float left = sq(1.0 - vTrail.x) * smoothstep(0.0, 0.006, vTrail.x) * smoothstep(4.0, 17.0, length(vP - uEye));
  // engine light first, then what is left of it: mist lit by the sky
  float glow = s * s * s * left * sq(1.0 - vTrail.x) * vTrail.y;
  float puff = texture(uNoise, vP * 0.03).r;
  float mist = s * left * vTrail.z * (0.2 + 1.1 * puff) * 0.4;
  vec3 air = (uCloudColor * 0.8 + 0.2) * dayLight() + 0.02;
  glow *= 0.5;
  gl_FragColor = vec4(uTint * glow + mix(uTint, vec3(1.0), 0.6) * glow * s * s * 0.6 + shoulder(air) * mist, mist);
  #include <logdepthbuf_fragment>
}
`;

/** Dust or spray blown up when the ship is low. */
export const BLAST_V = /* glsl */ `
${HEAD_V}
attribute vec4 aPuff; // age 0..1, size m, strength, a number of its own
uniform float uGround;
varying vec2 vRise; // height of its middle over the ground, and half its size, m
uniform float uLife;
uniform float uPixels; // height of the picture over the height of the view at 1 m
varying vec2 vPuff;
varying float vKey;
void main() {
  vec4 mv = viewMatrix * vec4(bent(position), 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = min(aPuff.y * (0.35 + 1.5 * sqrt(aPuff.x)) * uPixels / max(-mv.z, 0.5), 420.0);
  vRise = vec2(position.y - uGround, 0.5 * gl_PointSize * max(-mv.z, 0.5) / uPixels);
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
varying vec2 vRise;
varying float vKey;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float n = texture(uNoise, vec3(p * 0.22 + vKey * 7.0, vKey + vPuff.x * 0.2)).r;
  float a = (1.0 - smoothstep(0.1, 1.0, length(p) + (n - 0.5) * 0.9)) * sq(1.0 - vPuff.x) * smoothstep(0.0, 0.06, vPuff.x) * vPuff.y;
  // thins out toward the ground and its own rim, so that neither shows as a line
  a *= smoothstep(0.0, 0.7 * vRise.y, vRise.x - p.y * vRise.y) * (1.0 - smoothstep(0.7, 1.0, length(p)));
  if (a < 0.004) discard;
  vec3 c = uDust * (uSunColor * (0.75 + 0.35 * n - 0.2 * p.y) * smoothstep(-0.05, 0.1, uSun.y) + uHorizon * uVeil * dayLight() * 0.35 + 0.03);
  gl_FragColor = vec4(shoulder(c), a);
  #include <logdepthbuf_fragment>
}
`;

/** What the headlights light up in the air in front of the ship. */
export const BEAM_AIR_V = /* glsl */ `
${HEAD_V}
varying vec3 vP;
varying float vAlong, vEdge;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vP = w.xyz;
  vAlong = uv.y;
  vEdge = abs(dot(normalize(mat3(modelMatrix) * normal), normalize(w.xyz - uEye)));
  gl_Position = projectionMatrix * viewMatrix * vec4(bent(w.xyz), 1.0);
  #include <logdepthbuf_vertex>
}
`;
export const BEAM_AIR_F = /* glsl */ `
${HEAD_F}
uniform float uTime, uBeam;
varying vec3 vP;
varying float vAlong, vEdge;
void main() {
  float mist = 0.45 + 0.9 * texture(uNoise, vP * 0.035 + uTime * vec3(0.012, 0.004, 0.0)).r;
  float a = uBeam * sq(vEdge) * pow(vAlong, 2.4) * mist;
  gl_FragColor = vec4(vec3(1.0, 0.94, 0.8) * a, 1.0);
  #include <logdepthbuf_fragment>
}
`;
