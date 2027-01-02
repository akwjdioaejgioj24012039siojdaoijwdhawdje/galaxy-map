import { GLASS, GLOW, LAMP, METAL, NOZZLE } from './shipShaders';

/** The sky, clouds and depths of Jupiter, and a ship that doesn't get out again. Colours are ready for the screen after `film`. */

const HEAD = /* glsl */ `
#include <common>
precision highp sampler3D;
uniform sampler3D uNoise;
uniform float uTime;
float sq(float x) { return x * x; }
float grainAt(vec2 f) { return fract(52.9829189 * fract(dot(f, vec2(0.06711056, 0.00583715)))); }
vec3 film(vec3 c) {
  c = 1.0 - exp(-max(c, 0.0) * 1.1);
  float l = dot(c, vec3(0.3, 0.55, 0.15));
  return clamp(mix(vec3(l), c, 1.08), 0.0, 1.0);
}
// the colour that something so hot glows in (kelvin), toned down so that it stays a colour
vec3 glowOf(float k) {
  vec3 c = mix(vec3(0.0), vec3(0.10, 0.012, 0.002), smoothstep(420.0, 760.0, k));
  c = mix(c, vec3(0.50, 0.095, 0.015), smoothstep(800.0, 1350.0, k));
  c = mix(c, vec3(0.92, 0.28, 0.055), smoothstep(1300.0, 2300.0, k));
  c = mix(c, vec3(1.02, 0.50, 0.17), smoothstep(2200.0, 4000.0, k));
  c = mix(c, vec3(1.05, 0.72, 0.40), smoothstep(3800.0, 7000.0, k));
  return mix(c, vec3(1.05, 0.96, 0.86), smoothstep(7000.0, 17000.0, k));
}`;

export const SCREEN_V = /* glsl */ `
out vec2 vQ;
void main() { vQ = position.xy; gl_Position = vec4(position.xy, 1.0, 1.0); }`;

