/** Colours of the real Earth, for ground that is drawn with EARTH defined. The picture from space has a point every 10 km; fields, woods and the
 *  streets of towns are drawn in between. */
export const EARTH_GLSL = /* glsl */ `
#ifdef WORLD
// the real Moon and Mars: colours from the map of the whole world, light and dark from photos that load while you fly
uniform sampler2D uEarth;
uniform vec4 uGeo; // as for the Earth, below
uniform highp sampler2DArray uLive; // 0.5: as bright as the land round it
uniform vec4 uLiveAt[4];
vec3 worldPicture(vec2 p) {
  p += (vec2(texture(uNoise, vec3(p / 9000.0, 0.21)).r, texture(uNoise, vec3(p / 9000.0, 0.77)).r) - 0.5) * 5000.0;
  vec2 size = vec2(textureSize(uEarth, 0)), at = vec2(uGeo.x + p.x * uGeo.z, 0.5 + atan(sinh(uGeo.y - p.y * uGeo.w)) / 3.14159265) * size - 0.5, f = fract(at);
  f = f * f * (3.0 - 2.0 * f);
  vec3 c = textureLod(uEarth, (floor(at) + 0.5 + f) / size, 0.0).rgb;
  #ifndef AIRLESS
  c *= mix(vec3(1.0), vec3(0.92, 1.22, 1.2), smoothstep(0.08, 0.3, c.r - c.b)); // the map is redder than the ground looks to rovers; ice is white
  #endif
  float l = dot(c, vec3(0.3, 0.59, 0.11));
  #ifdef AIRLESS
  return mix(vec3(l), c, 0.3) * (0.15 + 0.36 * smoothstep(0.05, 0.75, l)) / max(l, 0.04);
  #else
  return c * (0.24 + 0.34 * smoothstep(0.1, 0.65, l)) / max(l, 0.04);
  #endif
}
// how bright the ground is in the photos, 1: like the land round it
float livePhoto(vec2 p) {
  vec2 dx = dFdx(p), dy = dFdy(p);
  float left = 1.0, v = 0.0;
  for (int i = 0; i < 4 && left > 0.004; i++) {
    vec4 at = uLiveAt[i];
    if (at.z <= 0.0) continue;
    vec2 q = (p - at.xy) / at.z, e = min(q, 1.0 - q);
    float in_ = smoothstep(0.0, 0.08, min(e.x, e.y));
    if (in_ <= 0.0) continue;
    float one = textureGrad(uLive, vec3(q, at.w), dx / at.z, dy / at.z).r;
    v += left * in_ * one * 2.0;
    left *= 1.0 - in_;
  }
  #ifdef AIRLESS
  return pow(v + left, 0.55);
  #else
  return v + left;
  #endif
}
#endif
#ifdef EARTH
uniform sampler2D uEarth;
uniform vec4 uGeo;       // the middle: turns round the Earth from 180° west, and height on a Mercator map; then what a metre adds to each
uniform vec4 uTowns[16]; // x, z, radius, a number of its own; radius 0: none
vec2 earthUv(vec2 p) { return vec2(uGeo.x + p.x * uGeo.z, 0.5 - atan(sinh(uGeo.y - p.y * uGeo.w)) / 3.14159265); }
vec3 earthPicture(vec2 p) {
  // edges between the points of the picture wander, so that its grid doesn't show
  p += (vec2(texture(uNoise, vec3(p / 21000.0, 0.21)).r, texture(uNoise, vec3(p / 21000.0, 0.77)).r) - 0.5) * 11000.0;
  vec2 size = vec2(4096.0, 2048.0), at = earthUv(p) * size - 0.5, f = fract(at);
  f = f * f * (3.0 - 2.0 * f);
  vec3 c = texture2D(uEarth, (floor(at) + 0.5 + f) / size, -0.5).rgb;
  // the picture is darker than the land looks by day from the air
  float l = dot(c, vec3(0.3, 0.59, 0.11));
  c = mix(c, vec3(l) * vec3(0.98, 1.05, 0.72), 0.35 * (1.0 - smoothstep(0.1, 0.3, l)) * step(c.r, c.g)); // dark woods and wet fields are not blue
  c = mix(vec3(l), c, 0.86); // and less colourful, through all that air
  return c * (1.45 - 0.55 * smoothstep(0.15, 0.6, l)) + vec3(0.05, 0.062, 0.03) * (1.0 - smoothstep(0.1, 0.35, l));
}
// the real map, as src/live/paint.ts draws it: four pictures round you, the finest first. Colours times how much of the land they cover
uniform highp sampler2DArray uLive;
uniform vec4 uLiveAt[4]; // west, north, side (m), which picture; side 0: none
// a: how much; known: 1 where the map was asked; lamp: how light it is there at night
vec4 liveGround(vec2 p, out float known, out float lamp) {
  lamp = 0.0;
  vec4 c = vec4(0.0);
  vec2 dx = dFdx(p), dy = dFdy(p);
  known = 0.0;
  float left = 1.0; // the finest picture first; what it covers wholly needs no other
  for (int i = 0; i < 4 && left > 0.004; i++) {
    vec4 at = uLiveAt[i];
    if (at.z <= 0.0) continue;
    vec2 q = (p - at.xy) / at.z, e = min(q, 1.0 - q);
    float in_ = smoothstep(0.0, 0.06, min(e.x, e.y));
    if (in_ <= 0.0) continue;
    vec4 one = textureGrad(uLive, vec3(q, at.w), dx / at.z, dy / at.z);
    lamp += left * in_ * max(one.a - 0.875, 0.0) * 8.0;
    c += left * in_ * vec4(one.rgb, min(one.a / 0.875, 1.0));
    left *= 1.0 - in_;
  }
  known = 1.0 - left;
  return c;
}
// light and cover share one number, and between two points of the picture that gives a thin crooked line: close by each point is read by itself
float lampAt(vec2 p, float size) {
  float sum = 0.0, left = 1.0;
  for (int i = 0; i < 4 && left > 0.004; i++) {
    vec4 at = uLiveAt[i];
    if (at.z <= 0.0) continue;
    vec2 q = (p - at.xy) / at.z, e = min(q, 1.0 - q);
    float in_ = smoothstep(0.0, 0.06, min(e.x, e.y));
    if (in_ <= 0.0) continue;
    ivec2 full = textureSize(uLive, 0).xy;
    int lod = int(clamp(floor(log2(max(size * float(full.x) / at.z, 1.0))), 0.0, 2.0));
    ivec2 most = textureSize(uLive, lod).xy;
    vec2 t = q * vec2(most) - 0.5, f = fract(t);
    ivec2 a = ivec2(floor(t));
    vec4 v;
    for (int k = 0; k < 4; k++) v[k] = max(texelFetch(uLive, ivec3(clamp(a + ivec2(k & 1, k >> 1), ivec2(0), most - 1), int(at.w)), lod).a - 0.875, 0.0) * 8.0;
    sum += left * in_ * mix(mix(v.x, v.y, f.x), mix(v.z, v.w, f.x), f.y);
    left *= 1.0 - in_;
  }
  return sum;
}
float leafy(vec3 c) { float l = dot(c, vec3(0.333)); return (1.0 - smoothstep(0.5, 0.62, l)) * smoothstep(0.0, 0.22, (c.g - max(c.r * 0.86, c.b)) / max(l, 0.05)); }
float own2(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
// a pool of light under every street lamp; farther off they run together, and from high up single ones glitter
vec3 lampLight(vec2 p, vec3 col, float size) {
  vec2 g = p / 27.0, id = floor(g);
  vec2 at = fract(g) - 0.5 - 0.3 * (vec2(own2(id), own2(id + 7.3)) - 0.5);
  float pools = mix(0.5 + 1.25 * exp(-dot(at, at) * 8.0), 1.0, smoothstep(5.0, 16.0, size));
  float glitter = mix(1.0, 0.45 + 2.6 * pow(own2(floor(p / max(30.0, exp2(ceil(log2(size * 2.0)))))), 5.0), smoothstep(8.0, 30.0, size));
  vec3 kind = mix(vec3(1.0, 0.66, 0.32), vec3(1.0, 0.86, 0.66), step(0.62, own2(floor(p / 700.0))));
  return kind * (min(col, vec3(0.5)) * 1.1 + 0.05) * pools * glitter * mix(2.3, 5.2, smoothstep(6.0, 40.0, size));
}
uniform sampler2D uLights; // blue: how light it is there at night, as satellites saw it
// the same lights of towns that you see from space: thousands of single ones, close together where it is bright
vec3 cityLights(vec2 p, float size) {
  vec2 w = p + (vec2(texture(uNoise, vec3(p / 17000.0, 0.31)).r, texture(uNoise, vec3(p / 17000.0, 0.83)).r) - 0.5) * 9000.0;
  vec2 full = vec2(textureSize(uLights, 0)), at = vec2(earthUv(w).x, 1.0 - earthUv(w).y) * full - 0.5, f = fract(at);
  f = f * f * (3.0 - 2.0 * f);
  float town = textureLod(uLights, (floor(at) + 0.5 + f) / full, 0.0).b;
  town = max(town - 0.012, 0.0);
  if (town <= 0.0) return vec3(0.0);
  // districts and villages, with dark land between them
  float patch_ = smoothstep(0.62 - 0.5 * sqrt(town), 0.86 - 0.3 * sqrt(town), 0.6 * texture(uNoise, vec3(p / 5200.0, 0.47)).r + 0.4 * texture(uNoise, vec3(p / 1500.0, 0.12)).r + 0.12);
  float octave = log2(max(size * 2.6, 45.0)), lod = floor(octave), k = octave - lod;
  float points = 0.0;
  for (int i = 0; i < 2; i++) {
    float cell = exp2(lod + float(i));
    vec2 g = p / cell, id = floor(g);
    vec2 off = fract(g) - 0.5 - 0.5 * (vec2(own2(mod(id, 977.0)), own2(mod(id, 977.0) + 7.3)) - 0.5);
    float here = own2(mod(id, 991.0) + 3.7);
    points += (i == 0 ? 1.0 - k : k) * step(1.0 - 0.75 * sqrt(town), here) * exp(-dot(off, off) * 26.0) * (0.25 + 2.8 * pow(own2(mod(id, 983.0) + 1.9), 4.0));
  }
  vec3 kind = mix(vec3(1.0, 0.64, 0.3), vec3(1.0, 0.84, 0.6), own2(floor(p / 900.0)));
  return kind * (0.25 + town) * patch_ * (town * 0.3 + points * 3.6);
}
// fields: a patchwork that lies another way in every district. rgb: what to multiply with, a: how much of an edge
vec4 fields(vec2 p, float size) {
  vec2 w = p + (vec2(texture(uNoise, vec3(p / 4300.0, 0.4)).r, texture(uNoise, vec3(p / 4300.0, 0.9)).r) - 0.5) * 900.0;
  vec2 d = floor(w / 2300.0);
  float a = own2(d) * 3.14;
  vec2 q = mat2(cos(a), sin(a), -sin(a), cos(a)) * w / mix(vec2(330.0, 190.0), vec2(620.0, 340.0), own2(d + 3.1));
  q.x += own2(vec2(floor(q.y), d.x)) * 0.8;
  float id = own2(floor(q) + d * 7.0);
  vec3 tint = id < 0.28 ? vec3(1.3, 1.16, 0.8) : id < 0.5 ? vec3(0.78, 0.93, 0.7) : id < 0.68 ? vec3(1.32, 1.08, 0.86) : id < 0.86 ? vec3(0.95, 1.12, 0.78) : vec3(1.12, 0.92, 0.8);
  vec2 e = min(fract(q), 1.0 - fract(q)) * vec2(330.0, 190.0);
  float edge = 1.0 - smoothstep(3.0, 5.0 + size, min(e.x, e.y));
  // lines of the plough
  float rows = sin((mod(id * 7.0, 2.0) < 1.0 ? q.x * 330.0 : q.y * 190.0) * 1.9) * (1.0 - smoothstep(0.4, 1.3, size));
  return vec4(tint * (1.0 + 0.05 * rows), edge * (1.0 - smoothstep(7.0, 32.0, size)));
}
// how built up it is, and which town this is
vec2 townAt(vec2 p) {
  vec2 best = vec2(0.0);
  for (int i = 0; i < 16; i++) {
    vec4 t = uTowns[i];
    if (t.z <= 0.0) break;
    float r = length(p - t.xy) / t.z;
    if (r > 1.35) continue;
    float d = 1.0 - smoothstep(0.62, 1.0, r + 0.75 * (texture(uNoise, vec3(p / (t.z * 1.1), t.w)).r - 0.5));
    if (d > best.x) best = vec2(d, t.w);
  }
  return best;
}
// a number for a plot, 0..1; townHouses.ts works out the same one and puts a house there
float plot(ivec2 p, int s) {
  uint h = uint(p.x) * 0x27d4eb2du ^ uint(p.y) * 0x165667b1u ^ uint(s) * 0x9e3779b1u;
  h ^= h >> 15; h *= 0x85ebca6bu; h ^= h >> 13;
  return float(h & 0xffffu) / 65536.0;
}
// 1 on a roof. f: m in the block
float roofAt(vec2 f, ivec2 id) {
  vec2 q = (f - 6.0) / vec2(15.3333, 14.0), g = fract(q);
  if (q.x < 0.0 || q.y < 0.0 || q.x >= 6.0 || q.y >= 4.0) return 0.0;
  ivec2 lot = id * 8 + ivec2(floor(q));
  return step(0.12, g.x) * step(g.x, 0.9 - 0.2 * plot(lot, 6)) * step(0.1, g.y) * step(g.y, 0.88) * step(plot(lot, 1), 0.86);
}
// streets and roofs. a: light of lamps and windows after dark
vec4 streets(vec2 p, vec2 town, float size) {
  float a = town.y * 6.283;
  vec2 q = mat2(cos(a), sin(a), -sin(a), cos(a)) * p, block = vec2(104.0, 68.0);
  vec2 id = floor(q / block), f = fract(q / block) * block;
  vec2 in_ = min(f, block - f);
  float road = 1.0 - smoothstep(5.0, 6.0 + 0.7 * size, min(in_.x, in_.y));
  ivec2 at = ivec2(id);
  vec2 lots = clamp((f - 6.0) / vec2(15.3333, 14.0), vec2(0.0), vec2(5.999, 3.999)), g = fract(lots);
  ivec2 lot = at * 8 + ivec2(floor(lots));
  float n = plot(lot, 0), n2 = plot(lot, 1);
  float park = step(0.93, plot(at, 2));
  float roof = roofAt(f, at) * (1.0 - park);
  vec3 cover = n < 0.34 ? vec3(0.52, 0.33, 0.25) : n < 0.62 ? vec3(0.44, 0.42, 0.4) : n < 0.85 ? vec3(0.6, 0.57, 0.52) : vec3(0.32, 0.33, 0.36);
  cover *= g.y < 0.5 ? 1.08 : 0.86;
  vec3 yard = mix(vec3(0.36, 0.4, 0.24), vec3(0.5, 0.48, 0.44), step(0.5, n2));
  yard = mix(yard, vec3(0.26, 0.36, 0.16), park);
  vec3 c = mix(yard, cover, roof);
  c = mix(c, vec3(0.31, 0.3, 0.3), road);
  // the shade of the houses next to it
  vec2 to = mat2(cos(a), sin(a), -sin(a), cos(a)) * uSun.xz;
  to *= min(9.0, 5.0 / max(uSun.y, 0.05) * length(to)) / max(length(to), 1e-3);
  float shade = max(roofAt(f + to, at), roofAt(f + 0.5 * to, at)) * (1.0 - park) * (1.0 - roof) * step(0.0, uSun.y);
  c *= 1.0 - 0.42 * shade * (1.0 - smoothstep(2.0, 9.0, size)) * smoothstep(66.0 * uSpan, 84.0 * uSpan, length(p - uEye.xz)); // near you they throw real shadows
  float far = smoothstep(6.0, 26.0, size);
  float grain_ = mix(texture(uNoise, vec3(p / 1900.0, 0.3)).r, texture(uNoise, vec3(p.yx / 23000.0, 0.7)).r, smoothstep(20.0, 75.0, size)), fine = mix(texture(uNoise, vec3(p / 310.0, 0.6 + 4.0 * grain_)).r, 0.5, smoothstep(9.0, 40.0, size));
  // from far off: roofs and streets run together, with trees between them; block by block, then district by district
  float some = mix(plot(at, 11), 0.5, smoothstep(26.0, 60.0, size)), leaves = smoothstep(0.42, 0.62, 0.7 * fine + 0.3 * some + 0.25 * (grain_ - 0.5));
  vec3 whole = mix(vec3(0.6, 0.54, 0.48), vec3(0.3, 0.33, 0.21), 0.38 * leaves) * (0.78 + 0.34 * some);
  c = mix(c, mix(whole, vec3(0.26, 0.34, 0.16), park * 0.8 * (1.0 - smoothstep(30.0, 60.0, size))), far);
  float lamp = road * 0.55 * (0.5 + 0.5 * smoothstep(0.6, 1.0, sin((in_.x < in_.y ? f.y : f.x) * 0.24)));
  // from far off: single lights, with a glow between them that is stronger in the middle of districts
  float spark = mix(pow(plot(at, 12), 7.0) * 1.5, 0.19, smoothstep(30.0, 75.0, size));
  lamp = mix(lamp, (0.07 + spark + 0.3 * pow(fine, 3.0)) * (0.38 + 0.6 * grain_), far);
  return vec4(c, lamp);
}
#endif
`;
