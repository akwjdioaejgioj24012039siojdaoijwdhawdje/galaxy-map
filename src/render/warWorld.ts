import { LOGDEPTH_FRAG_HEAD, NOISE_GLSL, type PlanetLook } from './planetMaterial';

/** The look of the one planet that lets nobody land: a worn-out continent in four parts that are at war. Each part has
 *  lights of its own colour; the fronts between them burn, and big lights crawl over the land. */

/** the colours of the four parts, 0..1 */
const REGIONS: [number, number, number][] = [
  [0.95, 0.78, 0.42], // cold gold
  [0.62, 0.9, 0.55], // sickly pale green
  [0.34, 0.12, 0.52], // purple-black
  [0.85, 0.2, 0.12], // ash red
];
const vec = (c: readonly number[]): string => `vec3(${c.map((x) => x.toFixed(3)).join(', ')})`;

export const WAR_LOOK: Partial<PlanetLook> = {
  mode: 0, palette: [[0.09, 0.08, 0.08], [0.16, 0.14, 0.13], [0.22, 0.19, 0.17], [0.3, 0.26, 0.24]], seaLevel: -9, clouds: 0.34, cloudColor: [0.17, 0.14, 0.14],
  atmosphere: [0.75, 0.24, 0.16], atmStrength: 0.55, rings: null, tilt: 0.16,
};

