import { NOISE_GLSL } from './planetMaterial';
import { SHEET_GLSL, STRIPS } from './trimSheet';

/** What a space battle is drawn with. Everything comes in crowds, so each of these draws all of its kind in one go. */

const n = (v: number): string => v.toFixed(3);
const LOG_V = '#include <common>\n#include <logdepthbuf_pars_vertex>\n';
const LOG_F = '#include <common>\n#include <logdepthbuf_pars_fragment>\n';
/** sunlight, and what comes back from the planet beside you */
const LIGHT = /* glsl */ `
uniform vec3 uSun, uSunColor, uGlobe, uGlobeColor;
uniform float uGlobeCos;
vec3 lightOn(vec3 n_, float open_) {
  float day = max(dot(n_, uSun), 0.0);
  float globe = sq(0.5 + 0.5 * dot(n_, uGlobe));
  return uSunColor * day * mix(0.55, 1.0, open_) + uGlobeColor * globe * 1.7 * open_ + vec3(0.085, 0.098, 0.13) * (0.6 + 0.4 * n_.y) * open_;
}
// black sky, the planet and the sun, as a polished surface sees them
vec3 mirrored(vec3 r, float rough) {
  float soft = 0.03 + 0.7 * rough;
  vec3 c = uGlobeColor * smoothstep(uGlobeCos - soft, uGlobeCos + soft, dot(r, uGlobe)) * (0.25 + 0.75 * smoothstep(-0.3, 0.8, dot(-uGlobe, uSun) + dot(r, uSun)));
  return c + vec3(0.03, 0.036, 0.052) * (1.0 + 2.0 * exp(-sq(r.y * 2.5)));
}
`;
const SQ = 'float sq(float x) { return x * x; }\n';