/** From space down to where the light ends: three layers of cloud, towers, haze and lightning, in km. Its alpha is how much still comes through from as far away as the lightning is. */
export const AIR_F = /* glsl */ `
${HEAD}
uniform vec3 uRayF, uRayX, uRayY;
uniform float uH;            // height of the eye over the 1 bar level
uniform vec2 uWay;           // how far the wind and the ship have gone
uniform vec3 uSun;
uniform float uGain;         // the eye gets used to the dark
uniform float uBar;          // pressure at the eye
uniform vec4 uTower[3];      // storm towers: middle (x, z), how wide, how high
uniform vec4 uFlash[3];      // where it flashes, and how strong
uniform float uFar;          // how far away the flash is
uniform float uGrain;
uniform samplerCube uStars;
uniform mat3 uToStars;
in vec2 vQ;
out vec4 outColor;
float bars(float h) { return h > 24.0 ? 0.33 * exp(-(h - 24.0) / 17.3) : pow(max(118.0, 166.0 - 1.984 * h) / 166.0, 3.264); }
// sunlight that gets down to there: the blue goes first
vec3 dayAt(float h) { float p = bars(h); return vec3(1.0, 0.95, 0.87) * exp(-p * vec3(0.09, 0.15, 0.26)); }
float noiseAt(vec3 p) { return textureLod(uNoise, p, 0.0).r; }
// how thick the cloud is there; .y: which cloud (0 ammonia, 1 the brown layer, 2 water)
vec2 cloudAt(vec3 p, float fine) {
  float h = p.y;
  if (h > 40.0 || h < -96.0) return vec2(0.0);
  vec3 q = vec3(p.x + uWay.x, h, p.z + uWay.y);
  // eddies: the small shapes are carried round by the large ones
  vec4 big = textureLod(uNoise, vec3(q.x * 0.0021 + q.z * 0.0008, h * 0.003 + 0.2, q.z * 0.0039), 0.0);
  float wide = big.r;
  vec2 eddy = (big.ab - 0.5) * 46.0;
  float mid = noiseAt(vec3((q.x + eddy.x) * 0.0098 + q.z * 0.0035, h * 0.019, (q.z + eddy.y) * 0.0112 - q.x * 0.0031));
  float body = 0.56 * wide + 0.44 * mid;
  float storm = 0.0;
  float billow = -1.0;
  for (int i = 0; i < 3; i++) {
    vec4 T = uTower[i];
    if (T.z <= 0.0) continue;
    float up = clamp((h + 62.0) / (T.w + 62.0), 0.0, 1.2);
    // it leans, bulges, and spreads into an anvil at the top
    float r = T.z * (0.80 + 0.16 * sin(up * 8.0 + float(i) * 2.0) + 1.25 * smoothstep(0.80, 1.0, up));
    float d = length(p.xz - T.xy + vec2(7.0 * up * up, 0.0)) / r;
    if (d > 1.9) continue;
    if (billow < 0.0) billow = 0.50 * (1.0 - textureLod(uNoise, vec3(q.x, h * 0.9 - uTime * 0.05, q.z) * 0.0135, 0.0).g) + 0.32 * (1.0 - textureLod(uNoise, vec3(q.x, h - uTime * 0.05, q.z) * 0.037, 0.0).g)
      + fine * 0.20 * (1.0 - textureLod(uNoise, q * 0.105, 0.0).g);
    float e = 1.0 - d + 2.1 * (billow - 0.50 - 0.05 * fine);
    storm = max(storm, smoothstep(0.0, 0.22, e) * (1.0 - smoothstep(-6.0, 2.0, h - T.w - 14.0 * (billow - 0.5))) * smoothstep(-63.0, -58.0, h));
  }
  float top = 15.0 + 20.0 * (wide - 0.4);
  float a = smoothstep(4.5, 8.0, h) * (1.0 - smoothstep(top - 5.0, top + 4.0, h));
  float b = smoothstep(-30.0, -25.0, h) * (1.0 - smoothstep(-20.0, -11.0, h + 9.0 * (mid - 0.5)));
  float w = smoothstep(-61.0, -58.5, h) * (1.0 - smoothstep(-52.0, -38.0, h + 16.0 * (mid - 0.5)));
  // seen from far above, large fair and cloudy parts keep the small ones from looking like a pattern
  if (uH > 70.0) a *= mix(1.0, 0.35 + 1.25 * noiseAt(vec3(q.x * 0.00071 - q.z * 0.00043, 0.7, q.z * 0.00083 + q.x * 0.00029)), smoothstep(70.0, 260.0, uH));
  float cover = max(max(a * 0.68, b * 0.57), w * 0.62);
  if (storm > 0.5) return vec2(storm, 2.0);
  if (cover < 0.02) {
    // rain that never reaches any ground
    float rain = (1.0 - smoothstep(-64.0, -58.0, h)) * smoothstep(-96.0, -70.0, h);
    return vec2(0.05 * rain * smoothstep(0.55, 0.8, noiseAt(vec3(q.x * 0.03, h * 0.0015, q.z * 0.03))), 2.0);
  }
  float s = body;
  if (fine > 0.01) {
    float small_ = textureLod(uNoise, vec3(q.x, h + uTime * 0.02, q.z) * 0.052, 0.0).g;
    s += fine * 0.36 * (0.52 - small_);
    if (fine > 0.45) s += (fine - 0.45) * 0.30 * (textureLod(uNoise, q * 0.21, 0.0).b - 0.5);
  }
  float d = clamp((s - (1.0 - cover)) / max(cover, 0.05), 0.0, 1.0);
  return vec2(max(storm, smoothstep(0.02, 0.42, d)), h > -4.0 ? 0.0 : h > -36.0 ? 1.0 : 2.0);
}
void main() {
  vec3 d = normalize(uRayF + uRayX * vQ.x + uRayY * vQ.y);
  float mu = dot(d, uSun);
  // small, far sun: a twenty-fifth of the light that we get
  vec3 back = textureLod(uStars, uToStars * d, 0.0).rgb * 0.45 * exp(-bars(uH) * 60.0);
  vec3 sunny = vec3(1.0, 0.95, 0.86) * (smoothstep(0.99996, 0.99999, mu) * 30.0 + 0.9 * pow(max(mu, 0.0), 900.0) + 0.14 * pow(max(mu, 0.0), 24.0) * min(1.0, uBar * 4.0));
  float calm = 1.0 - 0.72 * smoothstep(1.2, 4.0, uBar);
  float phase = 0.55 + 0.75 * calm * pow(0.5 + 0.5 * mu, 6.0) + 0.16 * sq(mu);
  float silver = 0.62 + 1.5 * calm * pow(0.5 + 0.5 * mu, 14.0);
  vec3 col = vec3(0.0);
  vec3 left = vec3(1.0);
  float reach = 1.0;
  float t = 0.0, grow = 1.108;
  float step_ = 0.34;
  // from far above, the small steps belong where the clouds begin, or their layers show as rings
  if (uH > 42.0 && d.y < -0.02) {
    float near = (uH - 41.0) / -d.y;
    near -= near * near * (1.0 - d.y * d.y) / 139800.0 / -d.y * 0.5;
    float k = smoothstep(42.0, 55.0, uH);
    t = near * k;
    step_ = mix(0.34, clamp(0.95 / -d.y, 0.34, 16.0), k);
    grow = mix(grow, 1.045, k);
  }
  float grain = 0.25 + 0.5 * fract(grainAt(gl_FragCoord.xy) + uGrain);
  for (int i = 0; i < 60; i++) {
    float at = t + step_ * grain;
    vec3 p = vec3(0.0, uH, 0.0) + d * at;
    // the ground falls away with distance
    p.y += at * at * (1.0 - d.y * d.y) / 139800.0;
    if (d.y > 0.0 && p.y > 190.0) break;
    float bar = min(bars(p.y), 60.0);
    vec3 sun = dayAt(p.y);
    vec2 c = cloudAt(p, exp(-at * 0.0065));
    vec3 thin = 0.0021 * pow(bar, 0.85) * vec3(0.75, 1.0, 1.45) + 0.0006 * exp(-max(p.y, 0.0) / 22.0);
    vec3 air = sun * mix(vec3(0.50, 0.63, 0.80), vec3(1.0, 0.77, 0.50), smoothstep(0.25, 3.2, bar)) * phase * 0.62;
    vec3 sigma = thin;
    vec3 light = air * thin;
    if (c.x > 0.004) {
      float dens = c.x * (c.y < 0.5 ? 0.30 : 0.42);
      float shade = 0.0;
      float s = 1.3;
      if (c.x > 0.06 || c.y < 1.5) for (int k = 0; k < 3; k++) { shade += cloudAt(p + uSun * s, 0.0).x * s * 0.62; s *= 2.3; }
      float lit = 0.72 * exp(-shade * 0.34) + 0.28 * exp(-shade * 0.07);
      vec3 skin = c.y < 0.5 ? vec3(0.98, 0.93, 0.84) : c.y < 1.5 ? vec3(0.86, 0.60, 0.38) : vec3(0.90, 0.88, 0.86);
      // bands: whiter here, browner there
      float band = noiseAt(vec3(0.3, 0.1, (p.z + uWay.y) * 0.0035 + 0.0006 * p.x));
      skin = mix(skin, skin * vec3(0.95, 0.74, 0.52), 0.75 * smoothstep(0.42, 0.72, band) * step(c.y, 1.5));
      vec3 from = sun * (lit * silver * mix(2.1, 1.05, smoothstep(0.5, 3.0, bar)) + 0.40 * mix(vec3(0.80, 0.90, 1.05), vec3(1.0, 0.80, 0.58), smoothstep(0.3, 3.0, bar)) * (0.55 + 0.45 * smoothstep(-30.0, 30.0, p.y - uH + 20.0)));
      light += skin * from * dens;
      sigma += dens;
      for (int k = 0; k < 3; k++) {
        vec3 f = p - uFlash[k].xyz;
        light += dens * vec3(0.74, 0.80, 1.0) * uFlash[k].w / uGain * 30.0 / (dot(f, f) + 14.0);
      }
    }
    for (int k = 0; k < 3; k++) { vec3 f = p - uFlash[k].xyz; light += thin.y * vec3(0.7, 0.78, 1.0) * uFlash[k].w / uGain * 26.0 / (dot(f, f) + 30.0); }
    vec3 k = exp(-sigma * step_);
    col += left * light / max(sigma, 1e-5) * (1.0 - k);
    left *= k;
    if (at < uFar) reach = left.g;
    if (left.g < 0.025) break;
    t += step_;
    step_ *= grow;
  }
  col += left * (sunny * dayAt(uH) + back);
  outColor = vec4(film(col * uGain), reach);
}`;