// a function, as it needs pieces of the file that needs this one
export const warFrag = (): string => /* glsl */ `
${LOGDEPTH_FRAG_HEAD}
uniform vec3 uLightDir;
uniform vec3 uLightColor;
uniform float uTime;
uniform vec3 uSeedOff;
uniform float uDetail;
varying vec3 vObj;
varying vec3 vNormalW;
varying vec3 vPosW;
${NOISE_GLSL}
const vec3 MID = vec3(0.0, 0.12, 0.993);
vec3 seat(int i) { // the middle of each part
  return normalize(i == 0 ? vec3(-0.62, 0.5, 0.75) : i == 1 ? vec3(0.66, 0.56, 0.7) : i == 2 ? vec3(0.58, -0.42, 0.8) : vec3(-0.56, -0.4, 0.82));
}
vec3 tone(int i) { return i == 0 ? ${vec(REGIONS[0])} : i == 1 ? ${vec(REGIONS[1])} : i == 2 ? ${vec(REGIONS[2])} : ${vec(REGIONS[3])}; }
// a light that moves: bright in the middle, with a tail behind it
float runner(vec3 o, vec3 at, vec3 way, float wide, float tail) {
  vec3 d = o - at;
  float along = dot(d, way);
  float off = length(d - way * along);
  float head = exp(-dot(d, d) / sq(wide));
  return head * 2.0 + exp(-off / (wide * 0.35)) * smoothstep(-tail, 0.0, along) * step(along, 0.0) * 0.45;
}
void main() {
  vec3 o = normalize(vObj);
  vec3 N = normalize(vNormalW);
  vec3 L = normalize(uLightDir);
  vec3 V = normalize(cameraPosition - vPosW);
  float ndl = dot(N, L);
  float px = length(fwidth(o));
  vec3 w = o + 0.13 * vec3(snoise(o * 2.3 + 3.0), snoise(o * 2.3 + 11.0), snoise(o * 2.3 + 23.0)) + 0.03 * vec3(snoise(o * 9.0), snoise(o * 9.0 + 5.0), snoise(o * 9.0 + 9.0));
  float shore = dot(w, MID) - 0.22 + 0.2 * fbm(o * 2.2 + 4.0, 5);
  float land = smoothstep(-0.006, 0.01, shore);

  // whose land it is, and how far the next front is
  float best = -2.0, second = -2.0;
  int who = 0;
  for (int i = 0; i < 4; i++) {
    float d = dot(w, seat(i));
    if (d > best) { second = best; best = d; who = i; }
    else if (d > second) second = d;
  }
  float front = best - second;
  vec3 hue = tone(who);

  // worn-out ground, full of old craters
  float rough = fbm(o * 7.0 + 2.0, 6);
  float fine = uDetail > 0.5 ? fbm(o * 46.0, 4) : 0.0;
  float ridge = ridged(o * 4.5 + 8.0, 5);
  float pits = craterField(o * 26.0) + 0.6 * craterField(o * 61.0 + 9.0);
  vec3 ground = mix(vec3(0.075, 0.066, 0.06), vec3(0.24, 0.2, 0.17), clamp(0.5 + 0.55 * rough + 0.25 * fine, 0.0, 1.0));
  ground *= 0.55 + 0.75 * ridge;
  ground = mix(ground, ground * (0.35 + 1.9 * hue), 0.55);
  float torn = 1.0 - smoothstep(0.0, 0.16, front);
  ground *= 1.0 + pits * (0.25 + 0.5 * torn);
  ground = mix(ground, vec3(0.03, 0.026, 0.025), 0.75 * torn * smoothstep(-0.3, 0.5, rough + 0.4));
  vec3 sea = mix(vec3(0.012, 0.016, 0.02), vec3(0.04, 0.036, 0.03), smoothstep(-0.1, 0.0, shore));
  vec3 base = mix(sea, ground, land);
  vec3 H = normalize(L + V);
  float day = clamp(ndl, 0.0, 1.0);
  vec3 lit = base * uLightColor * (1.5 * day + 0.014);
  lit += uLightColor * (1.0 - land) * 0.16 * pow(max(dot(N, H), 0.0), 40.0) * smoothstep(0.0, 0.1, ndl);

  float late = 1.0 - 0.72 * smoothstep(-0.1, 0.35, ndl);
  vec3 emis = vec3(0.0);
  if (land > 0.01) {
    // lights of each part: rays from its middle, rings, thin veins, scattered furnaces
    vec3 s = seat(who);
    vec3 e = normalize(cross(vec3(0.0, 1.0, 0.0), s));
    vec2 q = vec2(dot(o, e), dot(o, cross(s, e)));
    float r = length(q);
    float patches = smoothstep(0.05, 0.6, snoise(o * 5.0 + 31.0) + 0.35 * snoise(o * 17.0));
    float net = pow(1.0 - abs(snoise(w * 15.0 + 4.0)), 10.0) + 0.5 * pow(1.0 - abs(snoise(w * 34.0)), 10.0);
    float mine = 0.0;
    if (who == 0) mine = pow(abs(cos(atan(q.y, q.x) * 6.0)), 60.0 * (0.3 + r)) * smoothstep(0.02, 0.08, r) * 0.55 + 0.5 * net;
    else if (who == 1) mine = pow(0.5 + 0.5 * cos(r * 95.0 + 1.6 * snoise(o * 6.0)), 14.0) * 0.5 + 0.4 * net;
    else if (who == 2) mine = pow(1.0 - abs(snoise(w * 8.0 + 40.0)), 16.0) * 1.3 + 0.35 * net;
    else mine = smoothstep(0.55, 0.9, snoise(o * 21.0)) * 1.1 + 0.4 * net;
    float seatOf = exp(-sq(r / 0.05)) * 1.6 + exp(-sq(r / 0.15)) * 0.35;
    float grain = 0.5 + 0.5 * snoise(o * 150.0);
    emis += hue * (mine * (0.22 + 0.9 * patches) * (0.35 + grain) + seatOf) * late * smoothstep(0.02, 0.09, front) * 0.95;

    // the fronts burn
    float line = exp(-front / 0.012) + 0.35 * exp(-front / 0.045);
    float fire = smoothstep(0.1, 0.75, 0.5 + 0.5 * snoise(vec3(o * 30.0) + vec3(0.0, uTime * 0.12, 0.0)) * snoise(o * 11.0 + uTime * 0.03) + 0.35 * snoise(o * 75.0 - uTime * 0.2));
    emis += vec3(1.5, 0.42, 0.07) * line * fire * (0.45 + 0.55 * late) * 1.15;
    // guns and bombs: each spot goes off once in a while
    vec3 cell = o * 44.0;
    vec3 h = hash33(floor(cell));
    float beat = fract(uTime * (0.12 + 0.3 * h.y) + h.x * 7.0);
    float bang = exp(-beat * 26.0) * step(h.z, 0.55 * exp(-front / 0.07));
    emis += vec3(1.5, 1.25, 0.95) * bang * exp(-sq(length(fract(cell) - 0.5) / 0.28)) * 2.4;
  }

  // fortresses that crawl toward the fronts and back, and quicker craft between them
  for (int i = 0; i < 8; i++) {
    int k = i - (i / 4) * 4;
    int n = k + 1 - ((k + 1) / 4) * 4;
    float f = float(i);
    float swing = uTime * (0.016 + 0.004 * f) + f * 2.1;
    float t = (i < 4 ? 0.28 : 0.4) + 0.13 * sin(swing);
    vec3 a = seat(k), b = i < 4 ? seat(n) : MID;
    vec3 at = normalize(mix(a, b, t));
    vec3 way = normalize((b - a) * (cos(swing) > 0.0 ? 1.0 : -1.0));
    emis += tone(k) * runner(o, at, way, max(0.011, px * 1.2), 0.07) * 1.1 + vec3(0.9) * exp(-dot(o - at, o - at) / sq(max(0.0045, px))) * 1.2;
  }
  for (int i = 0; i < 5; i++) {
    float f = float(i);
    float t = uTime * (0.05 + 0.011 * f) + f * 0.37;
    vec3 h = hash33(vec3(floor(t), f * 3.7, 2.0));
    int a = int(h.x * 3.99);
    int b = int(mod(float(a) + 1.0 + floor(h.y * 2.99), 4.0));
    vec3 from = seat(a), to = seat(b);
    vec3 at = normalize(mix(from, to, fract(t)));
    emis += mix(tone(a), vec3(1.0), 0.45) * runner(o, at, normalize(to - from), max(0.0035, px * 0.9), 0.09) * 0.9 * sin(3.1416 * fract(t));
  }
  // thick, dirty air toward the edge
  float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0);
  vec3 outc = mix(lit + emis, vec3(0.22, 0.07, 0.05) * uLightColor * (0.1 + day), 0.5 * rim);
  gl_FragColor = vec4(min(outc, vec3(1.0)), 1.0);
  #include <logdepthbuf_fragment>
}
`;
