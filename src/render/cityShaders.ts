import { LOG_FC, logZ } from './depth';
import { HEAD_F, HEAD_V, LIT, SHADOW_F } from './surfaceShaders';
import { EARTH_GLSL } from './earthShaders';
import { TOWN_GLSL } from './houseShapes';
import { SUBURB } from './townHouses';

/** Real places: the ground from maps and satellite pictures, and the buildings on it. Metres from the middle, x to the east and z to the south. */

/** Light that streets and walls throw at each other: shade in a city is grey and mild, not blue. */
const BOUNCE = /* glsl */ `
vec3 bounced(float shade) { return uSunColor * vec3(1.0, 0.94, 0.85) * 0.2 * smoothstep(-0.03, 0.3, uSun.y) * (1.0 - 0.5 * step(0.99, uClouds)) * (1.0 - 0.75 * shade); }
`;

const MAPS = /* glsl */ `
uniform sampler2D uPlan;  // streets and parks, drawn: 1 km to each side
uniform sampler2D uWide;  // the same, coarser: 2.4 km
uniform sampler2D uPhoto; // from space: 3 km
uniform sampler2D uFar;   // from space: 14 km; beyond that it repeats, mirrored
vec3 plan(vec2 p) {
  float r = max(abs(p.x), abs(p.y));
  vec3 c = texture2D(uFar, p / 28000.0 + 0.5).rgb;
  if (r < 3000.0) c = mix(texture2D(uPhoto, p / 6000.0 + 0.5).rgb, c, smoothstep(2700.0, 2990.0, r));
  if (r < 2400.0) c = mix(texture2D(uWide, p / 4800.0 + 0.5).rgb, c, smoothstep(2150.0, 2390.0, r));
  if (r < 1000.0) c = mix(texture2D(uPlan, p / 2000.0 + 0.5).rgb, c, smoothstep(930.0, 995.0, r));
  return c;
}
`;

export const PLAN_F = /* glsl */ `
${HEAD_F}
${SHADOW_F}
${LIT}
${BOUNCE}
${MAPS}
${EARTH_GLSL}
uniform float uWet, uWhite, uTime;
varying vec3 vP;
varying vec3 vN;
varying float vHollow;
void main() {
  vec3 p = vP;
  aboveWater(p);
  float dist = length(p - uEye);
  gGrey = 0.42; gSun = 1.85; gFill = 1.35;
  vec3 col = plan(p.xz);
  // parks are blue-green from space, which would pass for water
  float park = smoothstep(2150.0, 2390.0, max(abs(p.x), abs(p.z))) * smoothstep(-0.015, 0.005, col.g - col.b) * smoothstep(0.0, 0.03, col.b - col.r);
  col = mix(col, vec3(0.78, 1.04, 0.5) * mix(col.g, 0.25, 0.3), park);
  #ifdef EARTH
  float out_ = smoothstep(9000.0, 13000.0, length(p.xz));
  float lamps = 0.0;
  if (out_ > 0.0) {
    vec3 seen = earthPicture(p.xz);
    float size = max(length(dFdx(p.xz)), length(dFdy(p.xz)));
    float vast = texture(uNoise, vec3(p.xz / 43000.0, 0.23)).r; // so that nothing repeats
    float leaf = leafy(seen), mid_ = texture(uNoise, vec3(p.xz / 640.0, 0.37)).r, blur = 0.05 + 0.0016 * size;
    float woods = smoothstep(0.53 - blur, 0.53 + blur, texture(uNoise, vec3(p.xz / 3300.0, 0.52 + 1.9 * vast)).r + 0.35 * (mid_ - 0.5) * (1.0 - smoothstep(12.0, 50.0, size)) + 0.3 * (0.33 - dot(seen, vec3(0.33))));
    woods = mix(woods, 0.4, smoothstep(40.0, 190.0, size));
    vec4 farm = fields(p.xz, size);
    vec3 land = mix(seen, seen * farm.rgb, leaf * (1.0 - woods) * (1.0 - smoothstep(90.0, 260.0, size)));
    land = mix(land, seen * vec3(0.62, 0.74, 0.58), leaf * woods);
    vec2 built = townAt(p.xz);
    if (built.x > 0.0) {
      vec4 town = streets(p.xz, built, size);
      land = mix(land, town.rgb, built.x);
      lamps = town.a * built.x * out_;
    }
    col = mix(col, land, out_);
  }
  // the suburbs: streets and yards under the houses of townHouses.ts, which stand in the same rows. From high up the picture from space is better
  float known, lamp;
  vec4 real = liveGround(p.xz, known, lamp);
  float from = smoothstep(1400.0, 1480.0, length(p.xz));
  known *= from;
  lamp *= from;
  real *= from * (1.0 - smoothstep(0.35, 0.6, 1.0 - vN.y) * 0.5);
  lamps *= 1.0 - known;
  float suburb = smoothstep(2150.0, 2390.0, max(abs(p.x), abs(p.z))) * (1.0 - out_) * (1.0 - known);
  if (suburb > 0.0) {
    float size = max(length(dFdx(p.xz)), length(dFdy(p.xz)));
    float lit_ = dot(col, vec3(0.3, 0.59, 0.11));
    suburb *= (1.0 - smoothstep(3.0, 11.0, size)) * (1.0 - smoothstep(0.0, 0.05, col.g - max(col.r, col.b))) * (1.0 - smoothstep(0.0, 0.05, col.b - col.r)) * smoothstep(0.14, 0.22, lit_);
    if (suburb > 0.0) {
      vec4 town = streets(p.xz, vec2(1.0, ${SUBURB}), size);
      col = mix(col, town.rgb * (0.75 + 0.6 * lit_), suburb);
      lamps += town.a * suburb;
    }
  }
  col = col * (1.0 - real.a) + real.rgb;
  #endif
  // pictures from space are bright where the ground is pale; the light comes on top here
  col *= vec3(1.0, 0.95, 0.88) / (1.0 + 0.75 * max(0.0, dot(col, vec3(0.3, 0.59, 0.11)) - 0.36));
  float green = smoothstep(0.01, 0.09, col.g - max(col.r, col.b));
  float a = texture(uNoise, vec3(p.xz / 23.0, 0.3)).r, b = 0.5 * (texture(uNoise, vec3(p.xz / 2.3, 0.6)).r + texture(uNoise, vec3(mat2(0.8, 0.6, -0.6, 0.8) * p.xz / 3.9, 0.2)).r);
  float bright = dot(col, vec3(0.3, 0.59, 0.11));
  float near = exp(-dist / 14.0), feet = exp(-dist / 7.0);
  float c0 = 0.5 * (texture(uNoise, vec3(mat2(0.6, 0.8, -0.8, 0.6) * p.xz / 0.47, 0.1)).r + texture(uNoise, vec3(mat2(0.96, 0.28, -0.28, 0.96) * p.xz / 0.83, 0.7)).r);
  col *= 1.0 + (a - 0.5) * 0.24 + (b - 0.5) * near * mix(0.1, 0.5, green) + (c0 - 0.5) * feet * mix(0.1, 0.6, green);
  vec3 n = normalize(vN);
  n = normalize(n + vec3(b - 0.5, 0.0, c0 - 0.5) * near * mix(0.06, 0.2, green));
  float size = max(length(dFdx(p.xz)), length(dFdy(p.xz)));
  float made = (1.0 - smoothstep(-0.015, 0.008, col.g - max(col.r, col.b))) * (1.0 - smoothstep(990.0, 1000.0, max(abs(p.x), abs(p.z))));
  float seen = 1.0 - smoothstep(0.03, 0.12, size);
  if (made * seen > 0.0) {
    // asphalt is dark on the map, paving and squares are pale
    float road = 1.0 - smoothstep(0.4, 0.5, bright);
    // slabs of stone in rows, no two quite alike
    vec2 q = mat2(0.94, 0.342, -0.342, 0.94) * p.xz / vec2(0.6, 0.4);
    q.x += 0.5 * mod(floor(q.y), 2.0);
    vec2 f = (0.5 - abs(fract(q) - 0.5)) * vec2(0.6, 0.4);
    float joint = 1.0 - smoothstep(0.008, 0.009 + size, min(f.x, f.y));
    float own = fract(sin(dot(floor(q), vec2(12.99, 78.23))) * 43758.5);
    float slab = 1.0 + 0.16 * (own - 0.5) - 0.24 * joint;
    // stones in the tar, patches of newer tar, and cracks
    float grit = texture(uNoise, vec3(p.xz * 5.1, 0.4)).r - 0.5;
    float patch_ = smoothstep(0.56, 0.58, texture(uNoise, vec3(p.xz / 17.0, 0.8)).b);
    float crack = 1.0 - smoothstep(0.0, 0.012 + 0.5 * size, abs(texture(uNoise, vec3(p.xz / 6.0, 0.15)).b - 0.5) * 0.3) * smoothstep(0.5, 0.65, texture(uNoise, vec3(p.xz / 31.0, 0.6)).r);
    float tar = 1.0 + 0.4 * grit * exp(-dist / 9.0) - 0.16 * patch_ - 0.3 * crack * exp(-dist / 25.0);
    col *= mix(1.0, mix(slab, tar, road), made * seen);
    n = normalize(n + made * seen * vec3(own - 0.5, 0.0, fract(own * 7.0) - 0.5) * 0.035 * (1.0 - road));
  }
  col *= 1.0 - 0.4 * uWet * (1.0 - green);
  vec3 bare = col;
  float pool = smoothstep(0.1, 0.16, col.b - col.r);
  col = mix(col, vec3(0.9, 0.92, 0.96), uWhite * (1.0 - pool) * (1.0 - 0.55 * (1.0 - smoothstep(0.35, 0.5, bright)) * (1.0 - green)));
  float shade = sunlight(p + n * 0.05, dist);
  gOpen = clamp(1.0 - clamp(vHollow, -0.1, 0.4), 0.2, 1.1) * underShip(p) * between(p, vec3(0.0));
  vec3 c = col * (light(n, shade) + bounced(shade) * gOpen + headlights(p, n));
  // ponds that lie too high to be dug out
  if (pool > 0.0) {
    vec3 v = normalize(uEye - p);
    vec3 w = normalize(vec3(texture(uNoise, vec3(p.xz / 2.1, uTime * 0.03)).r - 0.5, 9.0 + 0.1 * dist, texture(uNoise, vec3(p.zx / 2.7, uTime * 0.04)).r - 0.5));
    c = mix(c, mix(col * 0.5 * light(w, shade), skyMirror(reflect(-v, w)), 0.12 + 0.8 * pow(1.0 - max(dot(v, w), 0.0), 4.0)), pool);
  }
  // street lamps after dark
  float night = 1.0 - smoothstep(-0.12, 0.08, uSun.y);
  // (lawns and bare earth have more colour than stone: no lamps there)
  float most = max(bare.r, max(bare.g, bare.b));
  float paved = (1.0 - green) * (1.0 - smoothstep(0.24, 0.42, (most - min(bare.r, min(bare.g, bare.b))) / max(most, 0.02))) * (1.0 - smoothstep(1200.0, 2600.0, max(abs(p.x), abs(p.z))));
  vec2 post = fract(p.xz / 27.0) - 0.5;
  float pools = mix(0.35 + 1.3 * exp(-dot(post, post) * 9.0), 0.85, smoothstep(5.0, 16.0, size));
  c += min(col, vec3(0.42)) * vec3(1.0, 0.72, 0.4) * night * paved * 1.5 * pools;
  #ifdef EARTH
  // the lights of the city go on where only the picture from space shows it
  float wide_ = smoothstep(1200.0, 2600.0, max(abs(p.x), abs(p.z))) * (1.0 - out_) * (1.0 - known) * (1.0 - smoothstep(-0.02, 0.03, bare.g - max(bare.r, bare.b))) * smoothstep(0.16, 0.3, bright) * (1.0 - smoothstep(0.0, 0.06, bare.b - bare.r));
  if (wide_ * night > 0.0) {
    float spark = mix(pow(plot(ivec2(floor(p.xz / 24.0)), 12), 8.0) * 2.0 * (1.0 - smoothstep(0.1, 0.5, length(fract(p.xz / 24.0) - 0.5))), 0.07, smoothstep(7.0, 22.0, size));
    lamps += wide_ * (0.06 + spark + 0.12 * a) * (0.5 + texture(uNoise, vec3(p.xz / 1900.0, 0.3)).r);
  }
  c += vec3(1.0, 0.7, 0.36) * lamps * night * 0.9;
  if (lamp > 0.0 && night > 0.0) c += lampLight(p.xz, col, size) * lamp * night;
  #endif
  if (uWet > 0.0) c = mix(c, skyMirror(reflect(normalize(p - uEye), vec3(0.0, 1.0, 0.0))), 0.3 * uWet * (1.0 - green) * smoothstep(0.45, 0.65, a));
  gl_FragColor = vec4(shoulder(haze(c, p, dist)), 1.0);
  #ifndef FAR
  #include <logdepthbuf_fragment>
  #endif
}
`;

