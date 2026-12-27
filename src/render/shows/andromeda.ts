import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, HalfFloatType, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry, Points, Scene, ShaderMaterial, Vector2, Vector3, WebGLRenderTarget } from 'three';
import { CRASH, GYR, merge, MISS, PER_GYR, TIPS, UNIT } from '../../core/milkomeda';
import { mulberry32 } from '../../gen/rng';
import type { MakeShow, ShowStage } from '../showView';
import { ease, Tags } from './parts';

/** scene units in a kiloparsec */
const K = 0.1;
const SECONDS = 64;
/** how much larger than life the two are drawn while they're far apart */
const BIGGER = 3.5;

/** drawn dots for every one that is worked out */
const CHILDREN = innerWidth < 760 ? 5 : 8;

const HEAD = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec3 aNow, aNext;
attribute vec2 aKind; // place in its disc (+2: Andromeda's), a number of its own
uniform float uBetween, uPx, uScale, uBurst, uAll, uArms, uTurn, uGrow;
uniform vec3 uMid[2], uA[2], uB[2];
varying vec3 vC;
/** where a star is: the discs are drawn larger than they are while they're far apart */
vec3 place(vec3 off, int g) {
  vec3 p = mix(aNow, aNext, uBetween) * ${(UNIT * K).toFixed(5)} + off * ${K};
  return uMid[g] + (p - uMid[g]) * uGrow;
}
/** two arms that turn slowly while the stars stream through them; torn up by the crash */
float arms(vec3 p, int g, float r) {
  vec3 q = (p - uMid[g]) / uGrow;
  float x = dot(q, uA[g]), y = dot(q, uB[g]), R = max(length(vec2(x, y)), 0.01);
  float wave = 0.5 + 0.5 * cos(2.0 * (atan(y, x) - log(R) / 0.27 - uTurn));
  return mix(0.5, wave * wave, uArms * smoothstep(0.06, 0.18, r));
}
/** the middles are crowded: let each dot there shine less */
float crowd(vec3 p) {
  float d = min(distance(p, uMid[0]), distance(p, uMid[1])) / uGrow / ${K};
  return d / (d + 3.2) + 0.05;
}
`;
const V = /* glsl */ `
${HEAD}
void main() {
  int g = aKind.x > 1.5 ? 1 : 0;
  float r = aKind.x - 2.0 * float(g);
  // a number of its own for each dot, and a place of its own around the star that is worked out
  float lot = fract(aKind.y + position.z * 7.13 + position.x);
  float s = sin(aKind.y * 40.0), c0 = cos(aKind.y * 40.0);
  vec3 off = vec3(c0 * position.x - s * position.y, s * position.x + c0 * position.y, position.z);
  vec3 up = cross(uA[g], uB[g]);
  off = (off - up * dot(off, up) * 0.85 * uArms) * mix(0.35, 2.1, smoothstep(0.0, 0.5, r));
  vec3 p = place(off, g);
  float arm = arms(p, g, r);
  vec3 c = mix(vec3(1.0, 0.8, 0.56), mix(vec3(1.0, 0.9, 0.78), vec3(0.66, 0.78, 1.0), smoothstep(0.25, 0.9, arm)), smoothstep(0.04, 0.26, r));
  // clouds where stars are born shine pink
  float cloud = step(0.965, lot) * smoothstep(0.55, 0.9, arm) * smoothstep(0.08, 0.2, r) * (1.0 - uAll);
  // where gas is squeezed new stars light up
  float born = uBurst * step(0.74, lot) * (1.0 - smoothstep(0.3, 0.9, r));
  c = mix(c, lot > 0.93 ? vec3(1.0, 0.45, 0.55) : vec3(0.62, 0.77, 1.0), born * 0.85);
  c = mix(c, vec3(1.0, 0.42, 0.52), cloud * 0.8);
  // in the end only old stars are left
  c = mix(c, vec3(1.0, 0.8, 0.58), uAll * 0.8);
  float bright = (0.18 + 0.75 * lot * lot * lot) * (0.4 + 1.5 * arm) * (1.0 + 0.5 * born + 1.4 * cloud) * crowd(p);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float want = (0.13 + 0.17 * lot * lot + 0.35 * cloud) * ${K} * uGrow / max(-mv.z, 0.2) * uScale;
  float size = clamp(want, 1.3, 5.0);
  gl_PointSize = size * uPx;
  vC = c * bright * min(1.0, want * want / (size * size)) * 0.85;
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}`;
/** The light of all the stars in between, and thin gas. */
const HAZE = /* glsl */ `
${HEAD}
void main() {
  int g = aKind.x > 1.5 ? 1 : 0;
  float r = aKind.x - 2.0 * float(g);
  vec3 p = place(position, g);
  float arm = arms(p, g, r);
  vec3 c = mix(vec3(1.0, 0.76, 0.5), mix(vec3(0.9, 0.78, 0.68), vec3(0.45, 0.58, 0.95), arm), smoothstep(0.04, 0.3, r));
  c = mix(c, vec3(0.9, 0.55, 0.62), uBurst * 0.25 * step(0.5, aKind.y) * (1.0 - r));
  c = mix(c, vec3(1.0, 0.76, 0.52), uAll * 0.8);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float want = mix(2.6, 9.0, r) * ${K} * uGrow / max(-mv.z, 0.2) * uScale;
  float size = clamp(want, 4.0, 120.0);
  gl_PointSize = size * uPx;
  vC = c * (0.35 + 1.3 * arm) * 0.028 * mix(1.25, 0.4, r) * min(1.0, want * want / (size * size)) * (0.35 + crowd(p));
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}`;
const F = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec3 vC;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r = dot(q, q);
  if (r > 1.0) discard;
  gl_FragColor = vec4(vC * exp(-r * 3.2) * (1.0 - r * r), 1.0);
  #include <logdepthbuf_fragment>
}`;

