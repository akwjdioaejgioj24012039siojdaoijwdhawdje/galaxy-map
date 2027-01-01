import { SHEET_GLSL, STRIPS } from './trimSheet';

/** The inside of a ship. Everything is measured in the ship's own space: metres from your eyes. */

const n = (v: number): string => v.toFixed(3);

export const CABIN_V = /* glsl */ `
attribute vec4 aColor;
attribute float aOpen;
uniform mat4 uInShip; // from this part to the ship
varying vec3 vP, vN;
varying vec2 vUv;
varying vec4 vColor;
varying float vOpen;
flat varying vec4 vFlat;
void main() {
  vec4 w = uInShip * vec4(position, 1.0);
  vP = w.xyz;
  vN = mat3(uInShip) * normal;
  vUv = uv;
  vColor = vFlat = aColor;
  vOpen = aOpen;
  gl_Position = projectionMatrix * modelViewMatrix * w;
}
`;

const AROUND = /* glsl */ `
#define PI 3.14159265
uniform vec3 uSun, uSunColor, uUp, uHigh, uLow, uGround;
uniform vec3 uGlow;     // the screens' colour
uniform vec4 uAlarm;    // light from a hit or a warning
uniform float uNow;
uniform sampler2D uScreen;
float sq(float x) { return x * x; }
// what lies outside in this direction; rough things see it blurred
vec3 outside(vec3 r, float rough) {
  float up = dot(r, uUp);
  vec3 sky = mix(uLow, uHigh, pow(clamp(up + 0.25 * rough, 0.0, 1.0), 0.5));
  return mix(uGround, sky, smoothstep(-0.03 - 0.5 * rough, 0.03 + 0.5 * rough, up));
}
`;