export const CRAFT_V = /* glsl */ `
${LOG_V}
attribute vec4 aColor;
attribute float aOpen;
attribute vec4 aState; // engine 0..1, flash of a hit, red paint 0..1, a number of its own
varying vec3 vO, vNo, vN, vP;
varying vec4 vColor;
varying float vOpen;
flat varying vec4 vState;
void main() {
  mat4 m = modelMatrix * instanceMatrix;
  vec4 w = m * vec4(position, 1.0);
  vP = w.xyz;
  vO = position;
  vNo = normal;
  vN = normalize(mat3(m) * normal);
  vColor = aColor;
  vOpen = aOpen;
  vState = aState;
  gl_Position = projectionMatrix * viewMatrix * w;
  #include <logdepthbuf_vertex>
}
`;
export const CRAFT_F = /* glsl */ `
${LOG_F}${SQ}${LIGHT}${SHEET_GLSL}
uniform float uNow, uBig;
uniform vec4 uEngines[4];
uniform vec3 uFire;
varying vec3 vO, vNo, vN, vP;
varying vec4 vColor;
varying float vOpen;
flat varying vec4 vState;
float h3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
void main() {
  vec3 v = normalize(cameraPosition - vP), n_ = normalize(vN), col = vColor.rgb;
  float kind = floor(vColor.a + 0.5);
  vec3 a = abs(vNo);
  vec2 flat_ = a.y > max(a.x, a.z) ? vO.zx : a.x > a.z ? vec2(vO.z, vO.y + 0.31) : vO.xy;
  float px = max(length(fwidth(vO)), 1e-4), near = 1.0 - smoothstep(0.01, 0.09, px / uBig);
  vec4 eng = uEngines[0];
  for (int i = 1; i < 4; i++) if (distance(vO.xy, uEngines[i].xy) < distance(vO.xy, eng.xy)) eng = uEngines[i];
  float rough = 0.55, metal = 0.0, lacquer = 0.0;
  vec4 big = sheetAt(flat_ * vec2(0.115, 0.275) / uBig, ${n(STRIPS.plates[0])}, ${n(STRIPS.plates[1] - STRIPS.plates[0])});
  vec4 fine = sheetAt(flat_ * vec2(0.3, 0.775) / uBig + 0.3, ${n(STRIPS.small[0])}, ${n(STRIPS.small[1] - STRIPS.small[0])});
  vec3 lamp = vec3(0.0);
  if (kind < 0.5) {
    col = mix(col, vec3(0.62, 0.05, 0.03), vState.z * step(0.18, col.r) * 0.85);
    float some = step(0.86, big.a), seam = max(1.0 - smoothstep(0.14, 0.34, big.a), (1.0 - smoothstep(0.14, 0.34, fine.a)) * 0.4 * some);
    col *= (0.85 + 0.25 * max(big.a, 0.6)) * (1.0 - 0.55 * seam * mix(0.2, 1.0, near));
    vec2 lean = (mix(big.xy, fine.xy, 0.4 * some) * 2.0 - 1.0) * near;
    vec3 tilt = a.y > max(a.x, a.z) ? vec3(lean.y, 0.0, lean.x) : a.x > a.z ? vec3(0.0, lean.y, lean.x) : vec3(lean, 0.0);
    vec3 dx = dFdx(vP), dy = dFdy(vP), ox = dFdx(vO), oy = dFdy(vO);
    // the lean is in the ship's own directions; the change of place on screen carries it over
    n_ = normalize(n_ + 0.5 * (dx * dot(ox, tilt) / max(dot(ox, ox), 1e-9) + dy * dot(oy, tilt) / max(dot(oy, oy), 1e-9)) * length(ox) / max(length(dx), 1e-9));
    // soot that runs back
    float soot = h3(floor(vec3(flat_.y * 3.0 / uBig, vState.w * 9.0, 1.0)));
    col *= 0.86 + 0.14 * soot;
    lacquer = step(0.3, col.r) * (1.0 - seam);
    if (uBig > 2.0) {
      // rows of lit windows in the sides
      vec2 q = flat_ / vec2(1.5, 2.1), f = fract(q), w_ = fwidth(q);
      float keep = 1.0 - smoothstep(0.35, 1.1, max(w_.x, w_.y));
      float one = step(0.5, h3(vec3(floor(q), 3.0))) * step(0.66, h3(vec3(floor(q / vec2(13.0, 1.0)), 5.0))) * step(0.5, h3(vec3(floor(q.y / 4.0), 2.0, 9.0)));
      float pane = smoothstep(0.2, 0.3, f.x) * (1.0 - smoothstep(0.7, 0.8, f.x)) * smoothstep(0.36, 0.44, f.y) * (1.0 - smoothstep(0.58, 0.66, f.y));
      lamp = vec3(1.0, 0.82, 0.55) * one * mix(0.1, pane, keep) * step(a.z, 0.8) * (1.0 - step(0.75, a.y)) * 1.5 * mix(1.0, 0.45, max(dot(normalize(vN), uSun), 0.0));
    }
  } else if (kind > 2.5 && kind < 3.5) {
    metal = 1.0;
    rough = 0.3;
    col = min(col * 1.7, 1.0);
  } else if (kind > 1.5 && kind < 2.5) {
    col = vec3(0.01);
    rough = 0.04;
    lacquer = 1.0;
  }
  float nv = max(dot(n_, v), 1e-3), fr = pow(1.0 - nv, 5.0);
  vec3 r = reflect(-v, n_), h = normalize(uSun + v);
  float a2 = sq(rough * rough), nh = max(dot(n_, h), 0.0), nl = max(dot(n_, uSun), 0.0);
  float spot = a2 / (3.1416 * sq(nh * nh * (a2 - 1.0) + 1.0)) * nl;
  vec3 f0 = mix(vec3(0.04), col, metal), f = f0 + (max(vec3(1.0 - rough), f0) - f0) * fr;
  vec3 c = col * (1.0 - metal) * lightOn(n_, vOpen) + f * (mirrored(r, rough) * vOpen + uSunColor * min(spot, 5.0));
  // a little light of its own along the edges, or it would be lost before the black
  c += (col * 0.05 + vec3(0.1, 0.12, 0.155) * pow(1.0 - nv, 2.5)) * vOpen;
  c += lacquer * (0.04 + 0.5 * fr) * (mirrored(r, 0.1) + uSunColor * smoothstep(0.985, 0.999, dot(r, uSun)) * 4.0);
  // engine light on what is near it
  vec3 to = (vO - vec3(eng.xy, eng.z + 0.6 * eng.w)) / max(eng.w / 0.37, 0.5);
  c += (col + 0.05) * uFire * vState.x * 0.8 / (0.35 + 3.0 * dot(to, to));
  if (kind > 6.5) c = vColor.rgb * 1.5;
  else if (kind > 3.5 && kind < 4.5) {
    float out_ = length(vO.xy - eng.xy) / eng.w, deep = 1.0 - smoothstep(eng.z - 0.85, eng.z, vO.z);
    float heart = deep * exp(-out_ * out_ * 2.0);
    c = vec3(0.03) + (uFire * (1.5 * heart + 0.4 * deep) + mix(uFire, vec3(1.0), 0.7) * 1.8 * sq(heart)) * (0.3 + 0.7 * vState.x);
  } else if (kind > 0.5 && kind < 1.5) c = vColor.rgb * (vO.z > 0.0 ? 0.4 + 1.5 * smoothstep(0.8, 0.95, sin(uNow * 3.4 + vState.w * 6.0)) : 1.3);
  c += lamp;
  c += vec3(1.0, 0.85, 0.65) * vState.y * (0.25 + 0.8 * fr);
  gl_FragColor = vec4(1.0 - exp(-1.25 * c), 1.0);
  #include <logdepthbuf_fragment>
}
`;

