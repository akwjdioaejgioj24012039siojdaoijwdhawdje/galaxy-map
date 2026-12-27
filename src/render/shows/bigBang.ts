import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, GLSL3, Group, Matrix4, Mesh, PlaneGeometry, Points, Scene, ShaderMaterial, Vector3, type IUniform,
} from 'three';
import { growWeb, sinceText, yearsAt } from '../../core/cosmos';
import { planetSeed } from '../../core/planetClass';
import { mulberry32 } from '../../gen/rng';
import { FULLSCREEN_V, seeFrom } from '../blackHole';
import { createLocalSky, disposeTree, StarGlow, teffColor } from '../localSky';
import { noiseVolume } from '../noiseTexture';
import { PlanetObject } from '../planetMaterial';
import type { MakeShow } from '../showView';

const ease = (x: number): number => {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
};
/** 0, up to 1 between a and b, back to 0 between c and d */
const during = (t: number, a: number, b: number, c: number, d: number): number => ease((t - a) / (b - a)) * (1 - ease((t - c) / (d - c)));

/** The glowing fog that filled everything, drawn as a ball seen from outside (or from inside, zoomed in), the point it
 *  came from, and its afterglow once it had cleared. */
const FOG_F = /* glsl */ `
#include <common>
precision highp sampler3D;
uniform sampler3D uNoise;
uniform mat4 uInvProj;
uniform mat4 uCamWorld;
uniform vec3 uCamPos;
uniform float uTime;
uniform float uBall;   // how big the ball is
uniform float uWild;   // 1: ragged, just burst; 0: smooth
uniform float uGlow;
uniform float uClear;  // 0: fog, 1: only the light it left behind
uniform float uSpark;  // the point in the middle
uniform vec3 uHot, uCool;
in vec2 vUv;
out vec4 fragColor;
const int STEPS = 14;
float grain(vec3 q) {
  return texture(uNoise, q).r * 0.6 + texture(uNoise, q * 2.7 + 0.3).g * 0.4;
}
vec3 afterglow(vec3 n) {
  // tiny differences in warmth, one part in 100,000, shown much stronger
  float f = texture(uNoise, n * 0.55 + 0.2).r * 0.5 + texture(uNoise, n * 1.5).g * 0.33 + texture(uNoise, n * 3.6).b * 0.17;
  f = smoothstep(0.28, 0.72, f);
  return mix(uCool, uHot, f) * (0.45 + 0.85 * f);
}
void main() {
  vec4 e = uInvProj * vec4(vUv, 1.0, 1.0);
  vec3 v = normalize(mat3(uCamWorld) * (e.xyz / e.w));
  vec3 col = vec3(0.0);
  float mid = -dot(uCamPos, v);
  float miss = length(uCamPos + v * max(mid, 0.0));
  float outer = uBall * (1.0 + 0.3 * uWild);
  float h = outer * outer - (dot(uCamPos, uCamPos) - mid * mid);
  if (uGlow > 0.001 && h > 0.0 && mid + sqrt(h) > 0.0) {
    h = sqrt(h);
    float t0 = max(0.0, mid - h);
    float t1 = mid + h;
    float len = (t1 - t0) / float(STEPS);
    float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float through = 1.0;
    if (uClear < 0.999) for (int i = 0; i < STEPS; i++) {
      vec3 q = (uCamPos + v * (t0 + (float(i) + jit) * len)) / uBall;
      float r = length(q);
      vec3 out1 = q / max(r, 0.05);
      // rays and lumps thrown outward at different speeds
      float ragged = uWild > 0.01 ? 1.0 + uWild * (grain(out1 * 0.42 + 0.1) - 0.5) * 1.3 : 1.0;
      float n = grain(q * 0.36 - out1 * uTime * 0.012);
      float d = (1.0 - smoothstep(0.62 * ragged, ragged, r)) * (0.35 + 1.3 * smoothstep(0.32, 0.7, n));
      float a = 1.0 - exp(-d * len / uBall * 4.2);
      float f = smoothstep(0.34, 0.72, n) * (1.0 - (0.35 + 0.4 * uWild) * smoothstep(0.25, 0.95, r)) + uWild * 0.7 * (1.0 - smoothstep(0.0, 0.45, r));
      col += through * a * mix(uCool, uHot, min(f, 1.0)) * (0.22 + 1.0 * f) * (1.4 - 0.4 * uWild);
      through *= 1.0 - a;
      if (through < 0.02) break;
    }
    // clear: the light of the near side of the ball, or of the far wall when you are in it
    float size = uBall * 0.9;
    float h2 = sqrt(max(0.0, size * size - (dot(uCamPos, uCamPos) - mid * mid)));
    float hit = mid - h2 > 0.0 ? mid - h2 : mid + h2;
    float rim = smoothstep(0.0, 0.45, h2 / size);
    col = mix(col, afterglow((uCamPos + v * hit) / size) * rim * 0.8, uClear) * uGlow;
  }
  float b2 = miss * miss;
  col += vec3(0.9, 0.95, 1.0) * uSpark * (0.0025 / (b2 + 0.0012) + 0.05 * uSpark / (b2 + 0.25)) * step(0.0, mid);
  col = col / (1.0 + 0.3 * max(col.r, max(col.g, col.b)));
  fragColor = vec4(min(col * 1.2, vec3(1.0)), 1.0);
}
`;

