import { AdditiveBlending, BackSide, GLSL3, Group, Mesh, Quaternion, Scene, ShaderMaterial, SphereGeometry, Vector2, Vector3, Vector4 } from 'three';
import { ageAt, agoText, along, DOOM, DOOM_LONG, doomText, HIT, iceReach, ICE_AGES, layersAt, placeAt, plantsAt, secondOf, SECONDS } from '../../core/ages';
import tracks from '../../data/ages.json';
import { FIRST_ICE, REACH, type AgeMaps } from '../../data/ages';
import { el } from '../../ui/plain';
import { noiseVolumeSmooth } from '../noiseTexture';
import type { MakeShow, ShowStage } from '../showView';
import { solarMap } from '../solarMaps';
import { ease, Tags } from './parts';

const TRACKS = tracks as Record<string, number[]>;
const NAMES = ['North America', 'South America', 'Africa', 'India', 'Antarctica', 'Australia', 'Siberia', 'Europe', 'China', 'Arabia', 'Greenland'];
const CITIES = Object.keys(TRACKS).filter((n) => !n.startsWith('_') && !NAMES.includes(n) && n !== 'Madagascar').sort((a, b) => a.localeCompare(b));

const STAGES: [number, string, string][] = [
  [540, 'Life in the sea', 'The Cambrian. The oceans fill up with animals that have shells, legs and eyes. On land there’s nothing but rock, sand and wind.'],
  [450, 'The first great dying', 'The huge southern continent drifts over the South Pole and grows an ice cap. The sea sinks, and about 85 in 100 kinds of sea animals die out.'],
  [420, 'The land turns green', 'Small plants creep out of the water and up the rivers. Within 60 million years there are forests, and the first four-legged animals walk in them.'],
  [335, 'Coal forests', 'Steaming swamps along the equator, dragonflies as wide as a crow. The dead trees will become the coal we burn. In the south lies ice again.'],
  [290, 'Pangaea', 'All the big continents have crashed into one. You could walk from the South Pole almost to the North Pole. Its middle is a giant desert.'],
  [253.5, 'The Great Dying', 'In Siberia the ground splits open and pours out lava for about a million years. The air heats up, the sea turns sour. About 9 in 10 kinds of sea animals are gone.'],
  [249, 'A slow comeback', 'The swamp forests are gone, so for about ten million years no new coal forms anywhere. Life needs millions of years to fill the gaps.'],
  [233, 'The first dinosaurs', 'They start small, in the south of Pangaea. For a long time other reptiles are the ones in charge.'],
  [190, 'Pangaea breaks up', 'A crack opens between North America and Africa and the sea runs in. That’s the beginning of the Atlantic. It still grows a few centimetres a year.'],
  [122, 'India sets off', 'It has torn itself from Africa, Antarctica and Australia and heads north, in the end faster than almost any other continent we know of.'],
  [98, 'A hothouse', 'There’s no ice at the poles, and the sea stands so high that it floods the middle of North America. Flowers are new.'],
  [66, 'The asteroid', 'About 10 km across, and some 20 km a second. It hits the sea where Mexico is today.'],
  [64, 'The mammals’ turn', 'Three in four kinds of plants and animals are gone. Of the dinosaurs, only birds are left. In the empty forests, small furry animals take over.'],
  [48, 'India crashes into Asia', 'The ground between them crumples up into the Himalayas. They’re still growing.'],
  [34, 'Antarctica freezes', 'It has drifted apart from Australia and South America. Cold water now runs all the way round it, and ice buries its forests.'],
  [0.08, 'The last ice age', 'Ice sheets grow and shrink over North America and Europe, up to 4 km thick. People are already on their way out of Africa.'],
  [0.026, 'As cold as it got', 'So much water is locked up in ice that the sea stands about 130 m lower. You can walk from Asia to Alaska and from France to England.'],
  [0.0125, 'The ice melts', 'The sea rises and cuts off the islands. Soon people start to farm.'],
  [0.0004, 'Where we are now', 'This is only one moment. The continents are moving now, about as fast as your fingernails grow.'],
];
/** What the middle of the picture shows: [age, longitude] and [age, latitude]. */
const FACING: [number, number][] = [[0, 15], [0.008, -20], [0.03, -70], [0.08, -70], [1, 60], [20, 78], [34, 60], [50, 72], [62, 20], [66.5, -72], [74, -60], [100, 10], [150, 10], [200, 15], [248, 55], [256, 55], [275, 10], [330, 5], [400, -25], [450, -20], [480, -75], [540, -75]];
const LEVEL: [number, number][] = [[0, 15], [0.015, 42], [0.08, 42], [1, 10], [22, 5], [30, -48], [38, -48], [50, 8], [62, 12], [67, 16], [80, 20], [100, 15], [130, -15], [200, 8], [246, 36], [256, 36], [275, 0], [320, -15], [400, -12], [425, -20], [438, -48], [452, -48], [475, -20], [540, -22]];
const JUMPS: [string, number][] = [['Pangaea', secondOf(285)], ['Dinosaurs', secondOf(232)], ['Asteroid', DOOM - 1], ['Ice age', secondOf(0.026)], ['Today', SECONDS - 5]];

