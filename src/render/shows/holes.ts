import { GLSL3, Matrix4, Mesh, PlaneGeometry, Scene, ShaderMaterial, Vector3, Vector4, type IUniform } from 'three';
import { apart, loudness, MEET_S, MERGERS, pitch, turned, turnRate, wave } from '../../core/collision';
import { el } from '../../ui/plain';
import { FULLSCREEN_V, seeFrom } from '../blackHole';
import { noiseVolume } from '../noiseTexture';
import type { MakeShow } from '../showView';

/** Light traced backward past two black holes: each bends it as it would alone, which is close to the truth until
 *  they touch. */
const PAIR_F = /* glsl */ `
#include <common>
precision highp sampler3D;
uniform sampler3D uNoise;
uniform mat4 uInvProj;
uniform mat4 uCamWorld;
uniform vec3 uCamPos;
uniform vec4 uA;       // place and radius
uniform vec4 uB;
uniform vec4 uRing;    // how the new hole wobbles: direction, size, unused
uniform float uGas;
uniform float uApart;
uniform float uFlare;
uniform float uTime;
uniform float uT;
uniform samplerCube uSky;
in vec2 vUv;
out vec4 fragColor;

const float MEET = ${MEET_S.toFixed(1)};

// the waves they send out, exaggerated a great deal; they spread at the speed of light
float ripple(vec2 q, float r) {
  float t = uT - r / 9.0;
  if (t < 0.0) return 0.0;
  float k = max(3e-4, 1.0 - t / MEET);
  float edge = MEET * (1.0 - 3e-4);
  float last = 60.0 * 0.625 * pow(3e-4, -0.375) / MEET;
  float ph = t < edge ? 60.0 * (1.0 - pow(k, 0.625)) : 60.0 * (1.0 - pow(3e-4, 0.625)) + last * (t - edge);
  float loud = t < MEET ? pow(3e-4 / k, 0.25) : exp(-(t - MEET) / 0.55);
  return sqrt(loud) * cos(2.0 * (atan(-q.y, q.x) - ph));
}

vec4 swirl(vec2 q, float r, float size, float outer, float seed) {
  float x = r / size;
  if (x < 2.6 || r > outer) return vec4(0.0);
  float a = atan(q.y, q.x) + 3.4 * pow(x, -1.5) * uTime * 2.0;
  float s = texture(uNoise, vec3(cos(a) * 0.35, sin(a) * 0.35, x * 0.22 + seed)).r;
  float edge = smoothstep(2.6, 3.4, x) * (1.0 - smoothstep(outer * 0.55, outer, r));
  float heat = pow(2.8 / x, 1.3);
  vec3 c = mix(vec3(1.0, 0.36, 0.1), vec3(1.0, 0.88, 0.66), clamp(heat, 0.0, 1.0));
  float d = edge * (0.25 + 1.1 * smoothstep(0.25, 0.9, s));
  return vec4(c * d * (0.35 + heat) * 1.7, clamp(d, 0.0, 0.92));
}

void main() {
  vec4 e = uInvProj * vec4(vUv, 1.0, 1.0);
  vec3 v = normalize(mat3(uCamWorld) * (e.xyz / e.w));
  vec3 p = uCamPos;
  float far = 46.0;
  float b = dot(p, v);
  float c0 = dot(p, p) - far * far;
  vec3 col = vec3(0.0);
  float clear = 1.0;
  bool lost = false;
  bool near = true;
  if (c0 > 0.0) {
    float q = b * b - c0;
    if (q <= 0.0 || b > 0.0) near = false;
    else p += v * (-b - sqrt(q));
  }
  if (near) {
    for (int i = 0; i < 170; i++) {
      vec3 a = p - uA.xyz;
      vec3 c = p - uB.xyz;
      a += uRing.xyz * dot(a, uRing.xyz) * uRing.w;
      float ra = length(a);
      float rc = length(c);
      if (ra < uA.w || rc < uB.w) { lost = true; break; }
      if (dot(p, p) > far * far * 1.02 && dot(p, v) > 0.0) break;
      float hop = min((ra - 0.9 * uA.w), (rc - 0.9 * uB.w)) * 0.16;
      float dt = clamp(hop, 0.02, 2.4);
      vec3 la = cross(a, v);
      vec3 lc = cross(c, v);
      float ra2 = ra * ra;
      float rc2 = rc * rc;
      v += (-1.5 * uA.w * dot(la, la) * a / (ra2 * ra2 * ra) - 1.5 * uB.w * dot(lc, lc) * c / (rc2 * rc2 * rc)) * dt;
      vec3 pn = p + v * dt;
      if (p.y * pn.y < 0.0) {
        vec3 hit = mix(p, pn, p.y / (p.y - pn.y));
        float r = length(hit.xz);
        if (uGas > 0.0) {
          vec2 qa = hit.xz - uA.xz;
          vec2 qb = hit.xz - uB.xz;
          float da = length(qa);
          float db = length(qb);
          float reach = max(uApart * 0.42, 9.0 * smoothstep(1.2, 0.0, uApart));
          vec4 g = da < db || uB.w < 0.01 ? swirl(qa, da, uA.w, max(reach, 0.1), 0.1) : swirl(qb, db, uB.w, max(reach, 0.1), 0.6);
          // a wide ring round both, with a gap that they keep clear
          float inner = max(1.75 * uApart + 1.2, 10.5 * smoothstep(5.0, 0.0, uApart));
          float w = smoothstep(inner, inner * 1.12, r) * (1.0 - smoothstep(15.0, 24.0, r));
          if (w > 0.0) {
            float an = atan(hit.z, hit.x) + 5.0 * pow(r, -1.5) * uTime;
            float s = texture(uNoise, vec3(cos(an) * 0.4, sin(an) * 0.4, r * 0.09)).r;
            float d = w * (0.1 + 0.9 * smoothstep(0.35, 0.95, s));
            vec4 k = vec4(vec3(1.0, 0.34, 0.1) * d * (4.5 / r), clamp(d * 0.8, 0.0, 0.9));
            g = vec4(g.rgb + k.rgb * (1.0 - g.a), g.a + k.a * (1.0 - g.a));
          }
          col += clear * g.rgb * uGas * (0.8 + 0.8 * uFlare);
          clear *= 1.0 - g.a * uGas;
          if (clear < 0.02) break;
        }
        float h = ripple(hit.xz, r);
        float fade = smoothstep(1.5, 5.0, r) * (1.0 - smoothstep(24.0, 44.0, r));
        float crest = h * h * h * step(0.0, h);
        col += clear * vec3(0.42, 0.62, 1.0) * crest * fade * (0.34 / (0.5 + 0.06 * r));
        v = normalize(v + vec3(hit.x, 0.0, hit.z) / max(r, 1.0) * h * fade * 0.05);
      }
      p = pn;
    }
  }
  if (!lost) {
    vec3 s = textureLod(uSky, normalize(v), 0.0).rgb;
    col += clear * s * 1.7;
  }
  col = col / (1.0 + 0.35 * max(col.r, max(col.g, col.b)));
  fragColor = vec4(min(col * 1.18, vec3(1.0)), 1.0);
}
`;