/** What is under the air: gas that glows, then a sea of metal. */
export const DEPTHS_F = /* glsl */ `
${HEAD}
uniform vec3 uRayF, uRayX, uRayY;
uniform float uWarm;         // kelvin
uniform float uFall;
uniform float uMetal, uCore;
in vec2 vQ;
out vec4 outColor;
vec3 depths(vec3 d) {
  // currents, hotter and cooler, seen through the glow
  vec3 col = glowOf(uWarm * 0.86) * (0.34 - 0.20 * d.y);
  if (uWarm > 450.0 && uMetal < 0.99) {
    float t = 0.5, step_ = 0.34, left = 1.0;
    vec3 sum = vec3(0.0);
    for (int i = 0; i < 16; i++) {
      vec3 p = d * (t + step_ * 0.5) - vec3(0.0, uFall, 0.0);
      vec3 w = texture(uNoise, p * 0.06 + vec3(0.0, uTime * 0.006, 0.0)).rab - 0.5;
      float n = texture(uNoise, p * vec3(0.10, 0.05, 0.10) + w * 0.6).g;
      float m = texture(uNoise, p * 0.4 + w * 0.9).r;
      float a = smoothstep(0.50, 0.86, n + 0.30 * (m - 0.5)) * 0.55;
      sum += left * a * glowOf(uWarm * (0.50 + 0.85 * n)) * (0.25 + 1.5 * m * m) * 0.95;
      left *= 1.0 - a * 0.7;
      t += step_;
      step_ *= 1.17;
    }
    col = col * (0.25 + 0.75 * left) + sum;
  }
  if (uMetal > 0.01) {
    // folds of liquid metal that stream past
    vec3 o = -vec3(0.0, uFall, 0.0);
    vec3 c = vec3(0.0);
    float left = 1.0;
    for (int i = 0; i < 4; i++) {
      float far = 1.6 + 2.3 * float(i);
      vec3 p = d * far + o * (0.8 + 0.1 * float(i));
      vec3 w = texture(uNoise, p * 0.05 + uTime * 0.008).rab - 0.5;
      vec3 q = p * vec3(0.10, 0.045, 0.10) + w * 0.55;
      float e = 0.018;
      float h = texture(uNoise, q).r;
      vec3 g = vec3(texture(uNoise, q + vec3(e, 0.0, 0.0)).r, texture(uNoise, q + vec3(0.0, e, 0.0)).r, texture(uNoise, q + vec3(0.0, 0.0, e)).r) - h;
      vec3 n = normalize(-d + 7.0 * (g - d * dot(g, d)));
      vec3 r = reflect(d, n);
      float sky = 0.5 + 0.5 * sin(r.y * 7.0 + r.x * 3.0 + 4.0 * h);
      vec3 hot = glowOf(uWarm);
      vec3 metal = hot * (0.16 + 1.15 * pow(sky, 5.0) + 0.30 * sky) + 0.30 * hot * sq(max(dot(n, -d), 0.0));
      float a = i == 3 ? 1.0 : smoothstep(0.50, 0.62, h + 0.05 * float(i));
      c += left * a * metal * (1.0 - 0.13 * float(i));
      left *= 1.0 - a;
      if (left < 0.02) break;
    }
    col = mix(col, c, uMetal);
  }
  if (uCore > 0.01) {
    // heavier stuff, dissolving
    vec3 p = d * 5.0 - vec3(0.0, uFall * 0.6, 0.0);
    vec3 w = texture(uNoise, p * 0.05).rab - 0.5;
    float n = texture(uNoise, p * 0.085 + w * 0.5).r + 0.22 * (texture(uNoise, p * 0.42 + w).g - 0.5);
    float rock = smoothstep(0.50, 0.62, n);
    float rim = smoothstep(0.43, 0.52, n) * (1.0 - rock);
    col = mix(col, col * vec3(0.30, 0.22, 0.20), rock * 0.85 * uCore) + glowOf(uWarm) * rim * 0.45 * uCore;
  }
  return film(col);
}
void main() { outColor = vec4(depths(normalize(uRayF + uRayX * vQ.x + uRayY * vQ.y)), 1.0); }`;