const rad = Math.PI / 180;
/** From latitude and longitude to where it is on the ball. */
const onBall = (lat: number, lon: number, out: Vector3): Vector3 => out.set(Math.cos(lat * rad) * Math.cos(lon * rad), Math.sin(lat * rad), -Math.cos(lat * rad) * Math.sin(lon * rad));

const V = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
out vec3 vO;
out vec3 vN;
out vec3 vP;
void main() {
  vO = position;
  vN = mat3(modelMatrix) * normalize(position);
  vec4 w = modelMatrix * vec4(position, 1.0);
  vP = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
  #include <logdepthbuf_vertex>
}`;

const GROUND = /* glsl */ `
precision highp sampler2DArray;
precision highp sampler3D;
#include <common>
#include <logdepthbuf_pars_fragment>
uniform sampler2DArray uLand;
uniform sampler2DArray uMoves;
uniform sampler3D uNoise;
uniform sampler2D uToday;
uniform sampler2D uSky;    // red: clouds, blue: lights of cities
uniform vec3 uLayers;      // the two maps, and how much of the second
uniform float uMove;       // which picture of the moves; below zero: none
uniform vec2 uIceLayers;
uniform float uIceMap;     // how much of the ice comes from the maps
uniform vec2 uReach;       // sine of the latitude where the ice begins, north and south
uniform float uPlants;
uniform float uReal;       // how much of today's picture
uniform float uTime;
uniform vec3 uSun;
uniform vec3 uSunIn;     // the same, as seen from the turning ball
uniform vec3 uHitAt;
uniform vec4 uHit;         // how far the ring of fire has got, its strength, fires, soot
uniform vec4 uLava;        // where it pours out, and how much
in vec3 vO;
in vec3 vN;
in vec3 vP;
out vec4 outColor;
float sq(float x) { return x * x; }
vec2 spot(vec3 o) { return vec2(atan(-o.z, o.x) / 6.2831853 + 0.5, asin(clamp(o.y, -1.0, 1.0)) / 3.1415927 + 0.5); }
vec4 cloudy(vec3 p, float lod) { return textureLod(uNoise, p, lod); }
float gLod;
/** how high the ground is, 0 at the shore, 1 the highest mountain, -1 the deepest sea; fine shapes that the maps don't have are made up */
float stored(vec2 uv, float layer, float lod) {
  if (lod > 0.0) return textureLod(uLand, vec3(uv, layer), lod).r;
  // close up, in curves and not in squares
  vec2 size = vec2(720.0, 360.0), p = uv * size - 0.5, f = fract(p);
  p -= f;
  vec2 f2 = f * f, f3 = f2 * f;
  vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0, w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0, w3 = f3 / 6.0, w2 = 1.0 - w0 - w1 - w3;
  vec2 g = w0 + w1, a = (p + w1 / g - 0.5) / size, b = (p + 1.5 + w3 / (w2 + w3)) / size;
  return g.y * (g.x * textureLod(uLand, vec3(a, layer), 0.0).r + (1.0 - g.x) * textureLod(uLand, vec3(b.x, a.y, layer), 0.0).r)
    + (1.0 - g.y) * (g.x * textureLod(uLand, vec3(a.x, b.y, layer), 0.0).r + (1.0 - g.x) * textureLod(uLand, vec3(b, layer), 0.0).r);
}
float raised(vec3 o, float layer, float lod) {
  float s = (stored(spot(o), layer, lod) * 255.0 - 127.5) / 127.0;
  float near = exp(-sq(s / 0.2));
  vec4 a = cloudy(o * 3.1, gLod - 1.0), b = cloudy(o * 11.0 + 0.37, gLod + 0.8);
  vec4 c = cloudy(o * 43.0 + 0.71, gLod + 2.8);
  s += ((a.r - 0.5) * 0.10 + (b.r - 0.5) * 0.06 + (c.r - 0.5) * 0.03) * near;
  return s + ((b.g - 0.42) * 0.22 + (c.g - 0.42) * 0.07) * smoothstep(0.16, 0.5, s) + (c.g - 0.42) * 0.035 * smoothstep(0.02, 0.1, s);
}
vec3 gMove;
float ground(vec3 o, float lod) {
  float a = raised(normalize(o - gMove * uLayers.z), uLayers.x, lod);
  float b = raised(normalize(o + gMove * (1.0 - uLayers.z)), uLayers.y, lod);
  return mix(a, b, uLayers.z);
}
void main() {
  #include <logdepthbuf_fragment>
  vec3 o = normalize(vO);
  vec2 uv = spot(o);
  float px = length(fwidth(vO));
  float lod = max(0.0, log2(px * 720.0 / 6.2831853));
  gLod = max(0.0, log2(px * 64.0 * 3.1));
  gMove = vec3(0.0);
  if (uMove >= 0.0) {
    vec3 m = (texture(uMoves, vec3(uv, uMove)).rgb * 255.0 - 128.0) / 126.0 * ${REACH.toFixed(3)};
    gMove = vec3(m.x, m.z, -m.y);
  }
  vec3 N = normalize(vN), L = normalize(uSun), E = normalize(cameraPosition - vP);
  // east and north on the ball
  vec3 east = normalize(vec3(-o.z, 0.0, o.x) + vec3(1e-5, 0.0, 0.0)), north = cross(east, o) * sign(cross(east, o).y + 1e-9);
  float e = max(px * 1.2, 0.0035);
  float h = ground(o, lod);
  float hx = ground(normalize(o + east * e), lod), hy = ground(normalize(o + north * e), lod);
  // steps as the eye would see them: high ground counts more
  float up = max(h, 0.0), ux = max(hx, 0.0), uy = max(hy, 0.0);
  vec2 slope = vec2(ux * (0.35 + ux) - up * (0.35 + up), uy * (0.35 + uy) - up * (0.35 + up)) / e;
  vec2 under = vec2(hx - h, hy - h) / e;
  vec4 n1 = cloudy(o * 2.3 + 0.11, gLod), n2 = cloudy(o * 7.7, gLod + 1.5), n3 = cloudy(o * 29.0, gLod + 3.3);
  float rough = n2.r - 0.5 + 0.5 * (n3.r - 0.5);
  float lat = abs(o.y);
  float deg = asin(lat) * 57.29578;
  float metres = 6500.0 * up * up;

  // ice: from the maps of the last ice age, or round the poles
  float cover = mix(textureLod(uLand, vec3(uv, uIceLayers.x), lod).r, textureLod(uLand, vec3(uv, uIceLayers.y), lod).r, uLayers.z);
  float edge = (n1.r - 0.5) * 0.14 + rough * 0.05;
  float cap = smoothstep(0.0, 0.05, (o.y > 0.0 ? o.y - uReach.x : -o.y - uReach.y) + edge);
  float ice = mix(cap * smoothstep(-0.02, 0.03, h), smoothstep(0.05, 0.16, cover + rough * 0.08), uIceMap);
  float pack = mix(cap, smoothstep(0.88, 0.95, lat + edge * 0.5), uIceMap) * smoothstep(0.03, -0.02, h) * smoothstep(0.35, 0.6, n2.g + 0.35);
  float snow = smoothstep(0.0, 900.0, metres - (5200.0 - 4700.0 * smoothstep(20.0, 72.0, deg) + 1400.0 * (n2.r - 0.5)));
  float coldest = clamp(max(1.0 - uReach.x, 1.0 - uReach.y) * 30.0, 0.0, 1.0);

  // what grows where
  float inland = smoothstep(-0.25, 0.25, mix(textureLod(uLand, vec3(uv, uLayers.x), 5.0).r, textureLod(uLand, vec3(uv, uLayers.y), 5.0).r, uLayers.z) * 2.0 - 1.0);
  float wet = 0.95 * exp(-sq(deg / 13.0)) + 1.0 * smoothstep(30.0, 46.0, deg) + 0.9 * (n1.b - 0.5) + 0.42 * (1.0 - inland) - 0.27 * inland;
  float grow = smoothstep(0.12, 0.62, wet) * uPlants * (1.0 - 0.6 * uHit.w);
  vec3 stone = mix(vec3(0.34, 0.235, 0.165), vec3(0.46, 0.34, 0.235), n1.r + rough);
  stone = mix(stone, vec3(0.27, 0.235, 0.215), smoothstep(0.35, 0.75, n2.b) * 0.7);
  vec3 sand = mix(vec3(0.43, 0.275, 0.16), vec3(0.54, 0.41, 0.27), smoothstep(0.25, 0.75, n1.g + 0.6 * rough));
  sand = mix(sand, vec3(0.37, 0.19, 0.11), smoothstep(0.45, 0.8, 0.5 * n2.b + 0.5 * n3.b) * 0.5);
  vec3 bare = mix(stone, sand, smoothstep(0.45, 0.05, wet) * (0.35 + 0.5 * uPlants));
  vec3 leaf = mix(vec3(0.062, 0.125, 0.042), vec3(0.10, 0.165, 0.065), n2.b);
  leaf = mix(leaf, vec3(0.20, 0.215, 0.10), smoothstep(0.75, 0.35, wet) * 0.8);
  leaf = mix(leaf, vec3(0.085, 0.12, 0.07), smoothstep(46.0, 58.0, deg) * 0.8);
  leaf = mix(leaf, vec3(0.25, 0.225, 0.16), smoothstep(60.0, 74.0, deg) * coldest);
  vec3 land = mix(bare, leaf, grow);
  land = mix(land, mix(vec3(0.30, 0.25, 0.20), vec3(0.36, 0.33, 0.30), n3.r), smoothstep(1600.0, 3600.0, metres) * 0.75);
  // the first plants keep to the water
  vec4 n5 = cloudy(o * 97.0, gLod + 5.0);
  land *= (0.9 + 0.5 * rough) * (0.72 + 0.28 * (n3.g + n5.g)) * (0.86 + 0.28 * n5.r);
  land = mix(land, vec3(0.56, 0.60, 0.64), snow);

  // the sea: pale over the shelves, dark over the deep
  float deep = smoothstep(0.0, 0.62, -h);
  vec3 sea = mix(vec3(0.045, 0.165, 0.20), vec3(0.008, 0.028, 0.078), sqrt(deep));
  sea = mix(sea, vec3(0.10, 0.34, 0.35), smoothstep(-0.13, -0.01, h) * smoothstep(42.0, 18.0, deg) * 0.75);
  sea *= 1.0 + clamp(dot(under, vec2(-0.6, 0.5)), -1.0, 1.0) * 0.35;
  float shore = smoothstep(-0.006, 0.006, h);
  vec3 col = mix(sea, land, shore);
  float frozen = max(ice, pack * 0.9);
  col = mix(col, mix(vec3(0.46, 0.53, 0.60), vec3(0.58, 0.62, 0.66), n2.r), frozen);
  float water = (1.0 - shore) * (1.0 - frozen);
  slope *= 1.0 - 0.3 * ice;
  if (uReal > 0.0) {
    vec3 now = textureGrad(uToday, uv, dFdx(o.xy) * 0.2, dFdy(o.xy) * 0.2).rgb;
    float dull = dot(now, vec3(0.3, 0.5, 0.2));
    now = mix(vec3(dull), now, 0.8) * mix(0.42, 0.82, smoothstep(-0.05, 0.12, now.r - now.b + 0.12 + dull * 0.3));
    col = mix(col, now, uReal);
    slope *= 1.0 - 0.6 * uReal;
  }

  // light
  float ndl0 = dot(N, L);
  float tilt = dot(vec2(dot(uSunIn, east), dot(uSunIn, north)), -slope) * 0.035;
  float day = smoothstep(-0.12, 0.2, ndl0);
  float sun = clamp(ndl0 + clamp(tilt, -0.55, 0.55) * day, 0.0, 1.2);
  vec3 lightCol = mix(vec3(1.0, 0.62, 0.38), vec3(1.0, 0.975, 0.93), smoothstep(0.0, 0.3, ndl0));
  vec3 lit = col * (lightCol * sun * mix(1.7, 1.25, uReal) + vec3(0.018, 0.022, 0.032));
  vec3 H = normalize(L + E);
  float shine = pow(max(dot(N, H), 0.0), 160.0) * 0.34 + pow(max(dot(N, H), 0.0), 18.0) * 0.035;
  lit += lightCol * shine * water * day;

  // clouds: today's, drifting over every age
  float drift = uTime * 0.0011;
  // in the picture the clouds off Chile end along today's coast: for the old Earth they are stirred
  vec4 stir = cloudy(o * 0.8 + 0.3, 1.0);
  vec2 cu = vec2(uv.x + drift, uv.y) + (vec2(stir.r, stir.b) - 0.5) * 0.08 * (1.0 - uReal);
  float cl = textureGrad(uSky, cu, dFdx(o.xy) * 0.2, dFdy(o.xy) * 0.2).r;
  // the two ends of the picture don't fit together: there it melts into its mirror image
  float end = abs(fract(cu.x + 0.5) - 0.5);
  if (end < 0.03) cl = mix(cl, textureGrad(uSky, vec2(-cu.x, cu.y), dFdx(o.xy) * 0.2, dFdy(o.xy) * 0.2).r, 0.5 * smoothstep(0.03, 0.0, end));
  float shade = textureLod(uSky, cu + vec2(dot(uSunIn, east), dot(uSunIn, north)) * 0.004, 1.0).r;
  cl = smoothstep(0.12, 0.95, cl + (n2.r - 0.5) * 0.12);
  lit *= 1.0 - 0.42 * smoothstep(0.2, 0.9, shade) * day;
  vec3 white = vec3(0.90, 0.92, 0.95) * (lightCol * clamp(ndl0 + 0.08, 0.0, 1.0) * 1.15 + 0.012);

  // lava: fissures that glow, and their smoke
  vec3 glow = vec3(0.0);
  float smoke = 0.0;
  if (uLava.w > 0.0) {
    float far = distance(o, uLava.xyz);
    float field = smoothstep(0.30, 0.03, far + (n1.r - 0.5) * 0.16);
    float crack = smoothstep(0.52, 0.78, n2.g + 0.25 * (n3.g - 0.5) + 0.22 * field) * field * shore;
    lit = mix(lit, lit * 0.25, field * shore * uLava.w * 0.8);
    glow += (vec3(2.0, 0.42, 0.05) * crack + vec3(0.5, 0.09, 0.01) * field * 0.35 * shore) * uLava.w * (0.85 + 0.15 * sin(uTime * 2.0 + n2.b * 20.0));
    smoke = smoothstep(0.75, 0.1, distance(o, normalize(uLava.xyz + east * 0.16)) + (n1.b - 0.5) * 0.5) * uLava.w * 0.55;
  }

  // the asteroid: a ring of glowing dust runs round the world, fires stay behind, then it gets dark
  if (uHit.y > 0.0 || uHit.z > 0.0 || uHit.w > 0.0) {
    float way = acos(clamp(dot(o, uHitAt), -1.0, 1.0));
    float wave = way + (n1.r - 0.5) * 0.3 + rough * 0.12;
    float front = exp(-sq((wave - uHit.x) / 0.16)) * step(way, uHit.x + 0.7);
    float behind = smoothstep(uHit.x + 0.02, uHit.x - 0.5, wave) * (0.35 + 0.9 * n2.g);
    float heart = exp(-sq(way / 0.13)) + 0.25 * exp(-sq(way / 0.3));
    glow += uHit.y * (vec3(2.4, 0.95, 0.30) * front * (0.6 + 0.9 * n2.g) + vec3(1.0, 0.24, 0.04) * behind * 0.75 + vec3(3.0, 1.9, 1.0) * heart);
    vec4 n4 = cloudy(o * 61.0, gLod + 4.4);
    float burning = smoothstep(0.62, 0.84, n1.b * 0.35 + n3.g * 0.45 + n4.g * 0.35) * shore * (1.0 - ice) * smoothstep(uHit.x, uHit.x - 0.3, wave);
    glow += vec3(1.5, 0.36, 0.05) * burning * uHit.z * (0.75 + 0.25 * sin(uTime * 3.0 + 30.0 * n2.b));
    lit *= 1.0 - 0.75 * uHit.w;
  }
  vec3 c = lit + glow;
  c = mix(c, white * (1.0 - 0.55 * uHit.w), cl * 0.92 * (1.0 - 0.4 * uHit.y));
  c = mix(c, vec3(0.045, 0.036, 0.032) * (0.3 + sun * 1.4) + glow * 0.3, smoke);
  float murk = uHit.w * (0.62 + 0.5 * (n1.g - 0.4) + 0.4 * rough);
  c = mix(c, vec3(0.12, 0.085, 0.06) * (0.12 + clamp(ndl0, 0.0, 1.0)) + glow * 0.35, clamp(murk, 0.0, 0.93));
  // cities at night
  if (uReal > 0.0) c += vec3(1.0, 0.72, 0.38) * textureLod(uSky, uv, max(lod, 0.0)).b * uReal * smoothstep(0.05, -0.15, ndl0) * (1.0 - 0.7 * cl) * 0.9;

  // air
  float rim = 1.0 - clamp(dot(N, E), 0.0, 1.0);
  vec3 air = mix(vec3(0.30, 0.52, 1.0), vec3(0.55, 0.33, 0.2), clamp(uHit.w * 0.8 + uHit.y * 0.3, 0.0, 1.0));
  c = mix(c, air * (0.9 * clamp(ndl0 + 0.15, 0.0, 1.0)), clamp(0.07 + 0.75 * pow(rim, 3.2), 0.0, 0.8) * smoothstep(-0.2, 0.3, ndl0));
  c += vec3(0.6, 0.5, 0.35) * max(max(c.r, max(c.g, c.b)) - 1.0, 0.0);
  outColor = vec4(min(c, vec3(1.0)), 1.0);
}`;

const AIR = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 uSun;
uniform float uDirty;
in vec3 vO;
in vec3 vN;
in vec3 vP;
out vec4 outColor;
void main() {
  #include <logdepthbuf_fragment>
  vec3 N = normalize(vN), E = normalize(cameraPosition - vP);
  float k = smoothstep(0.0, 0.243, -dot(E, N));
  float day = smoothstep(-0.35, 0.45, dot(N, normalize(uSun)));
  outColor = vec4(mix(vec3(0.34, 0.58, 1.0), vec3(0.6, 0.33, 0.16), uDirty) * pow(max(k, 0.0), 2.2) * day * 0.85, 1.0);
}`;

