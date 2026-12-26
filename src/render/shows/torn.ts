import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, Points, Scene, ShaderMaterial, Vector3 } from 'three';
import { mulberry32 } from '../../gen/rng';
import { HoleMesh } from '../blackHole';
import { StarGlow, teffColor } from '../localSky';
import type { MakeShow } from '../showView';

export const TORN_S = 44;
const FPS = 8;
/** time units (light needs one to cross the hole's radius) per second of the show */
const PACE = 22;
const START = 27;
const LOW = 5.2;
const TEAR = 9;
const BALL = 0.85;

export interface Fall {
  /** x, y, z, how hot (0: gone) per piece and picture */
  at: Float32Array;
  /** the star's middle until it tears */
  star: Float32Array;
  frames: number;
  count: number;
  /** picture on which it tears */
  tears: number;
  /** share that has fallen into the disc, per picture */
  fed: Float32Array;
}

/** Let a star fall past a black hole of radius 1 and follow its pieces. */
export function tearStar(count: number, seed = 3): Fall {
  const r = mulberry32(seed);
  const frames = TORN_S * FPS + 1;
  const at = new Float32Array(frames * count * 4);
  const star = new Float32Array(frames * 3);
  const fed = new Float32Array(frames);
  const GM = 0.5;
  // comes from far away and would leave again, if it stayed whole
  const pull = (x: number, z: number): [number, number] => {
    const d = Math.hypot(x, z);
    const k = -GM / ((d - 1) * (d - 1) * d);
    return [x * k, z * k];
  };
  const speed = (d: number): number => Math.sqrt((2 * GM) / (d - 1));
  const L = LOW * speed(LOW);
  let [x, z] = [START * Math.cos(2.2), START * Math.sin(2.2)];
  const v0 = speed(START);
  const side = L / START;
  const inward = Math.sqrt(Math.max(0, v0 * v0 - side * side));
  let vx = (-x / START) * inward + (-z / START) * side;
  let vz = (-z / START) * inward + (x / START) * side;
  const dt = 0.25;
  const steps = Math.round(PACE / FPS / dt);
  let tears = 0;
  let f = 0;
  for (; f < frames && !tears; f++) {
    star.set([x, 0, z], f * 3);
    if (Math.hypot(x, z) < TEAR) tears = f;
    for (let k = 0; k < steps && !tears; k++) {
      const [ax, az] = pull(x, z);
      vx += ax * dt;
      vz += az * dt;
      x += vx * dt;
      z += vz * dt;
    }
  }
  const p = new Float32Array(count * 3);
  const v = new Float32Array(count * 3);
  /** 0: on its way, 1: came back and is slowed down, 2: gone */
  const state = new Uint8Array(count);
  const lastR = new Float32Array(count).fill(TEAR);
  const d0 = Math.hypot(x, z);
  for (let i = 0; i < count; i++) {
    let q: [number, number, number];
    do q = [r() * 2 - 1, r() * 2 - 1, r() * 2 - 1];
    while (Math.hypot(...q) > 1);
    p.set([x + q[0] * BALL, q[1] * BALL, z + q[2] * BALL], i * 3);
    // the near side is bound to the hole, the far side is let go
    const out = (q[0] * x + q[2] * z) / d0;
    const k = 1 + 0.17 * out;
    v.set([vx * k + (r() - 0.5) * 0.004, 0, vz * k + (r() - 0.5) * 0.004], i * 3);
  }
  for (let g = tears; g < frames; g++) {
    let eaten = 0;
    for (let i = 0; i < count; i++) {
      const o = i * 3;
      let [px, py, pz] = [p[o], p[o + 1], p[o + 2]];
      const d = Math.hypot(px, pz);
      if (state[i] === 2) eaten++;
      else if (state[i] === 1) eaten += 0.6;
      const hot = state[i] === 2 ? 0 : Math.min(1, 0.25 + 3.2 / d);
      at.set([px, py, pz, hot], (g * count + i) * 4);
      if (state[i] === 2) continue;
      let [qx, qz] = [v[o], v[o + 2]];
      for (let k = 0; k < steps; k++) {
        const [ax, az] = pull(px, pz);
        qx += ax * dt;
        qz += az * dt;
        const e = Math.hypot(px, pz);
        if (state[i] === 0 && lastR[i] > e && e < 9 && g > tears + 5 * FPS) state[i] = 1;
        lastR[i] = e;
        if (state[i] === 1) {
          // streams run into each other: the orbit gets rounder and sinks
          const c = Math.sqrt(GM * e) / (e - 1);
          const [tx, tz] = [(-pz / e) * c, (px / e) * c];
          const drag = 0.012 * dt;
          qx += (tx * 0.985 - qx) * drag;
          qz += (tz * 0.985 - qz) * drag;
          py *= 1 - 0.01 * dt;
        }
        px += qx * dt;
        pz += qz * dt;
        if (e < 2.6) {
          state[i] = 2;
          break;
        }
      }
      p.set([px, py, pz], o);
      v[o] = qx;
      v[o + 2] = qz;
    }
    fed[g] = eaten / count;
  }
  return { at, star, frames, count, tears, fed };
}