/** Both of them are drawn small; here they are joined and made larger. */
export const BACK_F = /* glsl */ `
#include <common>
uniform sampler2D uAir, uDeep;
uniform vec2 uDot;           // one dot of them
uniform float uMix;          // 0: air, 1: depths
uniform float uWhite;        // the blaze of coming in
uniform vec3 uBlaze;
in vec2 vQ;
out vec4 outColor;
void main() {
  vec3 c = vec3(0.0);
  vec2 uv = vQ * 0.5 + 0.5;
  // three by three dots evened out takes the grain of the steps away
  if (uMix < 1.0) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) c += texture(uAir, uv + uDot * vec2(x, y)).rgb * (x == 0 && y == 0 ? 0.16 : x == 0 || y == 0 ? 0.115 : 0.095);
  if (uMix > 0.0) c = mix(c, texture(uDeep, uv).rgb, uMix);
  c = mix(c, uBlaze, uWhite);
  outColor = vec4(c + (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 160.0, 1.0);
}`;

/** A bolt: a ribbon that faces you, in km. */
export const BOLT_V = /* glsl */ `
in vec3 aTo;
in vec3 aBolt;   // side, how thick, how soon it is there
uniform float uThick;
out float vSide;
out float vSoon;
void main() {
  vec3 a = (modelViewMatrix * vec4(position, 1.0)).xyz, b = (modelViewMatrix * vec4(aTo, 1.0)).xyz;
  vec2 n = normalize(vec2(-(b - a).y, (b - a).x) + 1e-5);
  a.xy += n * aBolt.x * aBolt.y * uThick * -a.z;
  vSide = aBolt.x;
  vSoon = aBolt.z;
  gl_Position = projectionMatrix * vec4(a, 1.0);
}`;
export const BOLT_F = /* glsl */ `
uniform sampler2D uAir;
uniform vec2 uWhole;
uniform float uPower, uGrown;
in float vSide;
in float vSoon;
out vec4 outColor;
void main() {
  if (vSoon > uGrown) discard;
  float through = texture(uAir, gl_FragCoord.xy / uWhole).a;
  float core = exp(-vSide * vSide * 60.0), halo = exp(-vSide * vSide * 7.0) * (1.0 - abs(vSide));
  outColor = vec4((vec3(1.0) * core + vec3(0.42, 0.52, 1.0) * halo * 0.55) * uPower * smoothstep(0.03, 0.5, through), 0.0);
}`;