/** Bolts, engine flames, rocket light and specks of dust: glowing threads from a to b. */
export const THREAD_V = /* glsl */ `
${LOG_V}
attribute vec3 aFrom, aTo;
attribute vec4 aTint;
attribute vec2 aShape; // half as wide, m; how much thinner at the far end, 0..1
uniform float uPx; // how wide a pixel is at 1 m
varying vec2 vAt;
varying float vLong, vTaper;
flat varying vec4 vTint;
void main() {
  vec3 a = (viewMatrix * vec4(aFrom, 1.0)).xyz, b = (viewMatrix * vec4(aTo, 1.0)).xyz;
  // nothing behind the eye
  if (a.z > -0.3 && b.z < -0.3) a = mix(a, b, (a.z + 0.3) / (a.z - b.z));
  if (b.z > -0.3 && a.z < -0.3) b = mix(b, a, (b.z + 0.3) / (b.z - a.z));
  float far = -mix(a.z, b.z, position.y), wide = max(aShape.x, uPx * far * 0.8);
  vec2 sa = a.xy / max(-a.z, 0.3), sb = b.xy / max(-b.z, 0.3), d = sb - sa;
  float l = length(d);
  d = l > 1e-6 ? d / l : vec2(0.0, 1.0);
  vec3 p = mix(a, b, position.y);
  p.xy += (vec2(-d.y, d.x) * position.x + d * (position.y * 2.0 - 1.0)) * wide;
  vLong = l * far / wide;
  vAt = vec2(position.x, mix(-1.0, vLong + 1.0, position.y));
  vTaper = aShape.y;
  // thinner than a pixel is fainter instead
  vTint = vec4(aTint.rgb, aTint.a * min(1.0, aShape.x / wide + 0.12));
  gl_Position = a.z > -0.3 && b.z > -0.3 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * vec4(p, 1.0);
  #include <logdepthbuf_vertex>
}
`;
export const THREAD_F = /* glsl */ `
${LOG_F}
varying vec2 vAt;
varying float vLong, vTaper;
flat varying vec4 vTint;
void main() {
  float t = clamp(vAt.y / max(vLong, 0.01), 0.0, 1.0);
  float r = length(vec2(vAt.x / (1.0 - vTaper * t * 0.85), max(max(-vAt.y, vAt.y - vLong), 0.0)));
  float core = 1.0 - smoothstep(0.16, 0.42, r), skin = exp(-4.5 * r * r) * (1.0 - smoothstep(0.75, 1.0, r));
  float fade = mix(1.0, sqrt(1.0 - t) * (1.0 - t), step(0.01, vTaper));
  gl_FragColor = vec4((vTint.rgb * skin * 1.1 + mix(vTint.rgb, vec3(1.0), 0.75) * core) * vTint.a * fade, 1.0);
  #include <logdepthbuf_fragment>
}
`;