export const CABIN_F = /* glsl */ `
precision highp sampler3D;
${AROUND}
uniform sampler2D uShade;
uniform mat4 uShadeAt;
uniform sampler3D uNoise;
uniform vec4 uHorizon;   // rise, roll, 1 when there is a horizon, 1 when things are drawn finely
uniform vec4 uDial;      // where the four needles point, 0..1
uniform float uLamp[5];
varying vec3 vP, vN;
varying vec2 vUv;
varying vec4 vColor;
varying float vOpen;
flat varying vec4 vFlat;
${SHEET_GLSL}
float sunlit(vec3 p, vec3 nn) {
  vec3 at = (uShadeAt * vec4(p + nn * 0.006, 1.0)).xyz * 0.5 + 0.5;
  float turn = 6.2832 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  mat2 m = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
  // first how far away the thing is that stands in the light: far things throw softer edges
  float gap = 0.0, hits = 0.0;
  for (int i = 0; i < 5; i++) {
    float a = float(i) * 2.39996;
    float d = texture2D(uShade, at.xy + m * vec2(cos(a), sin(a)) * 0.012 * sqrt((float(i) + 0.5) / 5.0)).r;
    if (d < at.z - 0.002) { gap += at.z - d; hits += 1.0; }
  }
  float wide = 0.0015 + 0.014 * (hits > 0.0 ? min(gap / hits * 2.2, 1.0) : 0.3);
  float s = 0.0;
  for (int i = 0; i < 9; i++) {
    float a = float(i) * 2.39996 + 1.0;
    s += step(at.z - 0.0016, texture2D(uShade, at.xy + m * vec2(cos(a), sin(a)) * wide * sqrt((float(i) + 0.5) / 9.0)).r);
  }
  return s / 9.0;
}
float ring_(float r, float at, float wide, float px) { return 1.0 - smoothstep(wide, wide + px, abs(r - at)); }
// an artificial horizon, as in any cockpit
vec3 horizon(vec2 q, float px) {
  float c = cos(uHorizon.y), s = sin(uHorizon.y);
  vec2 p = mat2(c, -s, s, c) * q;
  float y = p.y + uHorizon.x * 1.5;
  vec3 col = mix(vec3(0.13, 0.075, 0.03), vec3(0.03, 0.13, 0.27), smoothstep(-px, px, y));
  col *= 0.8 + 0.5 * exp(-abs(y) * 2.0);
  float line = ring_(y, 0.0, 0.006, px);
  float step_ = 0.2618; // ten degrees
  float k = floor(y / step_ + 0.5);
  float rung = ring_(y, k * step_, 0.003, px) * (1.0 - smoothstep(0.16, 0.16 + px, abs(p.x))) * smoothstep(0.05, 0.05 + px, abs(p.x)) * step(0.5, abs(k)) * step(abs(k), 9.0);
  return mix(col, vec3(0.9, 0.93, 0.95), max(line, 0.75 * rung));
}
vec3 dial(vec2 q, float at, float px) {
  float r = length(q), a = atan(q.x, -q.y) / PI; // -1..1, 0 at the bottom
  float along = (a < 0.0 ? 1.0 + 0.5 * (a) : 0.5 * a) ; // clockwise from the bottom
  along = fract(0.5 - 0.5 * a);
  float t = clamp((along - 0.125) / 0.75, 0.0, 1.0), in_ = step(0.12, along) * step(along, 0.88);
  float part = abs(fract(t * 10.0 + 0.5) - 0.5) / 10.0 * 4.712 * r;
  float tick = (1.0 - smoothstep(0.018, 0.018 + px, part)) * smoothstep(0.68, 0.68 + px, r) * (1.0 - smoothstep(0.86, 0.86 + px, r)) * in_;
  vec3 c = vec3(0.012) + vec3(0.72, 0.72, 0.68) * tick;
  c = mix(c, vec3(0.9, 0.16, 0.05), ring_(r, 0.91, 0.025, px) * step(0.85, t) * in_);
  float turn = (0.125 + 0.75 * at) * 2.0 * PI;
  vec2 way = vec2(-sin(turn), -cos(turn));
  float ahead_ = dot(q, way), off = abs(q.x * way.y - q.y * way.x);
  float needle = (1.0 - smoothstep(0.03 * (1.0 - 0.6 * ahead_), 0.03 * (1.0 - 0.6 * ahead_) + px, off)) * step(-0.18, ahead_) * (1.0 - smoothstep(0.78, 0.78 + px, ahead_));
  c = mix(c, vec3(1.0, 0.55, 0.16), needle);
  return mix(c, vec3(0.06), 1.0 - smoothstep(0.1, 0.1 + px, r));
}
void main() {
  float kind = floor(vFlat.a + 0.5);
  vec3 g = normalize(vN), a = abs(g), v = normalize(-vP);
  vec3 col = vColor.rgb;
  float dist = length(vP), rough = 0.5, metal = 0.0;
  vec3 glow_ = vec3(0.0);
  vec2 flat_ = a.y > max(a.x, a.z) ? vec2(vP.x, vP.z) : a.x > a.z ? vec2(vP.z, vP.y) : vec2(vP.x, vP.y);
  vec4 big = sheetAt(flat_ * vec2(0.88, 2.1) + 0.37, ${n(STRIPS.plates[0])}, ${n(STRIPS.plates[1] - STRIPS.plates[0])});
  vec3 smudge = texture(uNoise, vP * 1.7).rgb;
  float fine = texture(uNoise, vP * 9.0 + 0.3).r;
  vec3 nn = g;
  if (kind < 0.5) {
    // painted metal: plates, screws, and paint that hands have rubbed shiny
    float shut = 1.0 - smoothstep(0.14, 0.34, big.a);
    vec2 lean = (big.xy * 2.0 - 1.0) * 0.5;
    nn = normalize(g + (a.y > max(a.x, a.z) ? vec3(lean.x, 0.0, lean.y) : a.x > a.z ? vec3(0.0, lean.y, lean.x) : vec3(lean, 0.0)));
    col *= (0.84 + 0.3 * smudge.r) * (1.0 - 0.6 * shut) * (0.9 + 0.2 * max(big.a, 0.5));
    col *= 0.93 + 0.14 * fine;
    rough = 0.5 + 0.22 * (smudge.g - 0.5) + 0.14 * (fine - 0.5);
  } else if (kind < 1.5) {
    // padding: the grain of old leather
    vec3 q = vP * 26.0;
    float h = texture(uNoise, q).r, e = 0.02;
    nn = normalize(g + 0.75 * uHorizon.w * vec3(h - texture(uNoise, q + vec3(e, 0.0, 0.0)).r, h - texture(uNoise, q + vec3(0.0, e, 0.0)).r, h - texture(uNoise, q + vec3(0.0, 0.0, e)).r) * 3.0);
    col *= (0.75 + 0.5 * h) * (0.85 + 0.3 * smudge.r);
    rough = 0.62 + 0.2 * (smudge.g - 0.5);
  } else if (kind < 2.5) {
    metal = 1.0;
    rough = 0.3 + 0.25 * smudge.g;
    col *= 0.8 + 0.4 * fine;
  } else if (kind < 3.5) {
    int which = int(vFlat.r + 0.5);
    float on = which > 4 ? 0.5 : uLamp[which];
    vec3 tint = which > 4 ? uGlow : which == 0 ? vec3(0.2, 1.0, 0.35) : which == 1 ? vec3(0.25, 0.65, 1.0) : which == 3 ? vec3(1.0, 0.75, 0.3) : vec3(1.0, 0.13, 0.05);
    col = tint * 0.09 + 0.01;
    glow_ = tint * on * 1.35;
    rough = 0.35;
  } else if (kind < 4.5) {
    int which = int(vFlat.r + 0.5);
    col = vec3(0.004);
    rough = 0.09;
    if (which < 3) {
      vec2 at = which == 0 ? vec2(0.25 + 0.5 * vUv.x, vUv.y) : vec2((which == 1 ? 0.0 : 0.75) + 0.25 * vUv.x, vUv.y);
      vec4 t = texture2D(uScreen, at);
      vec2 q = (vUv - 0.5) * vec2(which == 0 ? 2.0 : 1.0, 1.0) * 2.0;
      vec3 back = uGlow * 0.016 * (1.3 - 0.5 * length(q));
      if (which == 0 && uHorizon.z > 0.5) back = mix(back, horizon(q, fwidth(q.y) * 1.2), (1.0 - smoothstep(0.86, 0.87, abs(q.y))) * (1.0 - smoothstep(1.1, 1.11, abs(q.x))));
      glow_ = back * (1.0 - t.a) + t.rgb;
      // the panel's own fine lines, close up
      float w = fwidth(vUv.y) * 128.0;
      glow_ *= 1.0 - 0.16 * (1.0 - smoothstep(0.3, 0.8, w)) * (0.5 + 0.5 * cos(vUv.y * 128.0 * 6.2832));
    } else {
      vec2 q = vUv * 2.0 - 1.0;
      int i = which - 3;
      float at = i == 0 ? uDial.x : i == 1 ? uDial.y : i == 2 ? uDial.z : uDial.w;
      col = dial(q, at, fwidth(q.x) * 1.3);
      glow_ = col * vec3(1.0, 0.86, 0.66) * 0.34;
    }
  } else if (kind < 5.5) {
    rough = 0.42 + 0.2 * smudge.g;
    col *= 0.85 + 0.3 * smudge.r;
  } else {
    // rubber grips, ribbed
    rough = 0.72;
    col *= 0.8 + 0.3 * fine;
  }
  float shade = sunlit(vP, g);
  float nv = max(dot(nn, v), 1e-3), nl = max(dot(nn, uSun), 0.0);
  float open_ = pow(vOpen, 0.6);
  vec3 amb = outside(normalize(nn + 0.35 * uUp + vec3(0.0, 0.15, -0.25)), 1.0) * open_ * (0.62 + 0.38 * nn.y);
  amb = mix(amb, vec3(dot(amb, vec3(0.3, 0.59, 0.11))) * vec3(1.08, 1.0, 0.92), 0.55) * 2.5; // the cabin's own paint takes the blue out
  // light that comes back from the floor, the walls and your own clothes
  amb += (uSunColor * vec3(0.24, 0.215, 0.18) + dot(outside(uUp, 1.0), vec3(0.33)) * 0.34) * (0.35 + 0.65 * open_);
  // the glow of the screens on what is round them
  vec3 near = vec3(0.0);
  for (int i = 0; i < 3; i++) {
    vec3 to = vec3(float(i - 1) * 0.31, -0.39, -0.72) - vP;
    float d2 = dot(to, to);
    near += uGlow * (0.014 / (d2 + 0.03)) * max(dot(nn, to) / sqrt(d2) * 0.8 + 0.2, 0.0);
  }
  // a dim lamp behind your shoulder, so that it's never pitch dark
  vec3 lamp = vec3(0.3, 0.25, 0.2) - vP;
  near += vec3(1.0, 0.52, 0.28) * 0.085 * max(dot(nn, normalize(lamp)), 0.0) / (0.35 + dot(lamp, lamp));
  near += uAlarm.rgb * uAlarm.a * (0.3 + 0.7 * max(dot(nn, normalize(vec3(0.2, 0.9, -0.3))), 0.0));
  vec3 f0 = mix(vec3(0.04), col, metal);
  vec3 f = f0 + (max(vec3(1.0 - rough), f0) - f0) * pow(1.0 - nv, 5.0);
  vec3 h = normalize(uSun + v), r = reflect(-v, nn);
  float a2 = sq(rough * rough), nh = max(dot(nn, h), 0.0);
  float spot = a2 / (PI * sq(nh * nh * (a2 - 1.0) + 1.0)) * nl;
  vec3 c = col * (1.0 - metal) * (uSunColor * nl * shade + amb + near);
  // only what comes in through the glass can shine on things
  float in_ = open_ * smoothstep(-0.15, 0.35, r.y);
  c += f * (outside(r, rough) * in_ + near * 0.7 + uSunColor * min(spot, 4.0) * shade);
  c += glow_;
  gl_FragColor = vec4(1.0 - exp(-1.25 * c), 1.0);
}
`;