export const CITY_V = /* glsl */ `
${HEAD_V}
attribute vec2 aWall;
attribute vec4 aFace;
attribute vec4 aPaint;
#ifdef TOWN
attribute vec4 iPlace; // where it stands, and how it is turned
attribute vec4 iSize;  // width, height, depth, height of the roof
attribute vec4 iWall;  // colour, and a number of its own
attribute vec4 iRoof;  // colour, and what the walls are
uniform float uReach;
uniform vec3 uBare; // a landmark whose own model is still on its way: x, z and how wide. Plain blocks would stand in for it
${TOWN_GLSL}
#endif
#ifdef USE_INSTANCING
attribute float aTint;
uniform vec4 uTaxi; // colour, and share of the cars
// cars come in few colours, and most of those are grey
vec3 carPaint(float t) {
  if (t < uTaxi.a) return uTaxi.rgb;
  t = (t - uTaxi.a) / (1.0 - uTaxi.a) * 8.0;
  return t < 1.6 ? vec3(0.86, 0.87, 0.87) : t < 3.0 ? vec3(0.05, 0.05, 0.06) : t < 4.2 ? vec3(0.3, 0.31, 0.33) : t < 5.3 ? vec3(0.55, 0.57, 0.6) : t < 6.2 ? vec3(0.08, 0.16, 0.36) : t < 7.0 ? vec3(0.5, 0.05, 0.05) : t < 7.5 ? vec3(0.1, 0.24, 0.18) : vec3(0.52, 0.42, 0.3);
}
#endif
#ifdef FAR
${LOG_FC}
#endif
varying vec3 vP;
varying vec3 vN;
varying vec2 vWall;
varying vec3 vPaint;
flat varying float vSeed;
flat varying float vKind;
void main() {
  vP = position;
  vN = aFace.xyz / 127.0;
  vKind = aFace.w;
  vWall = aWall;
  vPaint = aPaint.rgb;
  vSeed = aPaint.a;
  #ifndef TOWN
  if (vKind < 7.5 || (vKind > 15.5 && mod(vKind, 16.0) < 0.5)) vPaint *= mod(vKind, 8.0) < 0.5 ? 0.88 : 1.0;
  #endif
  #ifdef TOWN
  {
    float up = position.y;
    // houses rise out of the ground as you come near
    float grown = 1.0 - smoothstep(0.78 * uReach, uReach, distance(iPlace.xz, uEye.xz));
    #ifdef BEYOND
    grown = 1.0 - grown; // nearer than this the real trees stand
    #endif
    if (distance(iPlace.xz, uBare.xy) < uBare.z) grown = 0.0;
    vP = iPlace.xyz + town_(position, aFace, aPaint, grown);
    mat2 turn = mat2(cos(iPlace.w), -sin(iPlace.w), sin(iPlace.w), cos(iPlace.w));
    vec3 m = vN / vec3(iSize.x, max(vN.y > 0.01 && length(vN.xz) > 0.01 ? iSize.w * grown : 1.0, 0.01), iSize.z);
    m.xz = turn * m.xz;
    vN = normalize(m);
    vSeed = iWall.a;
    if (mod(aFace.w, 8.0) < 0.5) {
      bool roof = aFace.w > 7.5;
      float what = floor(iRoof.a * 255.0 + 0.5);
      vKind = roof ? 8.0 : what;
      vPaint = roof ? iRoof.rgb : iWall.rgb;
      float w = (abs(aFace.x) > abs(aFace.z) ? iSize.z : iSize.x) * aWall.y; // part of the side
      // whole windows only
      bool front = mod(what, 16.0) > 5.5;
      float cell = front ? (what > 90.0 ? 3.6 : what == 22.0 || what == 86.0 ? 1.6 : 2.9) : what == 2.0 ? 1.6 + 1.4 * fract(vSeed * 7.0) : 2.5 + 1.3 * fract(vSeed * 5.0);
      vWall = vec2(aWall.x * max(1.0, floor(w / cell + 0.5)) * (front ? 1.0 : cell), up * iSize.y + (aPaint.g - 128.0 / 255.0) * 12.75 - 2.5 * step(up, 0.001));
      if (up > 1.001) vWall.y = iSize.y + 0.3;
    } else if (aFace.w < 80.0) {
      // small parts: paler than the wall, like the roof, brick, concrete, white, dark, wood, like the wall
      float c = floor(aWall.x + 0.5), some = fract(vSeed * 29.0);
      vPaint = aFace.w > 60.0 ? vec3(0.1, 0.1, 0.11) : c < 0.5 ? mix(iWall.rgb, vec3(0.7, 0.68, 0.64), 0.35) : c < 1.5 ? iRoof.rgb : c < 2.5 ? vec3(0.42, 0.24, 0.18) : c < 3.5 ? vec3(0.47, 0.46, 0.44) : c < 4.5 ? vec3(0.62, 0.62, 0.6) : c < 5.5 ? vec3(0.06, 0.07, 0.085)
        : c < 6.5 ? (some < 0.3 ? vec3(0.3, 0.19, 0.12) : some < 0.55 ? vec3(0.12, 0.24, 0.2) : some < 0.8 ? vec3(0.38, 0.1, 0.08) : vec3(0.14, 0.2, 0.34)) : iWall.rgb;
      if (aFace.w < 60.0) vWall = vec2(3.0);
    } else {
      vPaint = aFace.w > 110.0 ? vec3(0.27, 0.21, 0.15) : iWall.rgb; // trunk, crown
      // a crown is round, however few corners it has
      if (aFace.w < 110.0) vN = normalize(vec3(vP.x - iPlace.x, 0.9 * (vP.y - iPlace.y - 0.62 * iSize.y), vP.z - iPlace.z));
    }
  }
  #endif
  #ifdef USE_INSTANCING
  vP = (instanceMatrix * vec4(position, 1.0)).xyz;
  vN = normalize(mat3(instanceMatrix) * vN);
  if (min(vPaint.r, min(vPaint.g, vPaint.b)) > 0.995) vPaint = carPaint(aTint);
  #endif
  gl_Position = projectionMatrix * viewMatrix * vec4(bent(vP), 1.0);
  #ifdef FAR
  gl_Position.z = ${logZ('gl_Position.w')} * gl_Position.w;
  #else
  #include <logdepthbuf_vertex>
  #endif
}
`;