/** Fireballs, rings of light and the shimmer of a shield that is hit. */
export const BURST_V = /* glsl */ `
${LOG_V}
attribute vec4 aPlace; // where, and half its size
attribute vec4 aBurst; // age 0..1, kind, a number of its own, strength
varying vec2 vAt;
flat varying vec4 vBurst;
void main() {
  vBurst = aBurst;
  vAt = position.xy;
  vec4 v = viewMatrix * vec4(aPlace.xyz, 1.0);
  float c = cos(aBurst.z * 6.28), s = sin(aBurst.z * 6.28);
  vec2 q = position.xy;
  if (aBurst.y > 0.5 && aBurst.y < 1.5) q.y *= 0.25 + 0.6 * fract(aBurst.z * 7.0);
  // one that you fly through thins out, so that you still see where you go
  if (aBurst.y < 1.5) vBurst.w *= smoothstep(0.3, 1.5, length(v.xyz) / aPlace.w) * 0.9 + 0.1;
  v.xy += mat2(c, s, -s, c) * q * aPlace.w;
  v.z += min(aPlace.w * 0.3, -v.z * 0.5);
  gl_Position = aBurst.w <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * v;
  #include <logdepthbuf_vertex>
}
`;
export const BURST_F = /* glsl */ `
${LOG_F}${NOISE_GLSL}
varying vec2 vAt;
flat varying vec4 vBurst;
void main() {
  float r = length(vAt), t = vBurst.x, c = 0.0, cover = 0.0;
  vec3 col = vec3(0.0);
  if (r > 1.0) discard;
  if (vBurst.y < 0.5) {
    // fire that rolls outward, cools and turns to smoke
    float grow = 1.0 - exp(-4.0 * t), e = r / (0.25 + 0.6 * grow);
    vec3 p = vec3(vAt * 2.1 / (0.35 + grow), vBurst.z * 40.0 + t * 1.6);
    float q = fbm(p + 0.5 * snoise(p * 0.7), 4);
    float body = 1.0 - smoothstep(0.35, 1.0, e + 0.55 * q);
    float heat = body * exp(-3.0 * t) * (1.25 + 0.9 * q);
    col = mix(vec3(0.9, 0.12, 0.01), vec3(1.0, 0.62, 0.18), clamp(heat * 1.1, 0.0, 1.0)) * heat * 1.7 + vec3(1.0, 0.85, 0.6) * sq(max(heat - 0.5, 0.0)) * 2.2;
    col += vec3(1.0, 0.75, 0.45) * exp(-r * r * 14.0) * exp(-16.0 * t) * 3.5;
    cover = body * smoothstep(0.02, 0.25, t) * (1.0 - smoothstep(0.35, 1.0, t)) * 0.6;
    col += vec3(0.05, 0.045, 0.045) * cover;
  } else if (vBurst.y < 1.5) {
    float at = 1.0 - exp(-3.2 * t), w = 0.03 + 0.05 * at;
    col = vec3(1.0, 0.72, 0.45) * (exp(-sq((r - at * 0.92) / w)) + 0.25 * smoothstep(at - 0.5, at, r) * step(r, at)) * sq(1.0 - t) * 1.1;
  } else {
    // a shield: brightest at its rim, rippling out from the middle
    float rim = pow(r, 5.0) * (1.0 - smoothstep(0.93, 1.0, r));
    float cells = 0.6 + 0.4 * snoise(vec3(vAt * 6.0, vBurst.z * 30.0));
    col = vec3(0.35, 0.75, 1.0) * (rim + 0.22 * r * exp(-sq((r - t * 1.3) / 0.12))) * cells * sq(1.0 - t);
  }
  gl_FragColor = vec4(col * vBurst.w, cover * min(vBurst.w, 1.0));
  #include <logdepthbuf_fragment>
}
`;

export const ROCK_V = /* glsl */ `
${LOG_V}
attribute float aSeed;
varying vec3 vO, vN, vP;
flat varying float vSeed;
flat varying mat3 vTurn;
void main() {
  mat4 m = modelMatrix * instanceMatrix;
  vec4 w = m * vec4(position, 1.0);
  vO = position + aSeed * 17.0;
  vSeed = aSeed;
  vTurn = mat3(normalize(m[0].xyz), normalize(m[1].xyz), normalize(m[2].xyz));
  vN = normalize(vTurn * normal);
  vP = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
  #include <logdepthbuf_vertex>
}
`;
export const ROCK_F = /* glsl */ `
${LOG_F}${NOISE_GLSL}${LIGHT}
varying vec3 vO, vN, vP;
flat varying float vSeed;
flat varying mat3 vTurn;
float rough_(vec3 p) { return fbm(p * 2.2, 3) * 0.8 + 0.1 * snoise(p * 8.0); }
void main() {
  float px = length(fwidth(vO)), e = max(0.02, px * 1.5), h = rough_(vO);
  vec3 g = vec3(rough_(vO + vec3(e, 0.0, 0.0)), rough_(vO + vec3(0.0, e, 0.0)), rough_(vO + vec3(0.0, 0.0, e))) - h;
  vec3 n_ = normalize(vN - vTurn * g * min(1.0 / e, 9.0) * 0.16);
  vec3 col = mix(vec3(0.17, 0.15, 0.135), vec3(0.36, 0.32, 0.28), smoothstep(-0.6, 0.7, h)) * (0.8 + 0.4 * fract(vSeed * 7.3));
  col = mix(col, vec3(0.3, 0.19, 0.12), 0.5 * smoothstep(0.1, 0.6, snoise(vO * 1.3 + 4.0)));
  vec3 c = col * lightOn(n_, 0.75 + 0.25 * smoothstep(-0.5, 0.3, h));
  gl_FragColor = vec4(1.0 - exp(-1.25 * c), 1.0);
  #include <logdepthbuf_fragment>
}
`;