export const PANE_V = /* glsl */ `
varying vec3 vP, vN;
void main() {
  vP = position;
  vN = normal;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
/** The glass: what is in the cabin mirrors in it, the sun shows its scratches, rain runs over it and hits crack it. */
export const PANE_F = /* glsl */ `
precision highp sampler3D;
${AROUND}
uniform sampler3D uNoise;
uniform vec3 uRain;     // how much, how fast it runs back, how far it has run
uniform vec4 uCrack[3]; // direction in which it was hit, how badly
varying vec3 vP, vN;
float h1(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
vec2 h2(vec2 p) { return vec2(h1(p), h1(p + 17.3)); }
// drops in cells; gives how the surface leans, and how much water there is
vec3 drops(vec2 q, float many, float long_) {
  vec2 c = floor(q), f = fract(q) - 0.5;
  vec2 r = h2(c);
  vec2 d = f - (r - 0.5) * 0.55;
  d.y /= long_;
  float size = 0.07 + 0.2 * sq(h1(c + 3.1));
  float in_ = 1.0 - smoothstep(size * 0.75, size, length(d));
  return vec3(d / size, 1.0) * in_ * step(h1(c + 7.7), many);
}
void main() {
  vec3 look = normalize(vP), nn = -normalize(vN);
  vec3 r = reflect(look, nn);
  float nv = max(dot(-look, nn), 0.02);
  float f = 0.035 + 0.965 * pow(1.0 - nv, 5.0);
  vec3 c = vec3(0.0);
  float a = 0.0;
  // the lit screens, upside down in the lower part of the glass
  float t = (-0.78 - vP.z) / min(r.z * -1.0, -1e-3) * -1.0;
  vec3 hit = vP + r * max(t, 0.0);
  vec2 s = vec2(hit.x / 0.345, (hit.y + 0.398) / 0.086);
  float on = step(0.0, t) * (1.0 - smoothstep(0.96, 1.0, abs(s.y)));
  if (on > 0.0 && abs(hit.x) < 0.42) {
    float side = abs(hit.x) < 0.172 ? 0.0 : sign(hit.x);
    vec2 at = side == 0.0 ? vec2(0.5 + 0.25 * hit.x / 0.172, 0.5 + 0.5 * s.y) : vec2((side < 0.0 ? 0.125 : 0.875) + 0.125 * (hit.x - side * 0.318) / 0.088, 0.5 + 0.5 * s.y);
    c += (texture2D(uScreen, at, 3.0).rgb + uGlow * 0.03) * f * 1.6 * step(abs(hit.x), 0.405) * step(0.012, abs(abs(hit.x) - 0.2));
  }
  // a breath of the cabin's own light
  c += uGlow * 0.004 * (1.0 - smoothstep(-0.2, 0.35, look.y));
  // dust and fine scratches show toward the sun
  float mu = max(dot(look, uSun), 0.0);
  vec3 dirt = texture(uNoise, vP * 2.3).rgb;
  float speck = smoothstep(0.66, 0.8, texture(uNoise, vP * 21.0).g);
  vec2 away = vec2(dot(look, normalize(cross(uSun, vec3(0.02, 1.0, 0.03)))), dot(look, normalize(cross(uSun, vec3(1.0, 0.02, 0.03)))));
  float ang = atan(away.y, away.x), rad = length(away);
  float hair = pow(0.5 + 0.5 * sin(ang * 61.0 + dirt.r * 9.0) * sin(ang * 23.0 + 1.3), 9.0) * smoothstep(0.02, 0.1, rad);
  float veil = 0.045 * pow(mu, 9.0) * (0.4 + dirt.g) + 0.1 * pow(mu, 60.0) * (0.5 + 1.6 * hair) + 0.11 * speck * pow(mu, 14.0);
  c += uSunColor * veil * 0.55;
  c += f * outside(r, 0.3) * 0.12 * smoothstep(0.0, 0.5, vP.y + 0.24);
  // rain: small beads that sit, and streaks that run back over you
  if (uRain.x > 0.01) {
    float turn = atan(vP.x, -vP.z), rise = (vP.y + 0.235) * 1.2;
    vec2 q = vec2(turn, rise);
    vec3 w = drops(q * vec2(34.0, 42.0) + vec2(0.0, 0.0), uRain.x * 0.5 * (1.0 - 0.5 * uRain.y), 1.0);
    float lane = floor(q.x * 19.0);
    float speed = 0.6 + 0.8 * h1(vec2(lane, 2.0));
    vec3 run = drops(vec2(q.x * 19.0 + 0.16 * sin(q.y * 21.0 + lane), q.y * 3.2 - uRain.z * speed), uRain.x * 0.75, 1.0 + 1.6 * uRain.y);
    // the trail is thin at its end
    w = mix(w, run, run.z);
    // each drop shows the sky upside down: bright below, dark above, with a glint
    vec3 sky = mix(outside(normalize(look + vec3(0.0, 0.5, 0.0)), 0.4), outside(normalize(look - vec3(0.0, 0.45, 0.0)), 0.4), smoothstep(-0.6, 0.6, w.y));
    float edge = smoothstep(0.55, 1.0, length(w.xy));
    c = mix(c, sky * (0.95 - 0.55 * edge) + uSunColor * 0.25 * (1.0 - smoothstep(0.1, 0.35, length(w.xy - vec2(-0.3, 0.45)))), w.z * 0.6);
    a = max(a, w.z * 0.6);
  }
  for (int i = 0; i < 3; i++) {
    vec4 k = uCrack[i];
    if (k.w < 0.01) continue;
    vec3 x_ = normalize(cross(k.xyz, vec3(0.0, 1.0, 0.1))), y_ = cross(x_, k.xyz);
    vec2 q = vec2(dot(look, x_), dot(look, y_));
    float d = length(q) / (0.34 * k.w), an = atan(q.y, q.x) + 0.35 * (texture(uNoise, vec3(q * 2.2, float(i) * 0.31)).r - 0.5) * 4.0 * min(d, 1.0);
    if (d > 1.0 || dot(look, k.xyz) < 0.0) continue;
    float px = fwidth(length(q)) * 1.2;
    float n_ = 13.0, sector = floor(an / 6.2832 * n_), fr = fract(an / 6.2832 * n_) - 0.5;
    float reach = 0.35 + 0.65 * h1(vec2(sector, float(i)));
    float ray = (1.0 - smoothstep(0.0007, 0.0007 + px, abs(fr) * 6.2832 / n_ * length(q))) * step(d, reach);
    float rings = 0.0;
    for (int j = 1; j < 4; j++) {
      float at = float(j) * 0.13 * (0.8 + 0.5 * h1(vec2(sector, float(j))));
      rings += (1.0 - smoothstep(0.0006, 0.0006 + px, abs(d - at) * 0.34 * k.w)) * step(0.42, h1(vec2(sector + 9.0, float(j * 3 + i))));
    }
    float white = 1.0 - smoothstep(0.0, 0.07, d);
    float all = clamp(ray + rings + white * (0.5 + 0.5 * dirt.r), 0.0, 1.0) * (1.0 - 0.6 * d);
    vec3 lit = outside(r, 0.5) * 0.5 + uSunColor * (0.1 + 0.5 * pow(mu, 6.0)) + uGlow * 0.03 + 0.03;
    c += lit * all;
    a = max(a, all * 0.45);
  }
  c += uAlarm.rgb * uAlarm.a * 0.05 * (0.3 + f);
  gl_FragColor = vec4(1.0 - exp(-1.25 * c), a);
}
`;