const SUN = (v: number): string => (v >= 1e6 ? `${Number((v / 1e6).toPrecision(2))} million` : String(Math.round(v)));

/** The waves as a detector draws them, up to now. */
class Trace {
  readonly root = el('figure', 'trace');
  private readonly canvas = document.createElement('canvas');
  constructor() {
    this.canvas.width = 560;
    this.canvas.height = 130;
    this.root.append(this.canvas, el('figcaption', '', 'The waves, as a detector would draw them'));
  }
  draw(t: number): void {
    const g = this.canvas.getContext('2d')!;
    const { width: w, height: h } = this.canvas;
    g.clearRect(0, 0, w, h);
    // the last seconds before now
    const span = 7;
    g.strokeStyle = 'rgba(200,214,240,0.9)';
    g.lineWidth = 2.2;
    g.beginPath();
    for (let x = 0; x <= w; x++) {
      const at = t - span * (1 - x / w);
      const y = h / 2 - (at < 0 ? 0 : wave(at)) * h * 0.44;
      if (x) g.lineTo(x, y);
      else g.moveTo(x, y);
    }
    g.stroke();
  }
}

export const holesShow =
  (id = 'first'): MakeShow =>
  (sky, renderer, camera) => {
    const m = MERGERS.find((x) => x.id === id) ?? MERGERS[0];
    const total = m.pair[0] + m.pair[1];
    const lost = total - m.left;
    const size = m.left / total;
    const [ra, rb] = m.pair.map((x) => x / total);
    const scene = new Scene();
    const uniforms: Record<string, IUniform> = {
      uNoise: { value: noiseVolume() }, uInvProj: { value: new Matrix4() }, uCamWorld: { value: new Matrix4() }, uCamPos: { value: new Vector3() },
      uA: { value: new Vector4() }, uB: { value: new Vector4() }, uRing: { value: new Vector4() }, uGas: { value: m.gas ? 1 : 0 }, uApart: { value: 1 }, uFlare: { value: 0 }, uTime: { value: 0 }, uT: { value: 0 }, uSky: { value: sky },
    };
    const mesh = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({ glslVersion: GLSL3, vertexShader: FULLSCREEN_V, fragmentShader: PAIR_F, depthTest: false, depthWrite: false, uniforms }));
    mesh.frustumCulled = false;
    scene.add(mesh);
    const trace = new Trace();
    const realHz = 7000 / total; // turns a second when they touch
    return {
      name: m.gas ? 'Two giant black holes' : 'Black holes colliding', seconds: 34, scene, from: new Vector3(-0.25, -0.34, -1), distance: (t) => 25 - 7 * Math.min(1, Math.max(0, (t - 8) / 14)), reach: [0.3, 2.2],
      choices: MERGERS.map((x) => ({ id: `holes:${x.id}`, label: x.label, on: x === m })),
      extra: trace.root,
      facts: [
        { label: 'Before', value: `${SUN(m.pair[0])} and ${SUN(m.pair[1])} Suns`, gen: false },
        { label: 'After', value: `${SUN(m.left)} Suns`, gen: false },
        { label: 'Turned into waves', value: `about ${Math.round(lost).toLocaleString('en-US')} Suns`, gen: false },
      ],
      stages: [
        { at: 0, title: 'Two black holes', text: `${SUN(m.pair[0])} and ${SUN(m.pair[1])} times as heavy as the Sun, circling each other${m.when ? `, ${m.when}` : ''}. ${m.gas ? 'Gas from the galaxies around them glows as it falls in.' : 'They’re black, so you only see how they bend the light of the stars behind them.'}` },
        { at: 8, title: 'Closer and closer', text: 'As they circle, they shake space itself, and that takes energy away. So they fall toward each other, faster and faster. The waves are drawn as faint blue rings; real ones can’t be seen.' },
        { at: 17, title: 'The last turns', text: m.gas ? 'Now they go round in minutes, at close to half the speed of light.' : `By now they go round about ${Number(realHz.toPrecision(1))} times a second, at close to half the speed of light.` },
        { at: MEET_S, title: 'They become one', text: m.gas ? 'For a moment, this gives off more power than all the stars in the universe put together. Almost all of it goes into waves.' : `In a fraction of a second, about ${Math.round(lost)} Suns’ worth of matter turns into waves. For that moment it gives off more power than all the stars in the universe put together.` },
        { at: 26, title: 'One black hole', text: `It rings like a bell, and then it’s quiet. ${m.found}` },
      ],
      notes: [
        `${m.gas ? 'The gas is invented. ' : ''}The end is slowed down about ${m.gas ? 'as much as fits' : 'a hundred times'}. The stars behind it are the real sky near the middle of our galaxy, so that there is something to bend. The sound goes up to the pitch the waves ${m.gas ? 'would have if they were from smaller holes' : 'really had'}.`,
      ],
      bangs: [MEET_S],
      tone: (t) => ({ hz: pitch(t, m.gas ? 260 : total), gain: 0.9 * loudness(t) * Math.min(1, t / 2) }),
      frame(t, time) {
        const d = apart(t);
        const a = turned(t);
        const met = t >= MEET_S;
        // each circles the point they balance on
        const [c, s] = [Math.cos(a), -Math.sin(a)];
        const grow = met ? Math.min(1, (t - MEET_S) / 0.16) : 0;
        (uniforms.uA.value as Vector4).set(c * d * rb, 0, s * d * rb, ra + (size - ra) * grow);
        (uniforms.uB.value as Vector4).set(-c * d * ra, 0, -s * d * ra, met && grow >= 1 ? 1e-4 : rb);
        const wobble = met ? 0.45 * Math.exp(-(t - MEET_S) / 0.7) : 0;
        (uniforms.uRing.value as Vector4).set(c, 0, s, wobble);
        uniforms.uApart.value = d;
        uniforms.uFlare.value = met ? 0.75 * Math.exp(-(t - MEET_S) / 2.5) : Math.min(0.6, turnRate(t) * 0.01);
        uniforms.uTime.value = time;
        uniforms.uT.value = t;
        seeFrom(uniforms, camera);
        trace.draw(t);
        renderer.render(scene, camera);
      },
      dispose() {
        mesh.geometry.dispose();
        (mesh.material as ShaderMaterial).dispose();
      },
    };
  };