const POINT_F = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec3 vC;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r = dot(q, q);
  if (r > 1.0) discard;
  gl_FragColor = vec4(vC * (1.0 - r) * (1.0 - r), 1.0);
  #include <logdepthbuf_fragment>
}
`;
const R = 16;
const WEB_V = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec4 aPull;
uniform float uGrown;
uniform float uSize;
uniform float uShow;
uniform float uLit;    // how many stars there are
uniform float uPx;
uniform float uTime;
uniform float uBurst;  // 1: flying apart at all kinds of speeds, 0: evenly spread
uniform vec3 uSparks;  // colour of the hot bits
varying vec3 vC;
void main() {
  float lot = fract(sin(dot(position, vec3(39.346, 11.135, 83.155))) * 24634.6345);
  vec3 p = (position + aPull.xyz * uGrown) * uSize * mix(1.0, 0.3 + 1.15 * lot, uBurst);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float d = -mv.z;
  float crowd = clamp(aPull.w * 0.45, -0.9, 1.0) * min(1.0, uGrown);
  float edge = 1.0 - smoothstep(${(R * 0.62).toFixed(1)}, ${R.toFixed(1)}, length(position));
  float seed = fract(sin(dot(position, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
  // the first stars light up where it is most crowded
  float star = smoothstep(0.62 - 0.4 * uLit, 0.95 - 0.4 * uLit, crowd + (seed - 0.5) * 0.35) * uLit;
  float flash = star * (1.0 - smoothstep(0.25, 0.6, uLit)) * step(0.9, seed) * (1.0 + sin(uTime * 3.0 + seed * 90.0));
  vec3 gas = mix(vec3(0.1, 0.07, 0.2), vec3(0.36, 0.3, 0.7), smoothstep(-0.4, 0.7, crowd));
  vec3 light = mix(vec3(0.62, 0.76, 1.0), vec3(1.0, 0.8, 0.56), fract(seed * 7.0) * smoothstep(0.4, 1.0, uLit));
  vC = (gas * (1.5 - 0.8 * uLit) * (0.3 + 1.2 * smoothstep(-0.4, 0.6, crowd)) + light * (star * 1.25 + flash * 2.4)) * edge * uShow * smoothstep(0.2, 1.2, d) * (1.0 / (1.0 + min(d, 24.0) * min(d, 24.0) * 0.004));
  vC += uSparks * step(0.86, seed) * (0.4 + 0.6 * lot) * smoothstep(0.1, 0.6, d);
  gl_PointSize = clamp(uPx * (0.04 + 0.03 * star + 0.12 * flash) / max(d, 0.1), 1.0, 14.0);
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}
`;
const GALAXY_V = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec4 aClump;  // where its little galaxy comes from, and when it arrives
attribute vec4 aSpin;   // place inside the little galaxy, brightness
attribute vec3 aColour;
uniform float uT;
uniform float uTurn;
uniform float uShow;
uniform float uPx;
varying vec3 vC;
void main() {
  float k = clamp((uT - aClump.w) / 8.0, 0.0, 1.0);
  k = k * k * (3.0 - 2.0 * k);
  // the little galaxies swing in on curved paths
  float a = (1.0 - k) * 2.4;
  mat2 m = mat2(cos(a), -sin(a), sin(a), cos(a));
  vec3 far = aClump.xyz * (1.0 - k) + aSpin.xyz * (1.0 - k * 0.4);
  far.xz = m * far.xz;
  float t = uTurn;
  mat2 g = mat2(cos(t), -sin(t), sin(t), cos(t));
  vec3 home = position;
  home.xz = g * home.xz;
  float s = smoothstep(0.45, 1.0, k);
  vec3 p = mix(far, home, s);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vC = mix(vec3(0.6, 0.72, 1.0), aColour, s) * aSpin.w * uShow;
  gl_PointSize = clamp(uPx * 0.045 / max(-mv.z, 0.1), 1.0, 8.0);
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}
`;
const DISC_V = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
uniform float uT;
uniform float uGather;   // 0: a cloud, 1: a flat disc
uniform float uSwept;    // how much the planets have picked up
uniform float uShow;
uniform float uPx;
uniform float uGaps[8];
attribute vec4 aWild;
varying vec3 vC;
float gap(float r, float g) {
  float d = (r - g) / (0.05 + 0.055 * r);
  return d * d;
}
void main() {
  float r = position.x;
  float a = position.y + uT * 1.6 * pow(r, -1.5);
  vec3 disc = vec3(cos(a) * r, position.z * r * 0.05, -sin(a) * r);
  float spin = uT * 0.12;
  vec3 wild = vec3(aWild.x * cos(spin) + aWild.z * sin(spin), aWild.y, aWild.z * cos(spin) - aWild.x * sin(spin));
  vec3 p = mix(wild, disc, uGather);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float left = 1.0;
  for (int i = 0; i < 8; i++) left *= 1.0 - uSwept * exp(-gap(r, uGaps[i]));
  left *= 1.0 - 0.94 * smoothstep(0.55, 1.0, uSwept);
  vec3 warm = mix(vec3(1.0, 0.72, 0.4), vec3(0.62, 0.36, 0.26), smoothstep(0.6, 4.5, length(p)));
  vC = warm * (1.7 * aWild.w) * left * uShow * mix(0.5, 1.0, uGather);
  gl_PointSize = clamp(uPx * 0.05 / max(-mv.z, 0.1), 1.0, 10.0);
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}
`;