/** The fireball, and the flash when it lands. */
const FIRE_V = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
uniform float uSize;
out vec2 vQ;
void main() {
  vQ = position.xy;
  vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  mv.xy += position.xy * uSize;
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}`;
const FIRE_F = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform float uShine;
in vec2 vQ;
out vec4 outColor;
void main() {
  #include <logdepthbuf_fragment>
  float r = length(vQ);
  if (r > 1.0) discard;
  float a = (exp(-r * 7.0) * 1.4 + exp(-r * r * 60.0) * 2.0) * (1.0 - r);
  outColor = vec4(mix(vec3(1.0, 0.45, 0.14), vec3(1.0, 0.95, 0.85), clamp(a, 0.0, 1.0)) * a * uShine, 1.0);
}`;

/** Names stand on land and in shallow water. */
const SHALLOW = 116;
/** 540 million years of continents, ice and one asteroid. */
export const agesShow = (maps: AgeMaps): MakeShow => (sky, renderer, camera) => {
  const scene = new Scene();
  scene.background = sky;
  scene.backgroundIntensity = 0.16;
  const today = solarMap('Earth')!;
  const sun = new Vector3(-0.62, 0.34, 0.72).normalize();
  const u = {
    uLand: { value: maps.land }, uMoves: { value: maps.moves }, uNoise: { value: noiseVolumeSmooth() }, uToday: { value: today.surface }, uSky: { value: today.cloudsWater ?? today.surface },
    uLayers: { value: new Vector3() }, uMove: { value: -1 }, uIceLayers: { value: new Vector2() }, uIceMap: { value: 0 }, uReach: { value: new Vector2(2, 2) }, uPlants: { value: 0 }, uReal: { value: 0 },
    uTime: { value: 0 }, uSun: { value: sun }, uSunIn: { value: new Vector3() }, uHitAt: { value: new Vector3(0, 0, 1) }, uHit: { value: new Vector4() }, uLava: { value: new Vector4() }, uDirty: { value: 0 },
  };
  const ball = new SphereGeometry(1, 160, 80);
  const ground = new Mesh(ball, new ShaderMaterial({ glslVersion: GLSL3, vertexShader: V, fragmentShader: GROUND, uniforms: u }));
  const air = new Mesh(ball, new ShaderMaterial({ glslVersion: GLSL3, vertexShader: V, fragmentShader: AIR, uniforms: u, side: BackSide, blending: AdditiveBlending, transparent: true, depthWrite: false }));
  air.scale.setScalar(1.03);
  const globe = new Group();
  globe.add(ground, air);
  const spark = (): Mesh<SphereGeometry, ShaderMaterial> => {
    const m = new Mesh(ball, new ShaderMaterial({ glslVersion: GLSL3, vertexShader: FIRE_V, fragmentShader: FIRE_F, uniforms: { uSize: { value: 0.1 }, uShine: { value: 0 } }, blending: AdditiveBlending, transparent: true, depthWrite: false }));
    m.frustumCulled = false;
    return m;
  };
  const trail = Array.from({ length: 18 }, spark);
  const flash = spark();
  globe.add(flash);
  scene.add(globe, ...trail);

  const bytes = maps.land.image.data as Uint8Array;
  const dry = ([la, lo]: [number, number], l: { a: number; b: number; part: number }): boolean => {
    const at = Math.min(359, Math.floor((la + 90) * 2)) * 720 + (Math.floor((lo + 180) * 2) % 720);
    return bytes[(l.part < 0.5 ? l.a : l.b) * 259_200 + at] > SHALLOW;
  };
  const tags = new Tags();
  const names = NAMES.map((n) => tags.add(n, new Vector3(), { size: 13, across: true }));
  const mine = tags.add('', new Vector3(), { ring: true, color: '#ffc65c', size: 15, show: 0 });
  tags.list.unshift(tags.list.pop()!); // it wins
  let city = '';

  // things to press
  const more = el('div');
  const jumps = el('div', 'show-jumps');
  const pick = document.createElement('select');
  pick.append(new Option('Nowhere', ''), ...CITIES.map((c) => new Option(c)));
  pick.setAttribute('aria-label', 'Follow a place');
  const where = el('p', 'show-clock');
  more.append(jumps, el('h3', '', 'Follow a place'), pick, where);
  pick.addEventListener('change', () => (city = pick.value));

  const stages: ShowStage[] = [];
  for (const [age, title, text] of STAGES) {
    if (age === 64) {
      stages.push(
        { at: DOOM + 4.4, title: 'Fire all round the world', text: 'Rock thrown up into space rains back down and heats the sky until it glows. Forests burn, and waves as high as towers hit the coasts.' },
        { at: DOOM + 8, title: 'The sun goes out', text: 'Soot and dust hide the sun for months, maybe years. Plants stop growing, and those who eat them starve. Every big dinosaur dies.' },
      );
    }
    stages.push({ at: age === 540 ? 0 : secondOf(age), title, text });
  }
  const turn = new Quaternion();
  const [p, q, face] = [new Vector3(), new Vector3(), new Vector3()];
  let [lon, lat] = [0, 0];
  let first = true;
  let before = 0;
  const show = {
    name: 'The Earth through time', seconds: SECONDS, scene, stages, from: new Vector3(0, -0.2, -1), extra: more,
    bangs: [DOOM + HIT],
    distance: () => (innerWidth < innerHeight ? 4.4 : 2.9),
    reach: [0.48, 5] as [number, number],
    clock: (t: number) => (t >= DOOM && t < DOOM + DOOM_LONG - 0.5 ? doomText(t - DOOM) : agoText(ageAt(t))),
    notes: [
      'Where the continents lay, their mountains and coasts come from the PALEOMAP maps by Christopher Scotese and Nicky Wright. The further back, the less certain they are: old sea floor is gone, so the deep sea before 200 million years ago is a guess.',
      'The ice of the last 80,000 years comes from PaleoMIST (Gowan and others). Older ice, the colours of the land, fine shapes of the coasts, lava and fires are drawn to fit what the rocks tell. The clouds are today’s.',
      'In between the maps, which are five million years apart, the land moves the way its plates did.',
    ],
    onSeek: undefined as ((t: number, play?: boolean) => void) | undefined,
    frame(t: number, time: number) {
      const dt = Math.min(0.1, Math.max(0, time - before)); // the ball also turns while the show is held
      before = time;
      const age = ageAt(t);
      const l = layersAt(age);
      u.uLayers.value.set(l.a, l.b, l.part);
      u.uMove.value = l.move;
      const k = ICE_AGES.length - 1;
      const iceFirst = FIRST_ICE - ICE_AGES.length;
      u.uIceLayers.value.set(FIRST_ICE + (l.a >= iceFirst ? l.a - iceFirst : k), FIRST_ICE + (l.b >= iceFirst ? l.b - iceFirst : k));
      u.uIceMap.value = l.ice;
      const [n, s] = iceReach(age);
      u.uReach.value.set(n > 90 ? 2 : Math.sin(n * rad), s > 90 ? 2 : Math.sin(s * rad));
      u.uReal.value = ease(1 - age / 0.004);
      u.uTime.value = time;

      // the asteroid
      const d = t >= DOOM && t < DOOM + DOOM_LONG + 6 ? t - DOOM : -1;
      const after = d - HIT;
      const at = placeAt(TRACKS._crater, 66)!;
      onBall(at[0], at[1], u.uHitAt.value);
      if (after > 0) u.uHit.value.set(after * 0.75, Math.exp(-Math.max(0, after - 1.6) / 1.5), ease(after / 1.5) * (1 - ease((after - 4) / 4)), ease((after - 2.2) / 3) * (1 - ease((after - 9) / 7)));
      else u.uHit.value.set(0, 0, 0, 0);
      u.uDirty.value = Math.min(1, u.uHit.value.w + 0.5 * u.uHit.value.y);
      flash.visible = after > 0 && after < 3;
      flash.position.copy(u.uHitAt.value).multiplyScalar(1.01);
      flash.material.uniforms.uSize.value = 0.5 + 1.5 * ease(after / 0.35);
      flash.material.uniforms.uShine.value = after > 0 ? 2.2 * Math.exp(-after * 1.7) : 0;
      u.uPlants.value = plantsAt(age) * (after > 0 ? 1 - 0.7 * ease((after - 2) / 4) * (1 - ease((after - 11) / 7)) : 1);

      // lava in Siberia, and later in India
      const [pours, source] = age > 200 ? [along([[249.5, 0], [251, 1], [252.6, 1], [254, 0]], age), TRACKS._traps] : [d > 9 ? 0 : along([[65, 0], [66, 0.7], [67, 0.7], [68.5, 0]], age), TRACKS._deccan];
      const from = placeAt(source, age);
      if (from) onBall(from[0], from[1], p);
      u.uLava.value.set(p.x, p.y, p.z, from ? pours : 0);

      // turn to what is going on, or to the place that is followed
      const home = city ? placeAt(TRACKS[city], age) : null;
      const want = home ? home[1] : along(FACING, age);
      let off = (((want - lon) % 360) + 540) % 360 - 180;
      const k2 = first ? 1 : 1 - Math.exp(-dt * 2.5);
      lon += off * k2;
      lat += ((home ? home[0] * 0.8 : along(LEVEL, age)) - lat) * k2;
      first = false;
      globe.rotation.set(lat * rad, (-90 - lon) * rad, 0);
      globe.updateMatrixWorld();
      // the sun stands behind your left shoulder, wherever you go
      q.copy(camera.position).normalize();
      sun.set(0, 1, 0).cross(q).multiplyScalar(-0.62).addScaledVector(q, 0.72).add(p.set(0, 0.34, 0)).normalize();
      u.uSunIn.value.copy(sun).applyQuaternion(turn.copy(globe.quaternion).invert());

      p.copy(u.uHitAt.value).applyMatrix4(globe.matrixWorld);
      trail.forEach((m, i) => {
        const back = after - i * 0.035; // where it was a moment ago
        const on = d >= 0 && after < i * 0.035;
        m.visible = on;
        if (!on) return;
        m.position.copy(p).addScaledVector(q.set(0.62, 0.1, 0.12), -back * 0.85);
        m.material.uniforms.uSize.value = (i ? 0.1 : 0.15) * (1 - i * 0.04);
        m.material.uniforms.uShine.value = (i ? 0.3 : 1.1) * (1 - i / 19) * ease(d / 0.6) * (0.9 + 0.1 * Math.sin(time * 30 + i));
      });

      // names stand on this side only
      face.copy(camera.position);
      const side = (v: Vector3): number => ease((p.copy(v).normalize().dot(q.copy(face).sub(v).normalize()) - 0.05) / 0.2);
      const quiet = (1 - Math.min(1, 1.3 * (u.uHit.value.y + u.uHit.value.w))) * ease((11 - face.length()) / 4);
      names.forEach((tag, i) => {
        const a = placeAt(TRACKS[NAMES[i]], age);
        tag.show = 0;
        if (!a || !dry(a, l)) return; // some lay under the sea
        onBall(a[0], a[1], tag.at).multiplyScalar(1.005).applyMatrix4(globe.matrixWorld);
        tag.show = 0.85 * side(tag.at) * quiet;
      });
      mine.show = 0;
      if (home) {
        mine.text = city;
        onBall(home[0], home[1], mine.at).multiplyScalar(1.005).applyMatrix4(globe.matrixWorld);
        mine.show = side(mine.at);
      }
      const said = !city ? '' : home ? `${city} lies at ${Math.abs(Math.round(home[0]))}° ${home[0] < 0 ? 'south' : 'north'} here.` : `The ground under ${city} isn’t there yet.`;
      if (where.textContent !== said) where.textContent = said;
      renderer.render(scene, camera);
      tags.draw(camera);
    },
    dispose() {
      tags.dispose();
      ball.dispose();
      for (const m of [ground, air, flash, ...trail]) (m.material as ShaderMaterial).dispose();
      scene.clear();
    },
  };
  for (const [label, at] of JUMPS) {
    const b = el('button', '', label);
    b.addEventListener('click', () => show.onSeek?.(at, true));
    jumps.append(b);
  }
  return show;
};