/** Bright parts level off and keep their colour, however many stars lie on top of each other. */
const LAY_V = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;
const LAY_F = /* glsl */ `
uniform sampler2D tLight;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tLight, vUv).rgb;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float top = 0.86;
  gl_FragColor = vec4(vec3(0.005, 0.006, 0.01) + c * top * (1.0 - exp(-l / top)) / max(l, 1e-5), 1.0);
}`;

/** Galaxies far behind, each a small tilted smudge. Invented. */
const FAR_V = /* glsl */ `
attribute vec4 aLook; // size, roundness, turn, colour
uniform float uPx;
varying vec4 vLook;
varying float vDim;
void main() {
  vLook = aLook;
  float size = max(aLook.x, 2.0);
  vDim = 0.3 + 0.35 * smoothstep(1.0, 14.0, aLook.x);
  gl_PointSize = size * uPx;
  gl_Position = (projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0)).xyww;
}`;
const FAR_F = /* glsl */ `
varying vec4 vLook;
varying float vDim;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float c = cos(vLook.z), s = sin(vLook.z);
  q = vec2(c * q.x + s * q.y, (c * q.y - s * q.x) / vLook.y);
  float r = length(q);
  if (r > 1.0) discard;
  vec3 warm = vec3(1.0, 0.8, 0.6), cool = vec3(0.7, 0.8, 1.0);
  gl_FragColor = vec4(mix(mix(warm, cool, vLook.w * smoothstep(0.0, 0.6, r)), warm, exp(-r * 6.0)) * (exp(-r * 4.5) - 0.011) * vDim, 1.0);
}`;
const farGalaxies = (): BufferGeometry => {
  const r = mulberry32(77);
  const n = 2600;
  const at = new Float32Array(n * 3);
  const look = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const z = r() * 2 - 1;
    const a = r() * 2 * Math.PI;
    const q = Math.sqrt(1 - z * z);
    at.set([q * Math.cos(a) * 100, z * 100, q * Math.sin(a) * 100], i * 3);
    look.set([1.3 + 1.5 / (0.055 + r()), 0.25 + 0.75 * r(), r() * Math.PI, r()], i * 4);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(at, 3));
  g.setAttribute('aLook', new BufferAttribute(look, 4));
  return g;
};

/** Billions of years from now, `t` seconds in: fast through the long way there, slow while it happens. */
const gyrAt = (t: number): number => {
  const keys = [[0, 0], [4, 0], [17, 3.6], [47, 6.8], [60, GYR], [SECONDS, GYR]];
  let i = 1;
  while (i < keys.length - 1 && keys[i][0] < t) i++;
  const [[t0, y0], [t1, y1]] = [keys[i - 1], keys[i]];
  return y0 + (y1 - y0) * Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
};
const whenAt = (gyr: number): number => {
  let t = 0;
  while (t < SECONDS && gyrAt(t) < gyr) t += 0.1;
  return t;
};

