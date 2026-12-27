import { AdditiveBlending, BackSide, Color, FrontSide, Group, Mesh, Scene, ShaderMaterial, SphereGeometry, Vector3 } from 'three';
import { equatorialToScene, GALACTIC_CENTER_SCENE } from '../../core/coords';
import { FIRST_VOICE, NOW_YEAR, roughly, starsWithin, travelled } from '../../core/radioBubble';
import { LY_PER_PC } from '../../core/starPhysics';
import type { DecodedStars } from '../../data/decode';
import { mulberry32 } from '../../gen/rng';
import type { MakeShow } from '../showView';
import { ease, lines, starPoints, Tags } from './parts';
import { pickStars, properName, type Names } from './skyParts';

const SECONDS = 66;
/** scene units in a parsec, before the pull-out */
const K = 0.3;
/** the year shown `t` seconds in */
const yearAt = (t: number): number => {
  const keys: [number, number][] = [[0, FIRST_VOICE], [4, FIRST_VOICE], [14, 1936.6], [28, 1974.9], [42, NOW_YEAR], [SECONDS, NOW_YEAR]];
  let i = 1;
  while (i < keys.length - 1 && keys[i][0] < t) i++;
  const [[t0, y0], [t1, y1]] = [keys[i - 1], keys[i]];
  return y0 + (y1 - y0) * Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
};

const SHELL_V = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vN;
varying vec3 vP;
void main() {
  vN = normalize(mat3(modelMatrix) * normal);
  vec4 w = modelMatrix * vec4(position, 1.0);
  vP = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
  #include <logdepthbuf_vertex>
}`;
const SHELL_F = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 uColor;
uniform float uShow;
varying vec3 vN;
varying vec3 vP;
void main() {
  float mu = abs(dot(normalize(vN), normalize(cameraPosition - vP)));
  float rim = pow(1.0 - mu, 3.5);
  gl_FragColor = vec4(uColor * uShow * (0.035 + 0.75 * rim), 1.0);
  #include <logdepthbuf_fragment>
}`;