const cloudOf = (g: BufferGeometry, vertexShader: string, uniforms: Record<string, IUniform>): Points => {
  const p = new Points(g, new ShaderMaterial({ vertexShader, fragmentShader: POINT_F, uniforms, transparent: true, depthWrite: false, blending: AdditiveBlending }));
  p.frustumCulled = false;
  return p;
};

/** Stars of a young Milky Way: where they end up, and the small galaxies they came in with. */
function buildGalaxy(n: number): BufferGeometry {
  const r = mulberry32(21);
  const gauss = (): number => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
  const clumps = Array.from({ length: 15 }, (_, i) => {
    const a = r() * 2 * Math.PI;
    const d = 5 + 5 * r();
    return { at: [d * Math.cos(a), (r() - 0.5) * 5, d * Math.sin(a)], when: 71 + (i / 15) * 9, size: 0.3 + 0.5 * r() };
  });
  const home = new Float32Array(n * 3);
  const clump = new Float32Array(n * 4);
  const spin = new Float32Array(n * 4);
  const colour = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const c = clumps[Math.floor(r() ** 1.4 * clumps.length)];
    clump.set([...c.at, c.when + r() * 0.8], i * 4);
    spin.set([gauss() * c.size, gauss() * c.size * 0.5, gauss() * c.size, 0.16 + 0.3 * r() ** 3], i * 4);
    const kind = r();
    if (kind < 0.2) {
      const [x, y, z] = [gauss() * 0.62, gauss() * 0.3, gauss() * 0.3]; // the bar and the bulge
      home.set([x, y, z], i * 3);
      colour.set([1, 0.78, 0.5], i * 3);
      continue;
    }
    const d = 0.8 - Math.log(1 - r() * 0.93) * 1.55;
    const arm = Math.floor(r() * 4) * (Math.PI / 2) + Math.log(d / 0.8) / Math.tan(0.23);
    const inArm = kind < 0.72;
    const a = inArm ? arm + (gauss() * 0.24) / Math.sqrt(d) : r() * 2 * Math.PI;
    home.set([d * Math.cos(a), gauss() * 0.045, -d * Math.sin(a)], i * 3);
    const pink = inArm && r() < 0.06;
    colour.set(pink ? [1, 0.4, 0.55] : inArm ? [0.62, 0.76, 1] : [1, 0.86, 0.7], i * 3);
    if (!inArm) spin[i * 4 + 3] *= 0.55;
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(home, 3));
  g.setAttribute('aClump', new BufferAttribute(clump, 4));
  g.setAttribute('aSpin', new BufferAttribute(spin, 4));
  g.setAttribute('aColour', new BufferAttribute(colour, 3));
  return g;
}