/** Our galaxy and its big neighbour, over the next ten billion years. */
export const andromedaShow = (version?: string): MakeShow => (_sky, renderer, camera) => {
  const miss = version === 'miss';
  const m = merge(innerWidth < 760 ? 11_000 : 18_000, miss ? MISS : CRASH);
  const scene = new Scene();
  scene.background = new Color(0, 0, 0);
  const size = m.count * 3;
  const slice = (f: number): Int16Array => m.at.subarray(f * size, (f + 1) * size);
  const now = new InstancedBufferAttribute(slice(0).slice(), 3).setUsage(DynamicDrawUsage);
  const next = new InstancedBufferAttribute(slice(1).slice(), 3).setUsage(DynamicDrawUsage);
  const kind = new InstancedBufferAttribute(Float32Array.from({ length: m.count * 2 }, (_, i) => (i % 2 ? ((i * 0.6180339) % 1) : m.kind[i >> 1])), 2);
  const swarm = (at: number[], many: number): InstancedBufferGeometry => {
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(at), 3));
    g.setAttribute('aNow', now);
    g.setAttribute('aNext', next);
    g.setAttribute('aKind', kind);
    g.instanceCount = many;
    return g;
  };
  const r = mulberry32(5);
  const u = {
    uBetween: { value: 0 }, uPx: { value: Math.min(2, devicePixelRatio) }, uScale: { value: 1 }, uBurst: { value: 0 }, uAll: { value: 0 }, uArms: { value: 1 }, uTurn: { value: 0 }, uGrow: { value: 1 },
    uMid: { value: [new Vector3(), new Vector3()] }, uA: { value: TIPS.map((n) => new Vector3(...n.a)) }, uB: { value: TIPS.map((n) => new Vector3(...n.b)) },
  };
  const paint = (vertexShader: string, fragmentShader = F): ShaderMaterial => new ShaderMaterial({ vertexShader, fragmentShader, uniforms: u, transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending });
  const drawn = [
    new Points(farGalaxies(), paint(FAR_V, FAR_F)),
    new Points(swarm([0, 0, 0], m.count >> 2), paint(HAZE)),
    new Points(swarm(Array.from({ length: CHILDREN * 3 }, () => r() + r() + r() - 1.5), m.count), paint(V)),
  ];
  drawn.forEach((p, i) => {
    p.frustumCulled = false;
    p.renderOrder = i;
    scene.add(p);
  });
  const light = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
  const lay = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({ vertexShader: LAY_V, fragmentShader: LAY_F, uniforms: { tLight: { value: light.texture } }, depthTest: false, depthWrite: false }));
  lay.frustumCulled = false;
  const page = new Scene();
  page.add(lay);
  const buffer = new Vector2();
  const tags = new Tags();
  const sun = tags.add('The Sun', new Vector3(), { ring: true, more: 'maybe' });
  const ours = tags.add('Milky Way', new Vector3(), { size: 16, under: true });
  const theirs = tags.add('Andromeda', new Vector3(), { size: 16, under: true });
  const both = tags.add('One big galaxy', new Vector3(), { size: 16, under: true, show: 0 });
  let held = -1;
  const crash = whenAt(m.first.at);
  const joined = m.one === null ? SECONDS : whenAt(m.one);
  const apartAt = (gyr: number): number => {
    const f = Math.min(m.frames - 1, Math.round(gyr * PER_GYR)) * 6;
    return Math.hypot(m.middles[f] - m.middles[f + 3], m.middles[f + 1] - m.middles[f + 4], m.middles[f + 2] - m.middles[f + 5]);
  };
  const stages: ShowStage[] = [
    { at: 0, title: 'Two big neighbours', text: 'The Milky Way and Andromeda are 2.5 million light-years apart. Andromeda is coming our way at about 110 km a second.' },
    { at: 7, title: 'Falling together', text: 'Even so it takes billions of years. Meanwhile the Sun slowly gets brighter, and in about a billion years the Earth will be too hot for oceans.' },
    ...(miss
      ? [
        { at: crash - 5, title: 'They slip past each other', text: 'If Andromeda moves sideways a little faster than we think, or another galaxy nearby pulls at us, there’s no crash. They only bend each other a little.' },
        { at: crash + 14, title: 'And drift apart', text: 'They may come back much later, or never.' },
      ]
      : [
        { at: crash - 3, title: 'The first pass', text: 'The galaxies go right through each other. Hardly any two stars hit: there’s too much room between them. But gravity pulls out long tails of stars.' },
        { at: crash + 6, title: 'Back for more', text: 'They can’t get away from each other. Gas is squeezed together, and new stars light up by the million.' },
        { at: Math.max(crash + 12, joined), title: 'One galaxy', text: 'The two have become one, and their giant black holes will find each other and merge too. Some call it Milkomeda. The Sun has burnt out around now. Where it ends up is a matter of luck.' },
      ]),
    { at: 58, title: 'Will it really happen?', text: 'Nobody knows. For years it seemed certain, but a study in 2025 that counted in the other galaxies nearby found about a 50:50 chance in the next 10 billion years.' },
  ];
  return {
    name: 'Milky Way meets Andromeda', seconds: SECONDS, scene, stages, from: new Vector3(0.12, -0.55, -1),
    distance(t) {
      let far = 0; // look a little ahead and behind, so the camera moves smoothly
      for (let k = -4; k <= 4; k++) far += apartAt(gyrAt(Math.max(0, t + k * 0.8))) / 9;
      return (52 + far * 0.72 + Math.max(0, far - 400) * 0.25) * K * 1.6 * (innerWidth < 760 ? 1.5 : 1);
    },
    reach: [0.08, 3],
    clock: (t) => {
      const y = gyrAt(t);
      const far = Math.round((apartAt(y) * 3261.56) / 10_000) * 10_000;
      return `${y < 0.05 ? 'Today' : `In ${y.toFixed(1)} billion years`}. ${far < 15_000 ? 'Merged' : `${far >= 1e6 ? `${(far / 1e6).toFixed(1)} million` : far.toLocaleString('en-US')} light-years apart`}`;
    },
    facts: [
      { label: 'Distance today', value: '2.5 million light-years', gen: false },
      { label: 'Chance of a crash', value: 'about half', gen: false },
      { label: 'Stars that will hit', value: 'next to none', gen: false },
    ],
    notes: [`Worked out here from about how heavy and how fast they are, with ${(m.count * CHILDREN).toLocaleString('en-US')} dots for some 1.5 million million stars. It’s one way it could go, not a forecast. While the two are far apart they’re drawn up to ${BIGGER} times as big as they are. The small galaxies behind them are invented.`],
    choices: [
      { id: 'andromeda', label: 'They crash', on: !miss },
      { id: 'andromeda:miss', label: 'They miss', on: miss },
    ],
    frame(t) {
      const y = gyrAt(t) * PER_GYR;
      const f = Math.min(m.frames - 2, Math.floor(y));
      if (f !== held) {
        held = f;
        (now.array as Int16Array).set(slice(f));
        (next.array as Int16Array).set(slice(f + 1));
        now.needsUpdate = next.needsUpdate = true;
      }
      const k = Math.min(1, y - f);
      u.uBetween.value = k;
      const past = y / PER_GYR - m.first.at;
      u.uBurst.value = miss ? 0 : ease(past / 0.25) * (1 - ease((past - 1.6) / 2.2));
      u.uAll.value = miss ? 0 : ease((past - 1.8) / 3);
      const middle = (g2: number, out: Vector3): Vector3 => {
        const a = f * 6 + g2 * 3;
        return out.set(...([0, 1, 2].map((j) => (m.middles[a + j] * (1 - k) + m.middles[a + 6 + j] * k) * K) as [number, number, number]));
      };
      middle(0, ours.at);
      middle(1, theirs.at);
      const apart = ours.at.distanceTo(theirs.at) / K;
      const grow = 1 + (BIGGER - 1) * ease((apart - 120) / 450);
      u.uGrow.value = grow;
      u.uMid.value[0].copy(ours.at);
      u.uMid.value[1].copy(theirs.at);
      u.uTurn.value = -(y / PER_GYR) * 2.4;
      u.uArms.value = miss ? 1 - 0.4 * ease(past / 0.6) : 1 - ease((past + 0.05) / 0.5);
      u.uScale.value = innerHeight / 2 / Math.tan((camera.fov * Math.PI) / 360);
      ours.show = theirs.show = ease((apart - 25) / 40);
      both.show = m.one !== null ? ease((t - joined - 1) / 2) : 0;
      sun.at.set(...([0, 1, 2].map((j) => (m.at[f * size + j] * (1 - k) + m.at[(f + 1) * size + j] * k) * UNIT * K) as [number, number, number])).sub(ours.at).multiplyScalar(grow).add(ours.at);
      sun.show = ease((t - 9) / 3) * (1 - ease((y / PER_GYR - 7) / 0.6));
      const onto = renderer.getRenderTarget();
      if (onto) buffer.set(onto.width, onto.height);
      else renderer.getDrawingBufferSize(buffer);
      if (light.width !== buffer.x || light.height !== buffer.y) light.setSize(buffer.x, buffer.y);
      renderer.setRenderTarget(light);
      renderer.render(scene, camera);
      renderer.setRenderTarget(onto);
      renderer.render(page, camera);
      tags.draw(camera);
    },
    dispose() {
      tags.dispose();
      light.dispose();
      lay.geometry.dispose();
      lay.material.dispose();
      for (const p of drawn) {
        p.geometry.dispose();
        p.material.dispose();
      }
      scene.clear();
    },
  };
};