const DUST_V = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec4 aNow;
attribute vec4 aNext;
uniform float uMix;
uniform float uPx;
uniform float uShow;
varying vec3 vC;
void main() {
  vec3 p = mix(aNow.xyz, aNext.xyz, uMix);
  float hot = aNow.w * step(0.001, aNext.w);
  // hidden when the black hole is in front
  vec3 d = p - cameraPosition;
  float t = clamp(-dot(cameraPosition, d) / dot(d, d), 0.0, 1.0);
  float miss = length(cameraPosition + d * t);
  float seen = t < 1.0 ? smoothstep(2.3, 2.9, miss) : 1.0;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = clamp(uPx * 0.27 / -mv.z, 2.0, 9.0);
  vec3 cool = vec3(1.0, 0.42, 0.16);
  vC = mix(cool, vec3(0.8, 0.88, 1.0), smoothstep(0.35, 0.95, hot)) * (0.2 + 0.26 * hot) * seen * uShow * step(0.001, hot);
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}
`;
const DUST_F = /* glsl */ `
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

/** A star that comes too close to the black hole in the middle of the galaxy. */
export const tornShow =
  (onHole: () => void): MakeShow =>
  (sky, renderer, camera) => {
    const fall = tearStar(9000);
    const scene = new Scene();
    const hole = new HoleMesh(sky, { giant: true });
    const g = new BufferGeometry();
    const now = new BufferAttribute(new Float32Array(fall.count * 4), 4);
    const next = new BufferAttribute(new Float32Array(fall.count * 4), 4);
    g.setAttribute('position', new BufferAttribute(new Float32Array(fall.count * 3), 3));
    g.setAttribute('aNow', now);
    g.setAttribute('aNext', next);
    const mat = new ShaderMaterial({ vertexShader: DUST_V, fragmentShader: DUST_F, uniforms: { uMix: { value: 0 }, uPx: { value: 1 }, uShow: { value: 1 } }, transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending });
    const dust = new Points(g, mat);
    dust.frustumCulled = false;
    const star = new StarGlow(teffColor(5800), BALL, BALL * 3.4);
    scene.add(hole.mesh, dust, star.group);
    const full = Math.max(0.05, fall.fed[31 * FPS]);
    let shown = -1;
    const tearAt = fall.tears / FPS;
    const v = new Vector3();
    return {
      name: 'A star torn apart', seconds: TORN_S, scene, from: new Vector3(-0.5, -0.62, -1), distance: () => 34, reach: [0.12, 2.4], bangs: [tearAt],
      after: [{ label: 'Go to the black hole', act: onHole }],
      stages: [
        { at: 0, title: 'Too close', text: 'A star like the Sun has been nudged off its path, and now it’s falling toward Sagittarius A*, the giant black hole in the middle of our galaxy.' },
        { at: tearAt, title: 'Torn apart', text: 'The hole pulls harder on the near side of the star than on the far side. The star can’t hold itself together, and stretches out into a thread of gas.' },
        { at: tearAt + 6, title: 'Half gets away', text: 'About half of the star is flung out into space, never to return. The other half swings round and falls back.' },
        { at: 18, title: 'Feeding', text: 'The gas runs into itself, heats up and winds into a glowing disc. For months it can outshine all the stars of the galaxy around it.' },
        { at: 34, title: 'The meal is over', text: 'Bit by bit the last of it goes in or cools down, and the hole goes dark again. Around our own this should happen about once in 10,000 to 100,000 years. We’ve seen it in about a hundred other galaxies.' },
      ],
      notes: ['The path of every piece of gas was worked out from the hole’s gravity. The star is drawn about ten times too big, and months go by in seconds. This particular star is invented.'],
      frame(t, time) {
        const f = Math.min(fall.frames - 1, t * FPS);
        const k = Math.floor(f);
        const k1 = Math.min(fall.frames - 1, k + 1);
        const torn = f >= fall.tears;
        star.group.visible = f < fall.tears + 5;
        if (star.group.visible) {
          const s = Math.min(k, fall.tears);
          const s1 = Math.min(k1, fall.tears);
          star.group.position.fromArray(fall.star, s * 3).lerp(v.fromArray(fall.star, s1 * 3), torn ? 0 : f - k);
          const fade = torn ? Math.max(0, 1 - (f - fall.tears) / 5) : 1;
          const near = Math.max(0, 1 - (star.group.position.length() - TEAR) / 9);
          star.group.lookAt(0, 0, 0);
          star.group.scale.set(1 - 0.15 * near, 1 - 0.15 * near, 1 + 0.5 * near).multiplyScalar(0.5 + 0.5 * fade);
          star.set(teffColor(5800).multiplyScalar(fade), BALL, BALL * 3.4);
          star.update(time);
        }
        dust.visible = torn;
        if (torn && shown !== k) {
          const n = fall.count * 4;
          (now.array as Float32Array).set(fall.at.subarray(k * n, (k + 1) * n));
          (next.array as Float32Array).set(fall.at.subarray(k1 * n, (k1 + 1) * n));
          now.needsUpdate = next.needsUpdate = true;
          shown = k;
        }
        mat.uniforms.uMix.value = f - k;
        mat.uniforms.uPx.value = renderer.domElement.height / 2 / Math.tan((camera.fov * Math.PI) / 360);
        const end = Math.max(0, Math.min(1, (t - 35) / 8));
        mat.uniforms.uShow.value = 1 - 0.8 * end;
        const fed = Math.min(1, Math.max(0, (fall.fed[k] + (fall.fed[k1] - fall.fed[k]) * (f - k)) / full - 0.12) * 1.3);
        hole.uniforms.uDisc.value = 1.5 * fed * (1 - 0.86 * end);
        hole.uniforms.uJet.value = Math.max(0, fed * 1.6 - 0.8) * (1 - end);
        hole.update(camera, time);
        renderer.render(scene, camera);
      },
      dispose() {
        hole.dispose();
        star.dispose();
        g.dispose();
        mat.dispose();
        scene.clear();
      },
    };
  };
