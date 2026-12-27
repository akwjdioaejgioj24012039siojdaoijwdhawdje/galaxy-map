import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Int16BufferAttribute, Points, Scene, ShaderMaterial, Vector3 } from 'three';
import { CRASH, GYR, merge, MISS, PER_GYR, UNIT } from '../../core/milkomeda';
import type { MakeShow, ShowStage } from '../showView';
import { ease, Tags } from './parts';

/** scene units in a kiloparsec */
const K = 0.1;
const SECONDS = 64;

const V = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec3 aNext;
attribute vec2 aKind; // place in its disc (+2: Andromeda's), a number of its own
uniform float uBetween, uPx, uBurst, uAll;
varying vec3 vC;
void main() {
  vec3 p = mix(position, aNext, uBetween) * ${(UNIT * K).toFixed(5)};
  float theirs = step(1.5, aKind.x);
  float r = aKind.x - 2.0 * theirs;
  float lot = aKind.y;
  vec3 old = vec3(1.0, 0.8, 0.52);
  vec3 young = mix(vec3(0.5, 0.68, 1.0), vec3(0.86, 0.72, 1.0), theirs);
  vec3 c = mix(old, young, smoothstep(0.04, 0.3, r));
  // where gas is squeezed new stars light up, pink and blue
  float born = uBurst * step(0.72, lot) * (1.0 - smoothstep(0.25, 0.8, r));
  c = mix(c, lot > 0.88 ? vec3(1.0, 0.42, 0.62) : vec3(0.55, 0.78, 1.0), born * 0.9);
  // in the end only old stars are left
  c = mix(c, vec3(1.0, 0.74, 0.48), uAll * 0.75);
  float bright = (0.22 + 0.5 * lot * lot) * (1.0 + 0.35 * born) * mix(1.0, 0.7, r);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float d = max(-mv.z, 0.2);
  gl_PointSize = clamp((12.0 + 22.0 * lot) / d * (1.0 + 0.25 * born), 1.5, 9.0) * uPx;
  vC = c * bright * clamp(9.0 / d, 0.17, 0.62) * (1.0 - 0.45 * uBurst * (1.0 - smoothstep(0.0, 0.3, r)));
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
  gl_FragColor = vec4(vC * exp(-r * 3.2), 1.0);
  #include <logdepthbuf_fragment>
}`;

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
  scene.background = new Color(0.006, 0.007, 0.013);
  const size = m.count * 3;
  const slice = (f: number): Int16Array => m.at.subarray(f * size, (f + 1) * size);
  const now = new Int16BufferAttribute(slice(0).slice(), 3).setUsage(DynamicDrawUsage) as BufferAttribute;
  const next = new Int16BufferAttribute(slice(1).slice(), 3).setUsage(DynamicDrawUsage) as BufferAttribute;
  const g = new BufferGeometry();
  g.setAttribute('position', now);
  g.setAttribute('aNext', next);
  g.setAttribute('aKind', new BufferAttribute(Float32Array.from({ length: m.count * 2 }, (_, i) => (i % 2 ? ((i * 0.6180339) % 1) : m.kind[i >> 1])), 2));
  const mat = new ShaderMaterial({
    vertexShader: V, fragmentShader: F, transparent: true, depthWrite: false, blending: AdditiveBlending,
    uniforms: { uBetween: { value: 0 }, uPx: { value: Math.min(2, devicePixelRatio) }, uBurst: { value: 0 }, uAll: { value: 0 } },
  });
  const points = new Points(g, mat);
  points.frustumCulled = false;
  scene.add(points);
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
      return (52 + far * 0.72 + Math.max(0, far - 400) * 0.45) * K * 1.6 * (innerWidth < 760 ? 1.5 : 1);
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
    notes: [`Worked out here from about how heavy and how fast they are, with ${m.count.toLocaleString('en-US')} dots for some 1.5 million million stars. It’s one way it could go, not a forecast.`],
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
      mat.uniforms.uBetween.value = k;
      const past = y / PER_GYR - m.first.at;
      mat.uniforms.uBurst.value = miss ? 0 : ease(past / 0.25) * (1 - ease((past - 1.6) / 2.2));
      mat.uniforms.uAll.value = miss ? 0 : ease((past - 1.8) / 3);
      const middle = (g2: number, out: Vector3): Vector3 => {
        const a = f * 6 + g2 * 3;
        return out.set(...([0, 1, 2].map((j) => (m.middles[a + j] * (1 - k) + m.middles[a + 6 + j] * k) * K) as [number, number, number]));
      };
      middle(0, ours.at);
      middle(1, theirs.at);
      const apart = ours.at.distanceTo(theirs.at) / K;
      ours.show = theirs.show = ease((apart - 25) / 40);
      both.show = m.one !== null ? ease((t - joined - 1) / 2) : 0;
      sun.at.set(...([0, 1, 2].map((j) => (m.at[f * size + j] * (1 - k) + m.at[(f + 1) * size + j] * k) * UNIT * K) as [number, number, number]));
      sun.show = ease((t - 9) / 3) * (1 - ease((y / PER_GYR - 7) / 0.6));
      renderer.render(scene, camera);
      tags.draw(camera);
    },
    dispose() {
      tags.dispose();
      g.dispose();
      mat.dispose();
      scene.clear();
    },
  };
};