/** Walls, roofs and everything small that sticks out of them. Outlines and heights are real; windows, rooms and doors are made up.
 *  Windows are set into the wall and have rooms behind them, but they add no triangles: the shader follows your line of sight into the opening. */
export const CITY_F = /* glsl */ `
${HEAD_F}
${SHADOW_F}
${LIT}
${BOUNCE}
uniform float uWet, uWhite;
uniform vec4 uWindow;   // houses: half the width of a window (least, and how much more) and its lower and upper edge, all as part of its cell
uniform vec4 uShutters; // colour, and which share of houses has them
uniform vec3 uFrame;    // window frames
uniform float uStone;   // churches and palaces: 0 bare walls, 1 pointed windows, 2 round arches
varying vec3 vP;
varying vec3 vN;
varying vec2 vWall;
varying vec3 vPaint;
flat varying float vSeed;
flat varying float vKind;
float rnd(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + vSeed * 37.0) * 43758.5453); }
// 1 inside [a, b] of the unit cell, with edges as wide as a pixel
float bar(float x, float a, float b, float w) { return smoothstep(a - w, a + w, x) * (1.0 - smoothstep(b - w, b + w, x)); }
// the surface leans this way and that: two numbers from the noise tilt it
vec3 rough3(vec3 n, vec3 t, vec3 p, float much) { return normalize(n + much * (t * (texture(uNoise, p).r - 0.5) + vec3(0.0, texture(uNoise, p.zxy + 0.37).r - 0.5, 0.0))); }
// how far inside an opening: straight sides and a flat, round or pointed top
float hole(vec2 q, vec2 h, float top) {
  if (top < 0.5) return max(abs(q.x) - h.x, abs(q.y) - h.y);
  float spring = h.y - h.x * (top > 1.5 ? 1.0 : 1.73);
  if (q.y < spring) return max(abs(q.x) - h.x, -h.y - q.y);
  return top > 1.5 ? length(vec2(q.x, q.y - spring)) - h.x : length(vec2(abs(q.x) + h.x, q.y - spring)) - 2.0 * h.x;
}
// bricks or blocks: x how much joint, y a number for each stone
vec2 courses(vec2 p, vec2 size, float joint, vec2 px) {
  vec2 q = p / size;
  q.x += 0.5 * mod(floor(q.y), 2.0);
  vec2 f = abs(fract(q) - 0.5) * size;
  vec2 j = 0.5 * size - joint;
  float line = max(smoothstep(j.x - px.x, j.x + px.x, f.x), smoothstep(j.y - px.y, j.y + px.y, f.y));
  return vec2(line, rnd(floor(q)));
}
// what a window mirrors: the sky, and below the horizon the sunlit town across the street
vec3 mirrored(vec3 r) {
  vec3 town = vec3(0.4, 0.4, 0.41) * (uSunColor * 0.6 + vec3(0.25)) * smoothstep(-0.12, 0.3, uSun.y);
  float clear_ = smoothstep(-0.12, 0.1, r.y);
  if (uTallOn > 0.5 && uFine > 0.5) {
    // towers that stand in the way of the sky: three steps along the line of sight
    float away = 26.0;
    for (int i = 0; i < 3; i++) {
      vec3 q = vP + r * away;
      vec4 t = tallAt(q.xz);
      float over = t.b + t.a - q.y;
      float in_ = smoothstep(-1.0, 5.0, over) * step(1.0, t.a) * step(max(abs(q.x), abs(q.z)), 2380.0);
      float band = 0.72 + 0.4 * smoothstep(0.35, 0.65, fract(q.y / 3.9)) * step(away, 90.0);
      town = mix(town, town * band * mix(1.35, 0.6, clamp(over / 90.0, 0.0, 1.0)), in_ * clear_);
      clear_ *= 1.0 - in_;
      away *= 2.7;
    }
  }
  return mix(town, skyMirror(vec3(r.x, max(r.y, 0.02), r.z)), clear_);
}
uniform vec4 uBalcony; // share of houses with them, 1: along the whole wall, 1: with walls instead of railings, height of the sill
uniform vec3 uTrim;
/** Balconies painted on the wall, where the real ones are too far off to be built: floor, railing and shade (cityDetails.ts has the same ones). */
void balconies(inout vec3 c, vec3 wall, vec3 lum, vec2 at, vec2 px, float size, float dist) {
  float seen = smoothstep(45.0, 85.0, dist) * (1.0 - smoothstep(0.35, 1.1, size));
  if (seen <= 0.0 || fract(vSeed * 47.0) >= uBalcony.x || at.y < 3.0) return;
  float w = 2.5 + 1.3 * fract(vSeed * 5.0);
  float y = at.y - (uBalcony.w < 0.2 ? uBalcony.w * 3.2 - 0.12 : 0.0);
  float k = floor((y + 0.9) / 3.2);
  y -= k * 3.2;
  if (k < 1.0) return;
  float id = floor(at.x / w), x = abs(at.x - (id + 0.5) * w);
  float half_ = w * (uWindow.x + uWindow.y * fract(vSeed * 3.0));
  float there = 1.0, tall = 1.0, across = 1.0;
  if (uBalcony.y < 0.5) {
    float every = fract(vSeed * 37.0) < 0.4 ? 1.0 : 2.0;
    there = step(abs(mod(id - floor(fract(vSeed * 89.0) * every), every)), 0.1);
    across = 1.0 - smoothstep(half_ + 0.35 - px.x, half_ + 0.35 + px.x, x);
  } else if (uBalcony.z < 0.5 && k != 2.0) {
    across = 1.0 - smoothstep(half_ - px.x, half_ + px.x, x);
    tall = 0.0;
  }
  float on = seen * there * across;
  float slab = bar(y, -0.2, 0.02, px.y) * tall, rail = bar(y, 0.02, 1.0, px.y), under = bar(y, -0.9, -0.2, px.y) * tall;
  c *= 1.0 - 0.42 * on * under * (0.4 + 0.6 * clamp(lum.g, 0.0, 1.0));
  c = mix(c, uTrim * lum * 0.95, on * slab);
  if (uBalcony.z > 0.5) c = mix(c, wall * lum * 1.02, on * rail);
  else {
    float bars = mix(step(fract(at.x / 0.26), 0.45), 0.45, smoothstep(0.05, 0.13, px.x));
    c = mix(c, vec3(0.03, 0.03, 0.035) + 0.05 * lum, on * rail * max(bars, bar(y, 0.93, 1.0, px.y)) * 0.8);
  }
}
void main() {
  aboveWater(vP);
  float dist = length(vP - uEye);
  vec3 v = (uEye - vP) / dist;
  gGrey = 0.5; gSun = 1.85; gFill = 1.4;
  vec3 n = normalize(vN), flat_n = n;
  float code = floor(vKind + 0.5);
  float kind = mod(code, 8.0), mat_ = floor(code / 16.0);
  bool roof = mod(floor(code / 8.0), 2.0) > 0.5;
  float day = smoothstep(-0.12, 0.1, uSun.y);
  float dark = 1.0 - smoothstep(-0.1, 0.03, uSun.y);
  vec3 side = normalize(vec3(-n.z, 0.0, n.x) + 1e-5); // along the wall
  vec3 col = vPaint;
  float grime = texture(uNoise, vP / 19.0).r, fine = texture(uNoise, vP / 1.7).r;
  vec2 px = max(fwidth(vWall), 1e-4);
  float size = max(px.x, px.y); // metres in a pixel
  float close = 1.0 - smoothstep(0.02, 0.06, size);
  // little sky reaches the foot of a wall
  gOpen = roof || kind == 5.0 ? 1.0 : mix(0.7, 1.0, smoothstep(0.0, 22.0, vWall.y));
  float sees = between(vP, roof ? vec3(0.0) : n);
  gOpen *= sees;
  float sun = 1.0;          // 0: in the shade of its own opening
  float shine = 0.0, gloss = 0.4, mirror = 0.0;
  vec3 glow = vec3(0.0), near_ = vec3(0.0);
  float cut = 1.0;          // 0: in the shade of what stands out of the same wall
  float nearer = 0.0;       // how much of the close-up version shows
  col *= 0.86 + 0.2 * grime + (kind == 0.0 ? 0.07 : 0.16) * (fine - 0.5) * exp(-dist / 60.0);

  if (kind == 5.0) {
    // things made of triangles: 0 plain, 1 metal and paint, 2 glass, 3 lamp, 4 railing, 5 tiles, 6 leaves, 7 sheet metal
    if (mat_ == 4.0) {
      float w = 0.13, f = abs(fract(vWall.x / w) - 0.5) * w;
      float e = px.x;
      float bars = max(1.0 - smoothstep(0.012 - e, 0.012 + e, f), max(step(0.93, vWall.y), step(vWall.y, 0.07)));
      float curl = 1.0 - smoothstep(0.012 - e, 0.012 + e, abs(length(vec2(f, mod(vWall.y, 0.31) - 0.155)) - 0.05));
      bars = max(bars, vSeed > 0.5 ? curl : 0.0);
      float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      #ifdef TOWN
      float thin_ = 0.36 * (1.0 - smoothstep(0.04, 0.08, e)); // too far to see: gone, instead of a pattern of dots
      #else
      float thin_ = 0.36;
      #endif
      if (mix(bars, thin_, smoothstep(0.03, 0.08, e)) < mix(0.5, grain, smoothstep(0.03, 0.08, e))) discard;
      if (!gl_FrontFacing) n = -n;
      shine = 0.4;
    } else if (mat_ == 1.0) { shine = 1.0; gloss = 0.28; mirror = 0.3; }
    else if (mat_ == 2.0) { shine = 1.0; gloss = 0.12; mirror = 0.75; }
    else if (mat_ == 3.0) {
      if (vSeed > 0.15 && vSeed < 0.35) {
        // a sign: strokes that look like writing from across the street
        vec2 q = vWall / 0.46, g = fract(q) * vec2(4.0, 5.0);
        vec2 s = floor(g);
        float ink = step(0.42, rnd(floor(q) * 7.0 + s)) * step(0.5, s.x) * step(s.x, 3.5) * step(0.5, s.y) * step(rnd(floor(q)), 0.88);
        ink *= 1.0 - smoothstep(0.03, 0.08, size);
        col = mix(vPaint, vPaint.g > 0.6 ? vec3(0.12, 0.06, 0.05) : vec3(0.96, 0.94, 0.88), ink) * 0.8;
        glow = col * (0.06 + 1.1 * dark);
      } else glow = vPaint * (vSeed > 0.98 ? 0.85 : 0.04 + 1.7 * dark);
    }
    else if (mat_ == 5.0) {
      // rows of round tiles
      vec2 q = vWall / vec2(0.24, 0.36);
      float hump = cos((fract(q.x) - 0.5) * 6.2832);
      float fade = 1.0 - smoothstep(0.04, 0.12, size);
      n = normalize(n - side * sin((fract(q.x) - 0.5) * 6.2832) * 0.5 * fade);
      col *= 1.0 + fade * (0.16 * hump - 0.4 * (1.0 - smoothstep(0.0, 0.14, fract(q.y))) + 0.34 * (rnd(floor(q)) - 0.5));
    } else if (mat_ == 6.0) {
      #ifdef TOWN
      // bunches of leaves with gaps at the edge, so that no straight outline is left
      float bunch = texture(uNoise, vP / 5.5).r, leaf = texture(uNoise, vP / 1.3).r;
      float seen = 1.0 - smoothstep(0.12, 0.6, size);
      #ifndef FAR
      if (abs(dot(n, v)) < (0.75 * bunch + 0.5 * leaf - 0.22) * seen) discard;
      #endif
      col *= mix(1.0, 0.45 + 1.1 * bunch, 1.0 - smoothstep(0.6, 2.5, size));
      n = rough3(n, side, vP / 3.4, 1.8 * seen);
      #endif
      col *= 0.55 + 0.9 * texture(uNoise, vP * 1.9).r; n = rough3(n, side, vP * 1.7, 2.2); }
    else if (mat_ == 7.0) {
      float f = abs(fract(vWall.x / 0.6) - 0.5) * 0.6, e = px.x;
      float seam = (1.0 - smoothstep(0.02 - e, 0.02 + e, f)) * (1.0 - smoothstep(0.1, 0.25, e));
      col *= 1.0 + 0.3 * seam - 0.12 * fine;
      shine = 0.5; gloss = 0.4;
    }
  } else if (roof) {
    // gravel and felt on flat roofs, seams and stains
    float flat_ = smoothstep(0.9, 0.99, n.y);
    float grit = texture(uNoise, vP * 0.9).r;
    col *= 0.88 + 0.2 * texture(uNoise, vec3(vP.xz / 6.0, 0.4)).r + 0.3 * (grit - 0.5) * close;
    vec2 seam = abs(fract(vP.xz / vec2(4.1, 9.0) + vSeed) - 0.5) * vec2(4.1, 9.0);
    col *= 1.0 - 0.18 * flat_ * (1.0 - smoothstep(0.04, 0.04 + 2.0 * size, min(seam.x, seam.y))) * (1.0 - smoothstep(0.1, 0.3, size));
    if (kind == 0.0 && flat_ < 0.5) {
      // tiles where it slopes
      vec2 q = vec2(dot(vP.xz, normalize(vec2(-n.z, n.x) + 1e-5)) / 0.26, vP.y / 0.2);
      float fade = 1.0 - smoothstep(0.04, 0.14, size);
      col *= 1.0 + fade * (0.15 * cos((fract(q.x) - 0.5) * 6.2832) - 0.35 * (1.0 - smoothstep(0.0, 0.16, fract(q.y))) + 0.3 * (rnd(floor(q)) - 0.5));
    }
    n = rough3(n, side, vP * 1.3, 0.35 * close);
  } else if (kind == 3.0) {
    // iron: uprights, cross bars and diagonals, and thinner ones between them; far away it's a haze of them
    float w = 6.0;
    vec2 q = vWall / w, f = fract(q), g = fract(q * 4.0);
    float e = size / w;
    float beam = max(max(bar(f.x, -0.1, 0.07, e), bar(f.x, 0.93, 1.1, e)), max(bar(f.y, -0.1, 0.06, e), bar(f.y, 0.94, 1.1, e)));
    beam = max(beam, max(bar(abs(f.x - f.y), -0.1, 0.065, e), bar(abs(f.x + f.y - 1.0), -0.1, 0.065, e)));
    float big = beam;
    float e4 = e * 4.0;
    float thin = max(max(bar(abs(g.x - g.y), -0.1, 0.05, e4), bar(abs(g.x + g.y - 1.0), -0.1, 0.05, e4)), bar(g.y, -0.1, 0.05, e4));
    // the thin ones lie inside the big frames
    beam = max(beam, thin * (1.0 - smoothstep(0.1, 0.4, e4)) * step(0.4, max(bar(f.x, 0.0, 0.3, 0.001), bar(f.x, 0.7, 1.0, 0.001)) + bar(f.y, 0.0, 0.26, 0.001)));
    float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    if (mix(beam, 0.62, smoothstep(0.1, 0.35, e)) < mix(0.5, grain, smoothstep(0.1, 0.35, e))) discard;
    if (!gl_FrontFacing) { n = -n; col *= 0.6; }
    // rivets, and the raised edges of the beams
    vec2 rv = fract(vWall / 0.42) - 0.5;
    col *= 1.0 + (1.0 - smoothstep(0.05, 0.12, size)) * (0.35 * (1.0 - smoothstep(0.1, 0.16, length(rv))) - 0.12) - 0.3 * (1.0 - big);
    shine = 0.35;
    glow = vec3(1.0, 0.68, 0.3) * 0.57 * (1.0 - day) * mix(1.0, 0.75, fine);
  } else if (kind == 6.0) {
    // fronts of towers: bays from pier to pier, and floors. 0 stone piers, 1 thin fins, 2 bands, 3 deep small windows, 4 a frame of concrete, 5 dark glass,
    // 6 balconies, 7 bare panels
    float H = mat_ == 6.0 ? 3.1 : 3.9;
    vec2 q = vec2(vWall.x, vWall.y / H), e = vec2(px.x, px.y / H), f = fract(q), id = floor(q);
    float P = mat_ == 0.0 ? 0.27 : mat_ == 1.0 ? 0.055 : mat_ == 2.0 ? 0.0 : mat_ == 3.0 ? 0.2 : mat_ == 4.0 ? 0.11 : mat_ == 5.0 ? 0.025 : mat_ == 6.0 ? 0.03 : 0.5;
    float S = mat_ == 0.0 ? 0.34 : mat_ == 1.0 ? 0.2 : mat_ == 2.0 ? 0.4 : mat_ == 3.0 ? 0.5 : mat_ == 4.0 ? 0.22 : mat_ == 5.0 ? 0.08 : mat_ == 6.0 ? 0.36 : 1.0;
    vec2 melt = smoothstep(0.3, 0.9, e);
    // the ground floor is a lobby or shops: taller panes, with a band over them
    bool lobby = id.y == 0.0 && mat_ != 7.0 && vWall.y > -3.0;
    if (lobby) { P = min(P, 0.09); S = 0.1; }
    // thinner than a pixel: paler instead, or they would break up into dashes
    vec2 thin_ = min(vec2(1.0), vec2(2.0 * P, S) / max(e, 1e-4));
    float pier = P > 0.0 ? mix((1.0 - bar(f.x, P, 1.0 - P, e.x)) * thin_.x, 2.0 * P, melt.x) : 0.0;
    float sill = mix((1.0 - bar(f.y, S, 1.01, e.y)) * thin_.y, S, melt.y);
    // every dozen floors a band of louvres, where the machines are
    float plant = mat_ == 7.0 || mat_ == 6.0 ? 0.0 : step(mod(id.y + floor(vSeed * 11.0), 17.0), 0.5) * step(6.0, id.y) * (1.0 - melt.y);
    vec3 under = mat_ == 0.0 ? vec3(0.2, 0.205, 0.215) + 0.12 * vPaint : mat_ == 1.0 ? vPaint * 0.62 : mat_ == 5.0 ? vPaint * 0.45 : vPaint * 0.94;
    float glass = (1.0 - pier) * (1.0 - sill) * (1.0 - plant);
    vec3 skin = mix(under, vPaint, pier);
    float band_ = lobby ? bar(f.y, 0.84, 1.01, e.y) * (1.0 - melt.y) : 0.0;
    glass *= 1.0 - band_;
    skin = mix(skin, vPaint * 0.7 + 0.06, band_);
    skin = mix(skin, vPaint * (0.5 + 0.25 * step(0.5, fract(vWall.y / 0.3)) * close), plant * (1.0 - pier));
    float own = rnd(id);
    // blinds in some of the windows
    vec3 pane = mix(vec3(0.05, 0.062, 0.075), vPaint * 0.18, 0.35);
    float blind = step(0.72, own) * step(1.0 - 0.75 * fract(own * 17.0), (f.y - S) / max(1.0 - S, 0.01)) * (1.0 - max(melt.x, melt.y));
    pane = mix(pane, vec3(0.5, 0.48, 0.44), blind * (mat_ == 5.0 ? 0.25 : 0.7));
    if (lobby) pane = mix(pane, vec3(0.34, 0.27, 0.19) * (0.5 + 0.9 * rnd(vec2(floor(q.x / 4.0), 3.0))), 0.45 * close);
    col = mix(skin * (0.9 + 0.16 * grime), pane, glass);
    // stone: its joints and stains
    if (mat_ == 0.0 || mat_ >= 3.0 && mat_ != 5.0) col *= 1.0 + (1.0 - glass) * (0.1 * (fine - 0.5) - 0.16 * smoothstep(0.5, 0.8, texture(uNoise, vec3(vP.xz / 2.4, vP.y / 40.0)).r));
    // what stands out throws its shade on what lies deeper
    float deep = mat_ == 1.0 ? 0.05 : mat_ == 5.0 ? 0.02 : mat_ == 6.0 ? 0.3 : 0.11;
    float toSun = max(dot(uSun, n), 0.06);
    vec2 to = vec2(dot(uSun, side), uSun.y * 0.8) / toSun * deep;
    float casts = max(P > 0.0 ? 1.0 - bar(fract(q.x + clamp(to.x, -0.45, 0.45)), P, 1.0 - P, e.x) : 0.0, mat_ == 1.0 || mat_ == 5.0 ? 0.0 : 1.0 - bar(fract(q.y + clamp(to.y, 0.0, 0.6)), S, 1.01, e.y));
    cut = 1.0 - casts * (1.0 - pier) * (1.0 - sill * step(1.5, mat_)) * (1.0 - max(melt.x, melt.y)) * 0.85;
    gOpen *= 1.0 - 0.3 * (1.0 - pier) * (1.0 - melt.x) * step(0.1, deep);
    float edge = (bar(f.x, P - 0.05, P + 0.015, e.x) - bar(f.x, 1.0 - P - 0.015, 1.0 - P + 0.05, e.x)) * (1.0 - melt.x) * step(0.01, P);
    n = normalize(n + side * edge * 0.7);
    mirror = glass * (mat_ == 5.0 || mat_ == 1.0 ? 0.92 : 0.7) * (1.0 - (mat_ == 5.0 || mat_ == 1.0 ? 0.12 : 0.45) * blind) + (mat_ == 1.0 || mat_ == 7.0 ? 0.18 : 0.0) * (1.0 - glass);
    shine = mix(mat_ == 1.0 || mat_ == 7.0 ? 0.8 : 0.1, 1.0, glass); gloss = mix(0.34, 0.14, glass);
    // lights after dark, in fewer and bigger dots the farther off
    float many_ = max(log2(max(e.x, e.y) * 1.5), 0.0), some = exp2(floor(many_));
    float lit_ = mix(pow(rnd(floor(q / some) + some), 5.0), pow(rnd(floor(q / (some * 2.0)) + some * 2.0), 5.0), fract(many_));
    glow = glass * dark * (0.12 + 2.3 * mix(lit_, 0.167, clamp(many_ * 0.22, 0.0, 0.85))) * mix(vec3(1.0, 0.72, 0.4), vec3(0.86, 0.92, 1.0), step(0.6, rnd(id + 3.0)));
  } else {
    bool tower = kind == 2.0, house = kind == 0.0;
    // what the wall is made of
    if (house) {
      if (mat_ == 1.0) {
        vec2 j = courses(vWall, vec2(0.23, 0.077), 0.006, px);
        float fade = 1.0 - smoothstep(0.015, 0.05, size);
        col *= 1.0 + fade * 0.42 * (j.y - 0.5);
        col = mix(col, vec3(0.55, 0.52, 0.47) * (0.4 + dot(vPaint, vec3(0.33))), j.x * 0.6 * fade + 0.1 * (1.0 - fade));
        n = rough3(n, side, vP * 3.1, 0.35 * fade * (1.0 - j.x));
      } else if (mat_ == 2.0) {
        vec2 j = courses(vWall, vec2(1.05, 0.4), 0.007, px);
        float fade = 1.0 - smoothstep(0.03, 0.12, size);
        col *= 1.0 + fade * (0.12 * (j.y - 0.5) - 0.32 * j.x);
        n = rough3(n, side, vP * 1.9, 0.22 * close);
      } else if (mat_ == 3.0) {
        vec2 j = courses(vec2(vWall.x, vWall.y), vec2(3.0, 3.2), 0.012, px);
        col *= 1.0 - 0.35 * j.x * (1.0 - smoothstep(0.05, 0.2, size));
      } else n = rough3(n, side, vP * 2.3, 0.3 * close);
      // rain leaves streaks, and the street its dirt
      col *= 1.0 - 0.2 * smoothstep(0.5, 0.8, texture(uNoise, vec3(vP.xz / 1.3, vP.y / 24.0)).r) * grime - 0.22 * exp(-max(vWall.y, 0.0) / 0.7);
    } else if (!tower) {
      vec2 j = courses(vWall, vec2(1.5, 0.62), 0.012, px);
      float fade = 1.0 - smoothstep(0.08, 0.3, size);
      col *= 1.0 + fade * (0.2 * (j.y - 0.5) - 0.38 * j.x);
      col *= 1.0 - 0.28 * smoothstep(0.52, 0.8, texture(uNoise, vec3(vP.xz / 2.1, vP.y / 17.0)).r);
      n = rough3(n, side, vP * 0.9, 0.5 * close);
      glow = col * vec3(1.0, 0.74, 0.42) * 0.55 * (1.0 - day) * exp(-max(vWall.y, 0.0) / 40.0);
    }
    // the openings: a cell of the wall, and where in it the opening is
    vec2 cell, half_, mid;
    float top = 0.0, deep = 0.24;
    bool shop = false, door = false, any_ = true;
    float style = fract(vSeed * 13.0);
    if (kind == 4.0) {
      cell = vec2(6.9, 11.8);
      half_ = vec2(2.1, 3.9);
      mid = vec2(3.45, 4.5);
      top = 2.0;
      deep = 3.2;
      any_ = vWall.y < 35.4 && vWall.y > 0.0;
    } else if (kind == 1.0) {
      cell = vec2(4.6, 9.0);
      half_ = uStone > 1.5 ? vec2(1.2, 2.9) : vec2(0.95, 3.3);
      mid = vec2(2.3, 4.4);
      top = uStone > 1.5 ? 2.0 : 1.0;
      deep = uStone > 1.5 ? 0.9 : 0.5;
      any_ = mat_ == 1.0 && uStone > 0.5 && vWall.y > 0.0;
    } else if (tower) {
      cell = vec2(1.6 + 1.4 * fract(vSeed * 7.0), 3.9);
      bool old = style < 0.34;
      half_ = cell * (old ? vec2(0.31, 0.3) : vec2(style > 0.7 ? 0.5 : 0.47, 0.425));
      mid = cell * vec2(0.5, 0.55);
      deep = old ? 0.32 : 0.08;
    } else {
      cell = vec2(2.5 + 1.3 * fract(vSeed * 5.0), 3.2);
      half_ = cell * vec2(uWindow.x + uWindow.y * fract(vSeed * 3.0), 0.5 * (uWindow.w - uWindow.z));
      mid = cell * vec2(0.5, 0.5 * (uWindow.z + uWindow.w));
    }
    vec2 at = vWall;
    vec2 id = floor(at / cell);
    if (house && at.y < cell.y) {
      shop = fract(vSeed * 11.0) > 0.45;
      if (shop) {
        cell = vec2(4.6, cell.y);
        id = floor(at / cell);
        half_ = vec2(2.05, 1.22);
        mid = vec2(2.3, 1.62);
        deep = 0.4;
      }
      door = rnd(vec2(id.x, 3.0)) < (shop ? 0.25 : 0.16);
      if (door) { half_ = vec2(0.62, 1.2); mid.y = 1.2; }
      any_ = at.y > 0.0;
    }
    vec2 q = at - id * cell - mid;
    float blur = smoothstep(0.25, 0.7, max(px.x / cell.x, px.y / cell.y));
    float d = hole(q, half_, top);
    float open = any_ ? 1.0 - smoothstep(-size * 0.7, size * 0.7, d) : 0.0;
    float share = any_ ? 4.0 * half_.x * half_.y / (cell.x * cell.y) * (top > 0.0 ? 0.85 : 1.0) : 0.0;
    float shareNow = share;
    nearer = open > 0.0 ? 1.0 - blur : 0.0;
    if (any_ && blur < 1.0) {
      if (house && !shop && !door || kind == 1.0) {
        // a surround of paler stone with its edge, a sill, and the shade under the sill
        float w = kind == 1.0 ? 0.3 : 0.13;
        float rim = (1.0 - smoothstep(w - size, w + size, d)) * (1.0 - open);
        float line = 1.0 - smoothstep(0.0, 0.02 + size, abs(d - w));
        float seen = 1.0 - smoothstep(0.03, 0.12, size);
        bool shut = house && fract(vSeed * 17.0) < uShutters.w;
        if (shut) {
          // shutters folded back against the wall
          float x = abs(q.x) - half_.x;
          float leaf = bar(x, 0.03, half_.x - 0.02, px.x) * bar(q.y, -half_.y, half_.y, px.y);
          float slat = fract(at.y / 0.07);
          float rail = max(1.0 - bar(x, 0.09, half_.x - 0.08, px.x), 1.0 - bar(abs(q.y), 0.05, half_.y - 0.07, px.y));
          vec3 paint = uShutters.rgb * (0.8 + 0.4 * fract(vSeed * 23.0));
          paint *= mix(1.0, mix(0.55 + 0.6 * slat, 1.0, rail), 1.0 - smoothstep(0.02, 0.06, size));
          float gap = bar(x, -0.01, half_.x + 0.03, px.x) * bar(q.y, -half_.y - 0.05, half_.y, px.y);
          col *= 1.0 - 0.45 * gap * (1.0 - leaf) * seen;
          col = mix(col, paint, leaf);
        } else col *= 1.0 + rim * 0.14 * (1.0 - blur) - 0.28 * line * seen * (1.0 - open);
        float under = -half_.y - q.y; // below the opening
        float wide = 1.0 - smoothstep(-size, size, abs(q.x) - half_.x - 0.12);
        col *= 1.0 + wide * seen * (0.16 * bar(under, 0.0, 0.1, px.y) - (0.2 + 0.3 * day) * bar(under, 0.1, 0.13 + 0.12 * clamp(uSun.y, 0.0, 1.0), px.y));
      }
      if (tower && deep < 0.2) {
        // floors between the panes, of darker glass or metal
        col = mix(vPaint * (0.55 + 0.5 * fract(vSeed * 19.0)), vec3(0.5), 0.12);
        shine = 0.6; gloss = 0.3; mirror = 0.25;
      }
      if (open > 0.0) {
        vec3 col0 = col, n0 = n;
        float open0 = gOpen;
        // follow the line of sight into the opening
        float in_ = max(dot(v, flat_n), 0.03);
        vec2 slip = vec2(-dot(v, side), -v.y) / in_;
        vec2 h = q + slip * deep;
        float z = deep;
        vec3 face = flat_n;
        bool through = hole(h, half_, top) < 0.0;
        if (!through) {
          // it meets the side of the opening
          if (top < 0.5) {
            vec2 t = (sign(slip) * half_ - q) / (abs(slip) + 1e-4) * sign(slip);
            t = abs(t);
            z = clamp(min(t.x, t.y), 0.0, deep);
            face = t.x < t.y ? -sign(slip.x) * side : vec3(0.0, -sign(slip.y), 0.0);
          } else {
            float a = 0.0, b = deep;
            for (int i = 0; i < 7; i++) { float m = 0.5 * (a + b); if (hole(q + slip * m, half_, top) < 0.0) a = m; else b = m; }
            z = a;
            vec2 w = q + slip * z;
            float spring = half_.y - half_.x * (top > 1.5 ? 1.0 : 1.73);
            face = w.y < spring ? -sign(w.x) * side : normalize(-(w.x + (top > 1.5 ? 0.0 : sign(w.x) * half_.x)) * side - vec3(0.0, w.y - spring, 0.0));
          }
          h = q + slip * z;
        }
        // does the sun get in here, or does the wall shade it?
        float toSun = dot(uSun, flat_n);
        vec2 way = h + vec2(dot(uSun, side), uSun.y) / max(toSun, 0.02) * z;
        float lit = toSun > 0.0 ? 1.0 - smoothstep(-0.02 - size, 0.02 + size, hole(way, half_, top)) : 0.0;
        vec3 paint = col, inner = vec3(0.0);
        float pane = 0.0, open2 = gOpen;
        vec3 face2 = face;
        if (!through) { paint = col * (house ? 1.05 : 0.9); open2 *= mix(1.0, 0.45, z / deep); }
        else if (kind == 4.0) {
          paint = col * 0.5;
          open2 *= 0.14 + 0.2 * smoothstep(half_.y, -half_.y, h.y);
          glow += vec3(1.0, 0.62, 0.28) * 0.9 * (1.0 - day);
        }
        else {
          vec2 a = abs(h);
          float frame, w = tower ? 0.045 : 0.065;
          if (top > 0.0) {
            // stone tracery and lead
            float s = half_.x * 2.0 / 3.0;
            frame = max(1.0 - smoothstep(0.05, 0.05 + size, abs(fract(h.x / s + 0.5) - 0.5) * s), 1.0 - smoothstep(0.04, 0.04 + size, abs(fract(h.y / 1.3) - 0.5) * 1.3));
            frame = max(frame, smoothstep(-0.1 - size, -0.1, hole(h, half_, top)));
          } else {
            frame = max(smoothstep(half_.x - w - size, half_.x - w, a.x), smoothstep(half_.y - w - size, half_.y - w, a.y));
            float panes = shop ? 3.0 : half_.x > 0.42 && !tower ? 2.0 : 1.0;
            float s = 2.0 * half_.x / panes;
            if (panes > 1.5) frame = max(frame, 1.0 - smoothstep(0.03, 0.03 + size, abs(fract((h.x + half_.x) / s + 0.5) - 0.5) * s));
            if (!door && (house || deep > 0.2)) frame = max(frame, 1.0 - smoothstep(0.022, 0.022 + size, abs(h.y - half_.y * (shop ? 0.55 : 0.36))));
          }
          frame *= 1.0 - smoothstep(0.045, 0.12, size); // thinner than a dot they would make black crosses of the panes
          vec3 wood = tower ? vPaint * 0.45 + 0.05 : kind == 1.0 ? col * 0.8 : mix(uFrame, uFrame * vec3(0.35, 0.33, 0.3), step(0.75, fract(vSeed * 29.0)));
          if (door && !shop) {
            // a panelled door with a window over it
            vec2 p = abs(fract(vec2(h.x / 0.6 + 0.5, (h.y + half_.y) / 0.8)) - 0.5);
            wood = mix(vec3(0.22, 0.13, 0.08), mix(vec3(0.08, 0.16, 0.13), vec3(0.1, 0.12, 0.2), step(0.5, rnd(id))), step(0.35, rnd(id + 2.0)));
            wood *= 1.0 - 0.45 * bar(max(p.x, p.y), 0.33, 0.4, 2.0 * size);
            frame = max(frame, step(h.y, half_.y - 0.45));
          }
          paint = mix(paint, wood, frame);
          pane = 1.0 - frame;
          open2 *= 0.75;
          float r1 = rnd(id), r2 = rnd(id + 7.0), r3 = rnd(id + 3.0);
          if (kind != 1.0) {
            // the room behind: walls, floor and ceiling where the line of sight meets them
            float wide = tower ? 9.0 : cell.x, high = cell.y - 0.35, far_ = tower ? 8.0 : shop ? 6.0 : 4.2;
            vec2 room = vec2(tower ? mod(at.x + slip.x * z, wide) - 0.5 * wide : h.x, h.y + mid.y - 0.12);
            vec3 t = vec3((sign(slip.x) * 0.5 * wide - room.x) / (abs(slip.x) + 1e-3) * sign(slip.x), ((slip.y > 0.0 ? high : 0.0) - room.y) / (abs(slip.y) + 1e-3) * sign(slip.y), far_);
            t = abs(t);
            float back = min(min(t.x, t.y), t.z);
            vec2 end = room + slip * back;
            vec3 tone = mix(vec3(0.75, 0.68, 0.56), mix(vec3(0.6, 0.68, 0.7), vec3(0.78, 0.62, 0.5), step(0.5, r2)), step(0.4, r3));
            vec3 room3 = tone;
            float lampOn = step(1.0 - (shop ? 0.75 : tower ? 0.45 : 0.36), rnd(tower ? vec2(floor(id.x * cell.x / 9.0), id.y) : id + 11.0));
            if (back == t.y) {
              if (slip.y > 0.0) {
                room3 = vec3(0.85);
                // strips of light on office ceilings
                float strip = bar(fract(end.x / 1.5), 0.36, 0.64, 0.03) * bar(fract(back / 2.0), 0.15, 0.85, 0.03);
                if (tower || shop) inner += vec3(1.0, 0.96, 0.88) * strip * (0.25 * day + 1.3 * lampOn);
              } else room3 = mix(vec3(0.36, 0.24, 0.15), vec3(0.4, 0.4, 0.42), step(0.5, r1));
            } else if (back == t.z) {
              // pictures, shelves and doors on the back wall
              vec2 c = vec2(end.x / wide * (tower ? 5.0 : 2.0), end.y / high);
              float item = bar(fract(c.x + r1), 0.2, 0.62, 0.01) * bar(c.y, r2 > 0.5 ? 0.0 : 0.45, 0.72, 0.01);
              room3 = mix(tone, mix(vec3(0.24, 0.16, 0.1), vec3(0.2, 0.3, 0.36), step(0.5, rnd(floor(vec2(c.x + r1, 1.0))))), item);
            } else if (shop) room3 *= mix(1.0, 0.45, bar(fract(end.y / 0.55), 0.0, 0.22, 0.02)) * (0.6 + 0.8 * rnd(floor(vec2(back / 0.3, end.y / 0.55))));
            // daylight falls off with the distance from the window; lamps light all of it
            vec3 by = vec3(0.62, 0.66, 0.7) * day * 0.6 * exp(-back * 0.32) * (0.6 + 0.4 * step(0.5, dayLight()));
            vec3 lamp = mix(vec3(1.0, 0.72, 0.4), vec3(0.95, 0.95, 0.9), tower ? step(0.35, r3) : 0.0) * lampOn * (0.12 * day + 1.25 * dark * (0.6 + 0.6 * r2)) * (0.75 + 0.25 * end.y / high);
            inner += room3 * (by + lamp);
            if (house && !shop) {
              // curtains, drawn more or less
              float drawn = r3 < 0.18 ? 0.0 : r3 < 0.75 ? 0.62 : 1.1;
              float cloth = smoothstep(half_.x * drawn - size, half_.x * drawn + size, a.x + 0.025 * sin(h.y * 3.0 + r1 * 6.0));
              vec3 fabric = mix(vec3(0.82, 0.78, 0.7), mix(vec3(0.6, 0.35, 0.28), vec3(0.45, 0.52, 0.5), step(0.5, r1)), step(0.7, r2)) * (0.78 + 0.22 * sin(h.x * 58.0 + 2.0 * sin(h.y * 2.0)));
              inner = mix(inner, fabric * (0.42 * day * (0.5 + 0.5 * lit) + lamp * 0.8), cloth);
            }
          } else inner = vec3(0.05, 0.06, 0.08) * day + mix(vec3(0.9, 0.5, 0.2), vec3(0.3, 0.4, 0.8), step(0.6, rnd(floor(h / 0.35)))) * 0.5 * dark;
        }
        gOpen = mix(gOpen, open2, open);
        n = normalize(mix(n, face2, open));
        col = mix(col, paint, open);
        sun = mix(1.0, lit, open);
        float shade0 = sunlight(vP + normalize(vN) * 0.15, dist) * sun;
        vec3 c0 = col * (light(n, shade0) + bounced(shade0) * gOpen + headlights(vP, n)) + glow * (1.0 - open * 0.6);
        if (shine > 0.0) c0 += uSunColor * min(glint(n, v, gloss), 4.0) * 0.1 * shine * shade0 * day * (1.0 - open);
        if (pane > 0.0) {
          float fres = 0.04 + 0.96 * pow(1.0 - in_, 5.0);
          // panes are never quite true, so each mirrors its own bit of sky
          vec3 r = reflect(-v, flat_n);
          r = normalize(r + (vec3(rnd(id + 5.0), rnd(id + 9.0), 0.5) - 0.5) * 0.05 + 0.012 * (texture(uNoise, vP / 2.6).r - 0.5));
          vec3 sky = mirrored(r);
          sky = mix(sky, vec3(dot(sky, vec3(0.3, 0.59, 0.11))), 0.25);
          vec3 tint = tower ? mix(vec3(1.0), vPaint * 1.5, 0.6) : vec3(0.88, 0.95, 0.93);
          vec3 g = inner * tint * (1.0 - fres) + sky * mix(tower && deep < 0.2 ? 0.55 : 0.12, 1.0, fres) * mix(0.65, 1.0, gOpen);
          g += uSunColor * min(glint(flat_n, v, 0.07), 14.0) * 0.12 * shade0 * day;
          c0 = mix(c0, g, pane * open);
        }
        c0 += col * vec3(1.0, 0.72, 0.42) * (1.0 - day) * 0.62 * exp(-max(vWall.y, 0.0) / 13.0) * (1.0 - open);
        if (house) balconies(c0, col0, light(n0, shade0) + bounced(shade0) * open0, at, px, size, dist);
        near_ = c0 * (1.0 - 0.25 * uWet * (1.0 - open));
        if (blur <= 0.0) {
          gl_FragColor = vec4(shoulder(haze(near_, vP, dist)), 1.0);
          #ifndef FAR
          #include <logdepthbuf_fragment>
          #endif
          return;
        }
        col = col0; n = n0; gOpen = open0; glow = vec3(0.0);
      } else shareNow *= blur;
    }
    // far away: the mean of wall and windows
    if (blur > 0.0 && any_) {
      vec3 g = kind == 4.0 ? col * 0.2 : tower ? vPaint * 0.55 : mix(vec3(0.1, 0.11, 0.12), vPaint * 0.4, 0.4);
      float much = shareNow;
      col = mix(col, g, kind == 1.0 ? much * 0.7 : much);
      if (tower || house) {
        mirror = max(mirror, much * (tower ? 0.8 : 0.35));
        shine = max(shine, much); gloss = 0.2;
        // windows too small to tell apart still sparkle: a few of them share a light that is as big as a pixel
        // going farther they melt into an even glow, instead of turning into blocks
        float many_ = max(log2(max(px.x / cell.x, px.y / cell.y) * 1.5), 0.0), some = exp2(floor(many_));
        float lit_ = mix(pow(rnd(floor(at / (cell * some)) + some), 6.0), pow(rnd(floor(at / (cell * some * 2.0)) + some * 2.0), 6.0), fract(many_));
        float litHere = 0.16 + 2.6 * mix(lit_, 0.143, clamp(many_ * 0.22, 0.0, 0.85));
        glow += much * dark * litHere * mix(vec3(1.0, 0.7, 0.36), vec3(0.85, 0.9, 1.0), step(0.75, rnd(id + 3.0)) * (tower ? 1.0 : 0.3));
      } else if (kind == 4.0) glow += vec3(1.0, 0.62, 0.28) * much * 0.9 * (1.0 - day);
    }
  }
  // snow lies on whatever is flat enough
  if (uWhite > 0.0) {
    float lies = uWhite * smoothstep(0.45, 0.72, n.y) * (0.8 + 0.2 * texture(uNoise, vec3(vP.xz / 9.0, 0.3)).r);
    col = mix(col, vec3(0.9, 0.92, 0.96), lies);
    mirror *= 1.0 - lies;
    shine *= 1.0 - lies;
  }
  col *= 1.0 - 0.25 * uWet;
  float shade = sunlight(vP + normalize(vN) * 0.15, dist) * cut;
  vec3 c = col * (light(n, shade) + bounced(shade) * gOpen + headlights(vP, n));
  if (mirror > 0.0) {
    float fres = 0.05 + 0.95 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
    vec3 r = reflect(-v, n);
    r = normalize(r + (vec3(rnd(floor(vWall / 3.0)), rnd(floor(vWall / 3.0) + 9.0), 0.5) - 0.5) * 0.035);
    // below the horizon it mirrors streets and other buildings
    vec3 sky = mirrored(r);
    sky = mix(sky, vec3(dot(sky, vec3(0.3, 0.59, 0.11))), 0.22);
    c = mix(c, sky, mirror * mix(0.6, 1.0, fres));
  }
  if (shine > 0.0) c += uSunColor * min(glint(n, v, gloss), 14.0) * 0.12 * shine * shade * day;
  c += glow;
  // the glow of the streets on the lower floors
  c += col * vec3(1.0, 0.72, 0.42) * (1.0 - day) * 0.62 * exp(-max(vWall.y, 0.0) / 13.0) * (roof || kind == 5.0 ? 0.0 : 1.0);
  if (kind == 0.0 && !roof && nearer < 1.0) balconies(c, vPaint, light(flat_n, shade) + bounced(shade) * gOpen, vWall, px, size, dist);
  c = mix(c, near_, nearer);
  gl_FragColor = vec4(shoulder(haze(c, vP, dist)), 1.0);
  #ifndef FAR
  #include <logdepthbuf_fragment>
  #endif
}
`;
