import { HEAD_F, HEAD_V, LIT, SHADOW_F } from './surfaceShaders';

/** Real places: the ground from maps and satellite pictures, and the buildings on it. Metres from the middle, x to the east and z to the south. */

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
${MAPS}
uniform float uWet;
varying vec3 vP;
varying vec3 vN;
varying float vHollow;
void main() {
  vec3 p = vP;
  aboveWater(p);
  float dist = length(p - uEye);
  vec3 col = plan(p.xz);
  // pictures from space are bright where the ground is pale; the light comes on top here
  col *= vec3(1.0, 0.95, 0.88) / (1.0 + 0.75 * max(0.0, dot(col, vec3(0.3, 0.59, 0.11)) - 0.36));
  float green = smoothstep(0.01, 0.09, col.g - max(col.r, col.b));
  float a = texture(uNoise, vec3(p.xz / 23.0, 0.3)).r, b = 0.5 * (texture(uNoise, vec3(p.xz / 2.3, 0.6)).r + texture(uNoise, vec3(mat2(0.8, 0.6, -0.6, 0.8) * p.xz / 3.9, 0.2)).r);
  float near = exp(-dist / 14.0), feet = exp(-dist / 7.0);
  float c0 = 0.5 * (texture(uNoise, vec3(mat2(0.6, 0.8, -0.8, 0.6) * p.xz / 0.47, 0.1)).r + texture(uNoise, vec3(mat2(0.96, 0.28, -0.28, 0.96) * p.xz / 0.83, 0.7)).r);
  col *= 1.0 + (a - 0.5) * 0.24 + (b - 0.5) * near * mix(0.22, 0.5, green) + (c0 - 0.5) * feet * mix(0.25, 0.6, green);
  vec3 n = normalize(vN);
  n = normalize(n + vec3(b - 0.5, 0.0, c0 - 0.5) * near * mix(0.03, 0.2, green));
  col *= 1.0 - 0.4 * uWet * (1.0 - green);
  float shade = sunlight(p + n * 0.05, dist);
  gOpen = clamp(1.0 - clamp(vHollow, -0.1, 0.4), 0.2, 1.1) * underShip(p);
  vec3 c = col * (light(n, shade) + headlights(p, n));
  // street lamps after dark
  float night = 1.0 - smoothstep(-0.12, 0.08, uSun.y);
  float paved = (1.0 - green) * (1.0 - smoothstep(1200.0, 2600.0, max(abs(p.x), abs(p.z))));
  c += col * vec3(1.0, 0.72, 0.4) * night * paved * 0.75 * (0.6 + 0.8 * a);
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
#ifdef FAR
uniform float logDepthBufFC;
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
  gl_Position = projectionMatrix * viewMatrix * vec4(bent(position), 1.0);
  #ifdef FAR
  gl_Position.z = (log2(max(1e-6, 1.0 + gl_Position.w)) * logDepthBufFC - 1.0) * gl_Position.w;
  #else
  #include <logdepthbuf_vertex>
  #endif
}
`;

/** Walls with windows, glass towers, stone, iron lattice and roofs. Windows are invented; outlines and heights are not. */
export const CITY_F = /* glsl */ `
${HEAD_F}
${SHADOW_F}
${LIT}
uniform float uWet;
varying vec3 vP;
varying vec3 vN;
varying vec2 vWall;
varying vec3 vPaint;
flat varying float vSeed;
flat varying float vKind;
float rnd(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + vSeed * 37.0) * 43758.5453); }
// 1 inside [a, b] of the unit cell, with edges as wide as a pixel
float bar(float x, float a, float b, float w) { return smoothstep(a - w, a + w, x) * (1.0 - smoothstep(b - w, b + w, x)); }
void main() {
  aboveWater(vP);
  float dist = length(vP - uEye);
  vec3 v = (uEye - vP) / dist;
  vec3 n = normalize(vN);
  float kind = mod(floor(vKind + 0.5), 8.0);
  bool roof = vKind > 7.5;
  float day = smoothstep(-0.12, 0.1, uSun.y);
  vec3 col = vPaint;
  float grime = texture(uNoise, vP / 19.0).r, fine = texture(uNoise, vP / 1.7).r;
  col *= 0.84 + 0.22 * grime + 0.2 * (fine - 0.5) * exp(-dist / 60.0);
  vec2 px = fwidth(vWall);
  float glass = 0.0, lamp = 0.0, dent = 0.0;
  vec3 warm = vec3(0.0);
  if (roof) {
    // roof edges and gravel; tiles where it slopes
    col *= 0.92 + 0.16 * texture(uNoise, vec3(vP.xz / 6.0, 0.4)).r;
  } else if (kind == 3.0) {
    // iron: uprights, cross bars and diagonals; far away it's a haze of them
    float w = 6.0;
    vec2 q = vWall / w, f = fract(q);
    float e = max(px.x, px.y) / w;
    float beam = max(max(bar(f.x, -0.1, 0.09, e), bar(f.x, 0.91, 1.1, e)), max(bar(f.y, -0.1, 0.07, e), bar(f.y, 0.93, 1.1, e)));
    beam = max(beam, max(bar(abs(f.x - f.y), -0.1, 0.09, e), bar(abs(f.x + f.y - 1.0), -0.1, 0.09, e)));
    float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    if (mix(beam, 0.62, smoothstep(0.1, 0.35, e)) < mix(0.5, grain, smoothstep(0.1, 0.35, e))) discard;
    if (!gl_FrontFacing) { n = -n; col *= 0.6; }
    lamp = 0.6 * (1.0 - day) * mix(1.0, 0.75, fine);
    warm = vec3(1.0, 0.68, 0.3);
  } else if (kind == 4.0) {
    // rows of arches
    vec2 cell = vec2(6.9, 11.8);
    vec2 q = vWall / cell, f = fract(q);
    float e = max(px.x / cell.x, px.y / cell.y);
    vec2 a = vec2((f.x - 0.5) * cell.x, f.y * cell.y);
    float in_ = 1.0 - smoothstep(-px.x, px.x, a.y < 6.2 ? abs(a.x) - 2.1 : length(vec2(a.x, a.y - 6.2)) - 2.1);
    in_ *= smoothstep(0.6, 0.7, a.y) * step(vWall.y, 36.0);
    in_ = mix(in_, 0.38, smoothstep(0.2, 0.5, e));
    col *= mix(1.0, 0.17, in_);
    col *= 1.0 - 0.25 * bar(f.y, 0.93, 1.1, e);
    lamp = in_ * 0.9 * (1.0 - day);
    warm = vec3(1.0, 0.62, 0.28);
  } else if (kind == 1.0) {
    vec2 q = vWall / vec2(1.6, 0.8);
    q.x += 0.5 * mod(floor(q.y), 2.0);
    vec2 f = fract(q);
    float e = max(px.x / 1.6, px.y / 0.8);
    col *= 1.0 - 0.16 * (1.0 - bar(f.x, 0.03, 0.97, e) * bar(f.y, 0.05, 0.95, e)) * (1.0 - smoothstep(0.15, 0.5, e));
    col *= 0.93 + 0.14 * rnd(floor(q)) * (1.0 - smoothstep(0.3, 0.9, e));
    lamp = 0.34 * (1.0 - day) * exp(-max(vWall.y, 0.0) / 40.0);
    warm = vec3(1.0, 0.74, 0.42);
  } else {
    bool tower = kind == 2.0;
    vec2 cell = tower ? vec2(1.6 + 1.4 * fract(vSeed * 7.0), 3.9) : vec2(2.5 + 1.3 * fract(vSeed * 5.0), 3.2);
    vec2 q = vWall / cell;
    vec2 id = floor(q), f = fract(q);
    vec2 e = px / cell;
    float blur = smoothstep(0.25, 0.7, max(e.x, e.y));
    float wide = tower ? 0.47 : 0.2 + 0.1 * fract(vSeed * 3.0);
    vec2 high = tower ? vec2(0.12, 0.97) : vec2(0.26, 0.8);
    float pane = bar(f.x, 0.5 - wide, 0.5 + wide, e.x) * bar(f.y, high.x, high.y, e.y);
    float share = 2.0 * wide * (high.y - high.x);
    // the street floor: shops and doors
    if (vWall.y < 4.2 && !tower) {
      float shop = step(0.45, fract(vSeed * 11.0));
      vec2 s = vec2(fract(vWall.x / 4.6), vWall.y);
      float w = px.x / 4.6;
      pane = mix(pane * step(1.0, id.y), bar(s.x, 0.08, 0.92, w) * bar(s.y, 0.5, 3.1, px.y), shop);
      share = mix(share, 0.6, shop);
    }
    pane = mix(pane, share, blur);
    if (vWall.y < 0.0) pane = 0.0;
    glass = pane;
    float edge = (bar(f.x, 0.5 - wide - 0.03, 0.5 + wide + 0.03, e.x) * bar(f.y, high.x - 0.03, high.y + 0.02, e.y) - pane) * (1.0 - blur);
    col *= 1.0 - 0.25 * max(edge, 0.0);
    // floors show as lines
    col *= 1.0 - 0.12 * bar(f.y, -0.1, 0.05, e.y) * (1.0 - blur);
    float lit = step(1.0 - (tower ? 0.42 : 0.3), rnd(id));
    lamp = pane * mix(lit * (0.5 + 0.7 * rnd(id + 7.0)), 0.24, blur) * (1.0 - smoothstep(-0.1, 0.03, uSun.y));
    warm = mix(vec3(1.0, 0.7, 0.36), vec3(0.85, 0.9, 1.0), step(0.75, rnd(id + 3.0)) * (tower ? 1.0 : 0.3));
  }
  col *= 1.0 - 0.25 * uWet;
  float shade = sunlight(vP + n * 0.15, dist);
  // little sky reaches the foot of a wall
  gOpen = roof ? 1.0 : mix(0.55, 1.0, smoothstep(0.0, 22.0, vWall.y));
  vec3 c = col * (light(n, shade) + headlights(vP, n));
  if (glass > 0.0) {
    float fres = 0.05 + 0.95 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
    vec3 r = reflect(-v, n);
    r = normalize(r + (vec3(rnd(floor(vWall / 3.0)), rnd(floor(vWall / 3.0) + 9.0), 0.5) - 0.5) * 0.035);
    // below the horizon it mirrors streets and other buildings
    vec3 sky = skyMirror(vec3(r.x, max(r.y, 0.02), r.z)) * mix(0.42, 1.0, smoothstep(-0.12, 0.1, r.y));
    sky = mix(sky, vec3(dot(sky, vec3(0.3, 0.59, 0.11))), 0.42);
    bool tower = kind == 2.0;
    vec3 deep = (tower ? vPaint * 0.32 : mix(vec3(0.09, 0.1, 0.11), vPaint * 0.4, 0.45)) * (0.25 + 0.75 * day);
    vec3 g = deep * light(n, shade) + sky * (tower ? mix(0.42, 1.0, fres) : mix(0.2, 1.0, fres)) * mix(0.6, 1.0, gOpen);
    g += uSunColor * min(glint(n, v, 0.07), 14.0) * 0.12 * shade * day;
    c = mix(c, g, glass);
  }
  c += warm * lamp * 0.95;
  // the glow of the streets on the lower floors
  c += col * vec3(1.0, 0.72, 0.42) * (1.0 - day) * 0.3 * exp(-max(vWall.y, 0.0) / 16.0) * (roof ? 0.0 : 1.0);
  gl_FragColor = vec4(shoulder(haze(c, vP, dist)), 1.0);
  #ifndef FAR
  #include <logdepthbuf_fragment>
  #endif
}
`;