const PLANETS: [string, 'unknown-rocky' | 'temperate-rocky' | 'gas-giant' | 'ice-giant', number, number][] = [
  ['Mercury', 'unknown-rocky', 0.95, 0.045], ['Venus', 'unknown-rocky', 1.3, 0.075], ['Earth', 'temperate-rocky', 1.7, 0.08], ['Mars', 'unknown-rocky', 2.1, 0.055],
  ['Jupiter', 'gas-giant', 3, 0.24], ['Saturn', 'gas-giant', 4, 0.2], ['Uranus', 'ice-giant', 5, 0.13], ['Neptune', 'ice-giant', 5.9, 0.13],
];

function buildDisc(n: number): BufferGeometry {
  const r = mulberry32(8);
  const gauss = (): number => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
  const at = new Float32Array(n * 3);
  const wild = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    at.set([0.6 + 6 * r() ** 0.8, r() * 2 * Math.PI, gauss()], i * 3);
    wild.set([gauss() * 3.4, gauss() * 2.4, gauss() * 3.4, 0.12 + 0.25 * r() ** 2], i * 4);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(at, 3));
  g.setAttribute('aWild', new BufferAttribute(wild, 4));
  return g;
}

/** How big the ball of everything is: a point, a burst, then ever slower growth. */
const ballAt = (t: number): number => (t < 3 ? 0.001 : t < 20 ? 0.001 + 4.25 * (1 - Math.exp(-(t - 3) * 0.4)) + 0.089 * (t - 3) : R * (0.36 + 0.3 * ease((t - 22) / 40)));