/** How far our broadcasts have travelled. */
export const radioShow = (stars: DecodedStars, names: Names): MakeShow => (_sky, renderer, camera) => {
  const scene = new Scene();
  scene.background = new Color(0.008, 0.01, 0.018);
  const world = new Group();
  scene.add(world);
  const near = pickStars(stars, (d) => d < 160 / LY_PER_PC);
  const points = starPoints(near.pos, near.color, near.mag);
  points.material.uniforms.uFloor.value = 0.1;
  world.add(points);
  const ball = new SphereGeometry(1, 96, 64);
  const shell = (color: Color): { group: Group; mat: ShaderMaterial } => {
    const mat = new ShaderMaterial({ vertexShader: SHELL_V, fragmentShader: SHELL_F, uniforms: { uColor: { value: color }, uShow: { value: 1 } }, transparent: true, depthWrite: false, blending: AdditiveBlending, side: FrontSide });
    const group = new Group();
    group.add(new Mesh(ball, mat));
    const inside = mat.clone();
    inside.side = BackSide;
    inside.uniforms = mat.uniforms;
    group.add(new Mesh(ball, inside));
    return { group, mat };
  };
  const voice = shell(new Color(0.36, 0.62, 1));
  const pictures = shell(new Color(0.5, 0.95, 0.8));
  world.add(voice.group, pictures.group);

  // the message sent from Arecibo to the star cluster M13
  const m13 = new Vector3(...equatorialToScene(250.42, 36.46, 1));
  const beam = lines([0, 0, 0, ...m13.toArray()], new Color(1, 0.86, 0.6), [0.35, 1]);
  world.add(beam);

  // the galaxy around it, for the end
  const r = mulberry32(1906);
  const n = 26000;
  const [gp, gc, gm] = [new Float32Array(n * 3), new Float32Array(n * 3), new Float32Array(n).fill(-3)];
  const bell = (): number => r() + r() + r() - 1.5;
  for (let i = 0; i < n; i++) {
    const core = i < n * 0.22;
    const R = core ? 2100 * Math.abs(bell()) + 200 : Math.min(17000, -3600 * Math.log(1 - r() * 0.985) + 900);
    const arm = core ? r() * 7 : Math.log(R / 1200) / Math.tan(0.215) + (Math.floor(r() * 4) * Math.PI) / 2 + bell() * (0.62 + 500 / R);
    const y = bell() * (core ? 700 * Math.exp(-R / 2600) : 160);
    gp.set([GALACTIC_CENTER_SCENE[0] + Math.cos(arm) * R, y, Math.sin(arm) * R], i * 3);
    const b = 0.35 + 0.65 * r();
    gc.set(core ? [b, 0.84 * b, 0.6 * b] : r() < 0.05 ? [b, 0.5 * b, 0.62 * b] : [0.62 * b, 0.74 * b, b], i * 3);
  }
  const galaxy = starPoints(gp, gc, gm);
  Object.assign(galaxy.material.uniforms.uFloor, { value: 0.06 });
  galaxy.visible = false;
  world.add(galaxy);

  const tags = new Tags();
  const us = tags.add('The Sun and us', new Vector3(), { ring: true, size: 15 });
  const sent = tags.add('A message to other stars', new Vector3(), { more: 'sent in 1974', show: 0 });
  const front = tags.add('The first radio voice', new Vector3(), { more: 'December 1906', show: 0 });
  const tv = tags.add('The first strong TV', new Vector3(), { more: '1936', show: 0 });
  const middle = tags.add('Middle of the galaxy', new Vector3(), { show: 0 });
  const known = near.index
    .map((i, k) => ({ name: names.get(i)?.name ?? '', at: new Vector3().fromArray(near.pos, k * 3), M: near.mag[k] }))
    .filter((s) => properName(s.name))
    .map((s) => ({ ...s, ly: s.at.length() * LY_PER_PC }))
    .filter((s) => s.ly < 121)
    .sort((a, b) => a.M + 5 * Math.log10(a.ly) - (b.M + 5 * Math.log10(b.ly)))
    .slice(0, 30)
    .map((s) => ({ ...s, tag: tags.add(s.name, new Vector3(), { more: String(Math.floor(FIRST_VOICE + s.ly)), show: 0 }) }));

  /** distance the pull-out has shrunk everything by */
  const shrink = (t: number): number => Math.exp(-Math.log(620) * ease((t - 48) / 12));
  const size = (t: number): number => (innerWidth < 760 ? 1.75 : 1) * (2.4 + travelled(FIRST_VOICE, yearAt(t)) * (K / LY_PER_PC) * 2.7);
  const v = new Vector3();
  return {
    name: 'Our radio bubble', seconds: SECONDS, scene, from: new Vector3(-0.35, -0.42, -1), distance: size, reach: [0.12, 5],
    clock: (t) => {
      const y = yearAt(t);
      const ly = travelled(FIRST_VOICE, y);
      return `${Math.floor(y)}. ${ly < 1 ? 'Just sent' : `${Math.floor(ly)} light-years out, about ${roughly(starsWithin(ly))} ${starsWithin(ly) < 1.5 ? 'star' : 'stars'} reached`}`;
    },
    stages: [
      { at: 0, title: 'The first voice on the air', text: 'On 24 December 1906 Reginald Fessenden is said to have read from the Bible and played the violin over the radio. Radio goes out in all directions at the speed of light, and never stops.' },
      { at: 5, title: 'A light-year every year', text: 'The names light up as the front gets to them. Next to each star is the year it was reached.' },
      { at: 14, title: 'Then came television', text: 'The Berlin Olympics of 1936 were among the first shows sent out strongly enough to leave the Earth. That’s the second, green shell.' },
      { at: 28, title: 'A message on purpose', text: 'In 1974 the big dish at Arecibo sent a picture made of ones and zeros toward the star cluster M13. It has 25,000 years to go.' },
      { at: 42, title: 'Where it is today', text: 'After 120 years our bubble is 240 light-years across, with about 17,000 stars in it. Anyone there who wanted to answer could only have been heard by now from half that far.' },
      { at: 49, title: 'And now the whole galaxy', text: 'The Milky Way is about 100,000 light-years wide. Our bubble is the dot in the ring. Almost nobody out there can have heard of us yet.' },
    ],
    notes: [
      'The signals get so weak on the way that our own best telescopes couldn’t pick up normal radio or TV even at the nearest stars.',
      'The stars are real, but most of those in the bubble are small and too faint to be in this catalogue. Their number comes from Gaia’s count. The galaxy at the end is a sketch.',
    ],
    frame(t, time) {
      const y = yearAt(t);
      const pc = travelled(FIRST_VOICE, y) / LY_PER_PC;
      const tvPc = travelled(1936.6, y) / LY_PER_PC;
      const small = shrink(t);
      const k = K * small;
      world.scale.setScalar(k);
      world.rotation.y = time * 0.012;
      points.material.uniforms.uPc.value = K; // stay as bright as they were
      points.material.uniforms.uReach.value = Math.max(0.01, pc);
      points.material.uniforms.uGain.value = 1 - ease((t - 48) / 6);
      points.visible = t < 54;
      voice.group.scale.setScalar(Math.max(1e-3, pc));
      pictures.group.scale.setScalar(Math.max(1e-3, tvPc));
      voice.mat.uniforms.uShow.value = Math.min(1, pc);
      pictures.mat.uniforms.uShow.value = 0.6 * Math.min(1, tvPc);
      const said = travelled(1974.87, y) / LY_PER_PC;
      beam.scale.setScalar(Math.max(1e-3, said));
      beam.material.uniforms.uShow.value = said > 0 ? 0.9 * small ** 0.2 : 0;
      const g = ease((t - 50) / 6);
      galaxy.visible = g > 0.01;
      galaxy.material.uniforms.uGain.value = g * 0.55;
      galaxy.material.uniforms.uPc.value = 1e-5; // seen from so far that all are equally faint
      scene.updateMatrixWorld();
      const gone = 1 - ease((t - 47.5) / 2.5);
      v.set(0.5, 0.82, 0.28).normalize();
      front.at.copy(v).multiplyScalar(pc).applyMatrix4(world.matrixWorld);
      front.show = ease((t - 5) / 2) * gone;
      tv.at.copy(v.set(-0.55, 0.8, 0.2).normalize()).multiplyScalar(tvPc).applyMatrix4(world.matrixWorld);
      tv.show = ease((t - 16) / 2) * gone;
      sent.at.copy(m13).multiplyScalar(said).applyMatrix4(world.matrixWorld);
      sent.show = ease((t - 29) / 2) * gone;
      middle.at.set(...GALACTIC_CENTER_SCENE).applyMatrix4(world.matrixWorld);
      middle.show = ease((t - 58) / 3);
      us.text = t > 53 ? 'Our bubble' : 'The Sun and us';
      for (const s of known) {
        s.tag.at.copy(s.at).applyMatrix4(world.matrixWorld);
        s.tag.show = s.at.length() < pc ? gone : 0;
      }
      renderer.render(scene, camera);
      tags.draw(camera);
    },
    dispose() {
      tags.dispose();
      ball.dispose();
      for (const s of [voice, pictures]) for (const m of s.group.children) ((m as Mesh).material as ShaderMaterial).dispose();
      for (const o of [points, beam, galaxy]) {
        o.geometry.dispose();
        o.material.dispose();
      }
      scene.clear();
    },
  };
};