/** The ship: lit by what is around it, hotter and hotter, dented, then crushed and torn into pieces that melt. */
export const WRECKED_V = /* glsl */ `
precision highp sampler3D;
uniform sampler3D uNoise;
uniform float uCrush;   // 0..1: how far it is squeezed
uniform float uGone;    // seconds since it gave in
in vec4 aColor;
in float aOpen;
in vec3 aMid;           // the middle of the piece that this belongs to
out vec3 vP;
out vec3 vN;
out vec3 vO;
out vec4 vColor;
out float vOpen;
out float vDent;
mat3 about(vec3 a, float w) {
  float c = cos(w), s = sin(w);
  return mat3(c + a.x * a.x * (1.0 - c), a.y * a.x * (1.0 - c) + a.z * s, a.z * a.x * (1.0 - c) - a.y * s,
    a.x * a.y * (1.0 - c) - a.z * s, c + a.y * a.y * (1.0 - c), a.z * a.y * (1.0 - c) + a.x * s,
    a.x * a.z * (1.0 - c) + a.y * s, a.y * a.z * (1.0 - c) - a.x * s, c + a.z * a.z * (1.0 - c));
}
vec3 squeezed(vec3 p, vec3 n) {
  float a = textureLod(uNoise, p * 0.085 + 0.13, 0.0).r, b = textureLod(uNoise, p * 0.23, 0.0).g;
  float k = smoothstep(0.35, 0.85, a) * 0.75 + 0.42 * (b - 0.35);
  p -= n * uCrush * k * 0.62 * min(1.0, length(p.xy) * 1.4 + 0.15);
  p.xy *= 1.0 - 0.30 * uCrush * (0.55 + 0.45 * sin(p.z * 1.3 + 0.6));
  p.y -= 0.03 * uCrush * p.z * p.z * sign(p.z) * 0.6;
  p.x *= 1.0 - 0.12 * uCrush;
  return p;
}
void main() {
  vec3 p = squeezed(position, normal), n = normal;
  vDent = uCrush * smoothstep(0.35, 0.8, textureLod(uNoise, position * 0.085 + 0.13, 0.0).r);
  if (uGone > 0.0) {
    vec3 m = squeezed(aMid, vec3(0.0));
    vec3 key = fract(sin(aMid * vec3(91.7, 47.3, 73.1) + aMid.yzx * 31.7) * 4375.85);
    vec3 dir = normalize(aMid * vec3(1.0, 1.6, 0.6) + (key - 0.5) * 3.0);
    // everything rushes inward first, then the pieces drift off
    float in_ = smoothstep(0.0, 0.28, uGone), out_ = max(0.0, uGone - 0.28);
    mat3 turn = about(normalize(key - 0.5 + 1e-3), out_ * (1.0 + 3.5 * key.x) * 0.9);
    vec3 at = m * (1.0 - 0.72 * in_) + dir * (1.0 - exp(-out_ * 1.5)) * (2.0 + 5.5 * key.y) + vec3(0.0, out_ * (0.5 + 1.3 * key.z), 0.0);
    p = at + turn * (p - m) * (1.0 - 0.28 * in_) * (1.0 - smoothstep(2.5 + 2.5 * key.z, 6.5, uGone));
    n = turn * n;
  }
  vec4 w = modelMatrix * vec4(p, 1.0);
  vP = w.xyz;
  vO = position;
  vN = mat3(modelMatrix) * n;
  vColor = aColor;
  vOpen = aOpen;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
export const WRECKED_F = /* glsl */ `
${HEAD}
uniform vec3 uSun, uSunny, uOver, uUnder;  // the sun, its light, and the light from above and below
uniform vec3 uFlashDir, uFlashing;
uniform float uCrush, uGone, uGain;
uniform float uSkin;                // how hot the skin is, kelvin
uniform float uEntry;               // the blaze round it
uniform vec3 uWind;                 // where the air comes from
uniform vec3 uFire;
uniform float uThrust, uLamps;
in vec3 vP;
in vec3 vN;
in vec3 vO;
in vec4 vColor;
in float vOpen;
in float vDent;
out vec4 outColor;
float ggx(vec3 n, vec3 v, vec3 l, float rough) {
  vec3 h = normalize(l + v);
  float a2 = sq(rough * rough), nh = max(dot(n, h), 0.0), nv = max(dot(n, v), 1e-3), nl = max(dot(n, l), 0.0);
  float k = sq(rough + 1.0) / 8.0;
  return a2 / (PI * sq(nh * nh * (a2 - 1.0) + 1.0)) * nl / (4.0 * mix(nl, 1.0, k) * mix(nv, 1.0, k) + 1e-4);
}
vec3 around(vec3 r) { return mix(uUnder, uOver, smoothstep(-0.35, 0.45, r.y)); }
void main() {
  float kind = floor(vColor.a + 0.5);
  vec3 v = normalize(cameraPosition - vP);
  vec3 n = normalize(vN);
  vec3 facet = cross(dFdx(vP), dFdy(vP));
  facet *= dot(facet, n) < 0.0 ? -1.0 : 1.0;
  if (uCrush > 0.0) n = normalize(mix(n, normalize(facet + 1e-9), min(1.0, uCrush * 1.6)));
  if (dot(n, v) < 0.0 && uGone > 0.0) n = -n;
  float near = length(fwidth(vO));
  vec3 a = abs(n);
  float worn = texture(uNoise, vO * 0.31).r, fine = texture(uNoise, vO * 1.3).g;
  // creases in the metal
  vec3 dent = vec3(texture(uNoise, vO * 0.55).g, texture(uNoise, vO * 0.55 + 0.31).g, texture(uNoise, vO * 0.55 + 0.67).g) - 0.5;
  n = normalize(n + dent * (0.10 + 1.3 * uCrush) + 0.05 * (fine - 0.5));
  vec3 col = vColor.rgb * (0.78 + 0.34 * worn);
  // plates
  vec2 s = vec2(vO.z * 0.9, (abs(vO.x) + vO.y) * 1.15);
  vec2 g = abs(fract(s) - 0.5);
  float seam = (1.0 - smoothstep(0.0, 0.02 + near, 0.5 - max(g.x, g.y))) * (1.0 - smoothstep(0.01, 0.06, near));
  float metal = 0.0, rough = 0.5;
  if (kind == ${METAL}.0) { metal = 1.0; rough = 0.3; col = min(col * 1.6, 1.0); }
  else if (kind == ${GLASS}.0) { col = vec3(0.02, 0.024, 0.03); rough = 0.08; }
  else if (kind == ${NOZZLE}.0) { col = vec3(0.03); rough = 0.8; }
  else col *= 1.0 - 0.35 * seam;
  // scorched by the way in
  float front = clamp(dot(n, uWind) * 0.5 + 0.5, 0.0, 1.0);
  float soot = smoothstep(0.35, 0.95, front + 0.35 * (worn - 0.5)) * uLamps;
  col *= 1.0 - 0.62 * soot;
  metal = mix(metal, 0.7, vDent * 0.6);
  vec3 f0 = mix(vec3(0.04), col, metal);
  float nv = max(dot(n, v), 1e-3);
  vec3 f = f0 + (max(vec3(1.0 - rough), f0) - f0) * pow(1.0 - nv, 5.0);
  float shadow = mix(0.45, 1.0, vOpen);
  vec3 c = col * (1.0 - metal) * (uSunny * max(dot(n, uSun), 0.0) + around(n) * 0.85 * shadow + uFlashing * max(0.15 + 0.85 * dot(n, uFlashDir), 0.0));
  c += f * (around(reflect(-v, n)) * shadow * 0.9 + uSunny * min(ggx(n, v, uSun, rough), 5.0) * 0.9 + uFlashing * min(ggx(n, v, uFlashDir, rough), 5.0));
  c *= uGain;
  // it starts to glow: thin edges and dents first
  float hot = uSkin * (0.86 + 0.16 * worn + 0.10 * front + 0.12 * vDent + 0.05 * seam);
  c += glowOf(hot) * (0.45 + 0.9 * fine) * 1.1;
  float cracks = smoothstep(0.80, 0.93, texture(uNoise, vO * 0.42 + 0.2).g) * smoothstep(0.25, 0.9, uCrush);
  c += glowOf(hot * 1.5) * cracks * 1.6;
  c += vec3(1.0, 0.46, 0.14) * uEntry * (smoothstep(0.35, 1.0, front) * 1.5 + 0.5 * pow(1.0 - nv, 3.0));
  if (kind == ${GLOW}.0) c += vColor.rgb * (1.1 * (1.0 - smoothstep(0.2, 0.7, uCrush)));
  else if (kind == ${LAMP}.0) c += vColor.rgb * (0.6 + 0.8 * step(0.0, sin(uTime * 4.0 + step(0.0, vO.x) * 3.14))) * (1.0 - smoothstep(0.5, 0.9, uCrush));
  else if (kind == ${NOZZLE}.0) c += uFire * uThrust * 1.2;
  if (uGone > 0.0) c += glowOf(3200.0) * exp(-uGone * 1.1) * 0.9;
  outColor = vec4(film(c), 1.0);
}`;

/** Glowing gas round the ship on the way in: shells that stream back from its nose. */
export const BLAZE_V = /* glsl */ `
out vec3 vO;
out float vEdge;
void main() {
  vO = position;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vEdge = abs(dot(normalize(normalMatrix * normal), normalize(mv.xyz)));
  gl_Position = projectionMatrix * mv;
}`;
export const BLAZE_F = /* glsl */ `
${HEAD}
uniform float uPower, uShell;
in vec3 vO;
in float vEdge;
out vec4 outColor;
void main() {
  // y runs back along the tail
  float back = clamp(vO.y / 34.0, 0.0, 1.0);
  float a = atan(vO.z, vO.x) / 6.2831853;
  float streaks = texture(uNoise, vec3(a * 3.0, vO.y * 0.022 - uTime * (1.5 + 0.4 * uShell), uShell * 0.37)).g;
  float fine = texture(uNoise, vec3(a * 9.0, vO.y * 0.05 - uTime * 2.3, 0.5 + uShell * 0.21)).r;
  float body = smoothstep(0.25, 0.85, streaks * 0.7 + fine * 0.45);
  float nose = exp(-vO.y * 0.34);
  float edge = pow(vEdge, mix(1.5, 0.9, nose));
  float p = uPower * edge * (nose * 1.25 + body * pow(1.0 - back, 1.8) * 0.9);
  vec3 c = mix(vec3(1.0, 0.30, 0.07), vec3(1.0, 0.72, 0.36), clamp(nose * 1.2 + fine * 0.4, 0.0, 1.0));
  c = mix(c, vec3(0.75, 0.42, 1.0), 0.10 * uShell * (1.0 - nose));
  c = mix(c, vec3(1.0, 0.96, 0.90), smoothstep(0.55, 1.0, nose) * 0.8);
  outColor = vec4(c * p * 0.50, 0.0);
}`;

/** Things that rush past: sparks, ice, rain, drops of helium. Short lines along the way they go. */
export const RUSH_V = /* glsl */ `
in float aEnd;
uniform vec3 uShift, uDir;
uniform float uLong, uBox;
out float vB;
void main() {
  vec3 p = mod(position * uBox + uShift - cameraPosition + uBox * 0.5, uBox) - uBox * 0.5 + cameraPosition;
  vec3 k = abs(p - cameraPosition) / (uBox * 0.5);
  vB = (1.0 - smoothstep(0.6, 1.0, max(k.x, max(k.y, k.z)))) * (1.0 - aEnd) * smoothstep(0.8, 3.0, distance(p, cameraPosition));
  p += uDir * aEnd * uLong;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
export const RUSH_F = /* glsl */ `
uniform vec3 uTint;
uniform float uShow;
in float vB;
out vec4 outColor;
void main() { outColor = vec4(uTint * vB * uShow, 0.0); }`;

/** Balls of slush that fall through the storm. */
export const HAIL_V = /* glsl */ `
uniform vec3 uShift;
uniform float uBox, uSize;
in float aKey;
out float vShow;
out float vKey;
void main() {
  vec3 p = mod(position * uBox + uShift - cameraPosition + uBox * 0.5, uBox) - uBox * 0.5 + cameraPosition;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  float far = -mv.z;
  vShow = smoothstep(1.2, 3.0, far) * (1.0 - smoothstep(uBox * 0.3, uBox * 0.5, far));
  vKey = aKey;
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp((0.07 + 0.20 * aKey * aKey) * uSize / max(far, 0.5), 1.0, 60.0);
}`;
export const HAIL_F = /* glsl */ `
${HEAD}
uniform float uShow;
uniform vec3 uSunny, uOver, uFlashing;
uniform float uGain;
in float vShow;
in float vKey;
out vec4 outColor;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r = length(q);
  float bumpy = 0.84 + 0.16 * texture(uNoise, vec3(q * 0.25, vKey * 9.0)).r;
  float a = (1.0 - smoothstep(bumpy - 0.15, bumpy, r)) * vShow * uShow;
  if (a < 0.02) discard;
  float up = 0.55 - 0.45 * q.y * (0.5 + r * 0.5) + 0.15 * q.x;
  vec3 c = vec3(0.86, 0.88, 0.92) * ((uOver + uSunny * 0.5) * up * 2.6 * uGain + uFlashing * 0.7);
  outColor = vec4(film(c) * a, a);
}`;

/** Cracks that grow in the window. */
export const CRACK_F = /* glsl */ `
#include <common>
uniform vec2 uView, uMid;
uniform float uCracked;
in vec2 vQ;
out vec4 outColor;
float key(float x) { return fract(sin(x * 91.7) * 4375.5); }
/** Where ray k of crack f has its j-th kink. */
vec2 kink(float f, float k, float j) {
  float w = 6.2831853 * (k + 0.8 * key(f * 9.0 + k)) / 11.0 + (key(f * 31.0 + k * 7.0 + j) - 0.5) * 0.42 * min(j, 1.0) / (0.7 + 0.3 * j);
  float r = 0.055 * j * (1.0 + 0.3 * (key(f * 3.0 + k + j * 5.0) - 0.5));
  return r * vec2(cos(w), sin(w));
}
float off(vec2 p, vec2 a, vec2 b) {
  vec2 ab = b - a;
  return length(p - a - ab * clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0));
}
void main() {
  vec2 q = (vQ - uMid) * vec2(uView.x / uView.y, 1.0);
  float px = fwidth(q.y), light = 0.0, dark = 0.0;
  for (int i = 0; i < 3; i++) {
    float f = float(i);
    vec2 p = q - vec2(key(f + 1.0) - 0.5, key(f + 4.0) - 0.5) * 0.9;
    float grown = clamp(uCracked * 3.0 - f, 0.0, 1.0);
    float r = length(p);
    if (grown <= 0.0 || r > grown * 1.15) continue;
    float j0 = max(0.0, floor(r / 0.055) - 1.0);
    for (int k = 0; k < 11; k++) {
      float n = float(k), reach = grown * (0.35 + 0.75 * key(f + n * 3.0)), lit = 0.35 + 0.65 * key(f * 5.0 + n * 2.0);
      for (float j = j0; j < j0 + 3.0; j++) {
        vec2 a = kink(f, n, j), b = kink(f, n, j + 1.0);
        if (length(b) < reach) {
          float thin = 1.0 - 0.6 * length(b) / max(reach, 0.01);
          float d = off(p, a, b);
          light = max(light, lit * thin * (1.0 - smoothstep(px * 0.3, px * 1.1 + 0.0015 * thin, d)));
          // the far side of the cut is in shade
          dark = max(dark, thin * (1.0 - smoothstep(0.0, px * 2.0 + 0.006, off(p - vec2(0.004, -0.004), a, b))));
        }
        // straight pieces from ray to ray, near the middle
        if (j > 0.0 && j < 5.0 && 0.055 * j < grown * 0.4 && key(f * 17.0 + n + j * 11.0) > 0.4 + 0.1 * j)
          light = max(light, 0.3 * (1.0 - smoothstep(px * 0.2, px * 1.1, off(p, a, kink(f, mod(n + 1.0, 11.0), j + step(0.6, key(n + j)))))));
      }
    }
    light = max(light, 0.45 * grown * (1.0 - smoothstep(0.0, 0.022, r)));
  }
  outColor = vec4(mix(vec3(0.02), vec3(0.7, 0.74, 0.78), light / max(light + dark * 0.5, 0.001)), max(light * 0.85, dark * 0.4));
}`;

/** Jupiter with a quarter cut out. */
export const CUT_V = /* glsl */ `
out vec3 vO;
out vec3 vW;
out vec2 vUv2;
void main() {
  vO = position;
  vUv2 = uv;
  vW = (modelMatrix * vec4(position, 1.0)).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
export const CUT_F = /* glsl */ `
${HEAD}
uniform sampler2D uMap;
uniform float uFace;   // 1 on the cut
uniform vec3 uLight;
in vec3 vO;
in vec3 vW;
in vec2 vUv2;
out vec4 outColor;
void main() {
  float r = length(vO);
  vec3 c;
  if (uFace < 0.5) {
    if (vO.x > 0.0 && vO.z > 0.0) discard;
    vec3 n = normalize(vW);
    vec3 v = normalize(cameraPosition - vW);
    c = texture(uMap, vUv2).rgb;
    c *= c * (1.25 * max(dot(n, uLight), 0.0) + 0.05) * (0.55 + 0.45 * pow(max(dot(n, v), 0.0), 0.5));
    c *= 1.5;
  } else {
    if (r > 1.0) discard;
    float w = fwidth(r);
    vec3 q = vO * 1.7;
    vec3 warp = texture(uNoise, q * 0.35 + uTime * 0.0012).rab - 0.5;
    float n = texture(uNoise, q * 0.8 + warp * 0.35).r, m = texture(uNoise, q * 2.3 + warp * 0.6).g;
    // gas, thicker and thicker until it is like a liquid
    vec3 gas = mix(vec3(0.40, 0.155, 0.05), vec3(0.86, 0.62, 0.40), smoothstep(0.80, 1.0, r)) * (0.72 + 0.5 * n);
    // metal: streams that shine
    vec3 metal = mix(vec3(0.98, 0.70, 0.34), vec3(0.50, 0.33, 0.20), smoothstep(0.35, 0.84, r)) * (0.68 + 0.42 * n + 0.28 * pow(m, 5.0));
    vec3 core = mix(vec3(1.35, 1.18, 0.92), vec3(0.72, 0.48, 0.30), smoothstep(0.0, 0.5, r + 0.16 * (n - 0.5))) * (0.72 + 0.5 * n);
    float edge = 0.84 + 0.018 * (n - 0.5);
    c = mix(metal, gas, smoothstep(edge - 0.012, edge + 0.012, r));
    // rain of helium
    float rain = (1.0 - smoothstep(0.0, 0.045, abs(r - 0.825))) * smoothstep(0.62, 0.9, texture(uNoise, vec3(normalize(vO) * 9.0 + r * 0.6)).r);
    c += vec3(0.9, 0.75, 0.5) * rain * 0.45;
    c = mix(c, core, 1.0 - smoothstep(0.18, 0.56, r + 0.12 * (n - 0.5)));
    c *= 0.9 + 0.1 * smoothstep(0.0, 0.02, 1.0 - r);
    c = mix(c, vec3(0.95, 0.85, 0.7), 1.0 - smoothstep(0.0, w * 1.5, abs(r - 0.999)));
  }
  outColor = vec4(film(c), 1.0);
}`;