/** From the first moment to today. */
export const bigBangShow =
  (go: { map(): void; web(): void }): MakeShow =>
  (_sky, renderer, camera) => {
    const scene = new Scene();
    const fogU: Record<string, IUniform> = {
      uNoise: { value: noiseVolume() }, uInvProj: { value: new Matrix4() }, uCamWorld: { value: new Matrix4() }, uCamPos: { value: new Vector3() },
      uTime: { value: 0 }, uBall: { value: 1 }, uWild: { value: 1 }, uSpark: { value: 0 }, uGlow: { value: 0 }, uClear: { value: 0 }, uHot: { value: new Color() }, uCool: { value: new Color() },
    };
    const fog = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({ glslVersion: GLSL3, vertexShader: FULLSCREEN_V, fragmentShader: FOG_F, depthTest: false, depthWrite: false, uniforms: fogU }));
    fog.frustumCulled = false;
    fog.renderOrder = -1;

    const web = growWeb(R);
    const webG = new BufferGeometry();
    webG.setAttribute('position', new BufferAttribute(web.start, 3));
    webG.setAttribute('aPull', new BufferAttribute(web.pull, 4));
    const webU: Record<string, IUniform> = { uGrown: { value: 0 }, uSize: { value: 1 }, uShow: { value: 0 }, uLit: { value: 0 }, uPx: { value: 1 }, uTime: { value: 0 }, uBurst: { value: 1 }, uSparks: { value: new Color(0, 0, 0) } };
    const webP = cloudOf(webG, WEB_V, webU);

    const galU: Record<string, IUniform> = { uT: { value: 0 }, uTurn: { value: 0 }, uShow: { value: 0 }, uPx: { value: 1 } };
    const galaxy = cloudOf(buildGalaxy(70_000), GALAXY_V, galU);

    const discU: Record<string, IUniform> = { uT: { value: 0 }, uGather: { value: 0 }, uSwept: { value: 0 }, uShow: { value: 0 }, uPx: { value: 1 }, uGaps: { value: PLANETS.map((p) => p[2]) } };
    const disc = cloudOf(buildDisc(60_000), DISC_V, discU);
    const sunColour = teffColor(5772);
    const sun = new StarGlow(sunColour, 0.32, 1.6);
    const planets = PLANETS.map(([name, cls, a, size]) => {
      const obj = new PlanetObject(cls, planetSeed(name), { solarName: name, segments: 40, detail: 0 });
      return { obj, a, size };
    });
    const home = new Group();
    home.add(disc, sun.group, ...planets.map((p) => p.obj.group));
    const stars = createLocalSky(1500, renderer.getPixelRatio());
    scene.add(fog, webP, galaxy, home, stars);
    const white = new Color(1, 1, 1);
    const BLAZE = new Color(0.3, 0.44, 1);
    const GOLD = new Color(1, 0.86, 0.5);
    const ORANGE = new Color(1, 0.62, 0.26);
    const DEEP = new Color(0.5, 0.08, 0.02);
    const tint = new Color();
    const v = new Vector3();
    const towards = new Vector3();
    return {
      name: 'The Big Bang to today', seconds: 112, scene, from: new Vector3(-0.35, -0.5, -1), reach: [0.02, 7], bangs: [3],
      distance: (t) => Math.min(1.75, Math.max(1, 0.8 / camera.aspect)) * (8 + 5 * ease((t - 3) / 7) + 7 * ease((t - 26) / 18) - 12 * ease((t - 52) / 13) + 3 * ease((t - 65) / 8)),
      after: [
        { label: 'See today’s Milky Way', act: go.map },
        { label: 'See today’s cosmic web', act: go.web },
      ],
      clock: (t) => (t < 3 ? 'The very first moment' : sinceText(yearsAt(t))),
      stages: [
        { at: 0, title: 'Everything in one point', text: 'All the stuff in every star and galaxy we can see was once squeezed into something smaller than a speck of dust. Nobody knows what came before, or whether there was a before.' },
        { at: 3, title: 'The Big Bang', text: 'It bursts and spreads apart, hotter than anything since. You’re looking on from outside, which nobody really could: space itself was growing, everywhere at once.' },
        { at: 8, title: 'The first few minutes', text: 'The whole universe is as hot as the inside of a star. Tiny particles stick together and make the cores of hydrogen and helium. Most of the stuff in today’s stars was made right here.' },
        { at: 13, title: 'Hundreds of thousands of years of fog', text: 'Everything glows, but you couldn’t see a thing. Light can’t get far before it bumps into something, like car headlights in thick fog.' },
        { at: 18, title: 'Light gets out', text: 'It has cooled to about 3,000 °C, and the glowing fog turns clear. That light is still travelling. Telescopes see it in every direction, and its faint spots are where galaxies would grow.' },
        { at: 28, title: 'The dark ages', text: 'There isn’t a single star yet, only dark gas, a tiny bit thicker in some places than in others. In those places, gravity slowly starts to win.' },
        { at: 38, title: 'The first stars', text: 'Where the gas gets thick enough, it lights up. The first stars were probably huge and blue, and exploded after a few million years. They made the first oxygen, carbon and iron.' },
        { at: 48, title: 'The first galaxies', text: 'Stars gather in small, bright galaxies. The earliest one we’ve seen, called MoM-z14, was already shining 280 million years after the beginning.' },
        { at: 58, title: 'The cosmic web', text: 'Gravity pulls everything into walls, threads and knots, with great empty gaps in between. Every galaxy sits somewhere on this web, including ours.' },
        { at: 72, title: 'The Milky Way comes together', text: 'Small galaxies fall into each other and make a bigger one. About 10 billion years ago one last big crash shook it up. After that it settled into a spinning disc with arms.' },
        { at: 88, title: 'The Sun and its planets', text: 'In one of the arms, a cloud of gas and dust collapses. The middle becomes the Sun. What’s left spins into a disc, and in it dust sticks to dust until there are planets. That was 4.6 billion years ago.' },
        { at: 102, title: 'Today', text: '13.8 billion years later, on the third planet, some of that stardust is looking at a map of it all.' },
      ],
      notes: [
        'Zoom in to go inside, or out to see all of it. The ball is the part of the universe we can see today; as far as we know, the real one has no edge and no middle.',
        'The times are measured. The pictures are a simple model: the web really is worked out by letting gravity pull on random ripples, but it isn’t our own piece of the universe, and the Milky Way’s and the Sun’s beginnings are drawn by hand. Time runs at very different speeds.',
      ],
      tone: (t) => ({ hz: 38 + 24 * ease(t / 18), gain: 0.75 * during(t, 2.6, 3.4, 12, 26) }),
      frame(t, time) {
        const px = renderer.domElement.height / 2 / Math.tan((camera.fov * Math.PI) / 360);
        // fog: white-hot, then yellow, orange and deep red as it cools
        const cool = ease((t - 5) / 14);
        const red = ease((t - 20) / 8);
        (fogU.uHot.value as Color).copy(white).lerp(GOLD, ease((t - 5) / 6)).lerp(ORANGE, cool).lerp(DEEP, red * 0.75);
        (fogU.uCool.value as Color).copy(BLAZE).lerp(tint.setRGB(0.85, 0.34, 0.3), ease((t - 4.5) / 5)).lerp(tint.setRGB(0.7, 0.22, 0.05), cool).lerp(tint.setRGB(0.12, 0.01, 0.01), red);
        fogU.uGlow.value = t < 3 ? 0 : (0.8 + 0.5 * Math.exp(-(t - 3) * 0.7)) * Math.min(1, (t - 3) * 5) * (1 - ease((t - 21) / 8));
        const ball = ballAt(t);
        fogU.uBall.value = ball;
        fogU.uWild.value = 1 - ease((t - 4) / 12);
        // the point: it trembles, bursts, and is lost in the glow
        fogU.uSpark.value = t < 3 ? (0.25 + 0.75 * ease(t / 3)) * (1 + 0.12 * Math.sin(time * 9)) : 5 * Math.exp(-(t - 3) * 1.5) * (1 - ease((t - 5) / 3));
        fogU.uClear.value = ease((t - 17.5) / 3);
        fogU.uTime.value = t * 1.6 + time * 0.2;
        seeFrom(fogU, camera);

        webU.uShow.value = during(t, 24, 32, 70, 76) * 0.95;
        const sparks = t < 3 ? 0 : 0.5 * Math.min(1, (t - 3) * 4) * (1 - ease((t - 9) / 13));
        (webU.uSparks.value as Color).copy(fogU.uCool.value as Color).lerp(fogU.uHot.value as Color, 0.4).multiplyScalar(sparks);
        webU.uBurst.value = 1 - ease((t - 4) / 18);
        webU.uGrown.value = 0.05 + 1.3 * ease((t - 20) / 48);
        webU.uSize.value = ball / R;
        webU.uLit.value = ease((t - 37) / 26);
        webU.uPx.value = galU.uPx.value = discU.uPx.value = px;
        webU.uTime.value = time;
        webP.visible = webU.uShow.value > 0.001 || sparks > 0.001;
        webP.rotation.y = t * 0.012 + time * 0.004;

        galU.uT.value = t;
        galU.uTurn.value = -t * 0.09 - time * 0.01;
        galU.uShow.value = during(t, 70, 75, 86, 91);
        galaxy.visible = galU.uShow.value > 0.001;
        // at the end the view dives into one of the arms
        const dive = ease((t - 85.5) / 6);
        galaxy.scale.setScalar(1.25 + 9 * dive * dive);
        galaxy.position.set(0, 0, 3 * 9 * dive * dive * 0.9);

        const s = t - 88;
        discU.uShow.value = ease((t - 87) / 3);
        home.visible = t > 87;
        stars.visible = t > 87;
        discU.uT.value = Math.max(0, s) + time * 0.15;
        discU.uGather.value = ease((s - 1) / 5);
        discU.uSwept.value = ease((s - 5) / 9);
        const lit = ease((s - 3) / 2.5);
        sun.group.visible = lit > 0.01;
        sun.set(tint.copy(sunColour).multiplyScalar(0.25 + 0.75 * lit), 0.12 + 0.2 * lit, 0.6 + 1.1 * lit);
        sun.update(time);
        planets.forEach(({ obj, a, size }, i) => {
          const g = ease((s - 6 - i * 0.35) / 5);
          obj.group.visible = g > 0.02;
          if (!obj.group.visible) return;
          const at = i * 2.4 + (Math.max(0, s) + time * 0.15) * 1.6 * a ** -1.5;
          obj.group.position.set(Math.cos(at) * a, 0, -Math.sin(at) * a);
          obj.group.scale.setScalar(size * g);
          // a little from our side too, or most of them would show their nights
          obj.setLight(v.copy(obj.group.position).negate().normalize().addScaledVector(towards.copy(camera.position).normalize(), 0.9), white);
          obj.update(0.016, time, 0.4);
        });
        renderer.render(scene, camera);
      },
      dispose() {
        sun.dispose();
        for (const p of planets) p.obj.dispose();
        for (const p of [webP, galaxy, disc]) (p.material as ShaderMaterial).dispose();
        for (const g of [webG, galaxy.geometry, disc.geometry, fog.geometry]) g.dispose();
        (fog.material as ShaderMaterial).dispose();
        disposeTree(stars);
        scene.clear();
      },
    };
  };
