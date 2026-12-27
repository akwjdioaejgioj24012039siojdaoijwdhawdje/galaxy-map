import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, Group, LineSegments, Scene, ShaderMaterial, Vector3 } from 'three';
import { lightAt, passAt, PASSES, RIDE_S, sinceText, SUN_LS } from '../../core/lightRide';
import { planetSeed, type PlanetClass } from '../../core/planetClass';
import { mulberry32 } from '../../gen/rng';
import { StarGlow, teffColor } from '../localSky';
import { PlanetObject } from '../planetMaterial';
import type { MakeShow, ShowStage } from '../showView';
import { ease, Tags } from './parts';

/** How each planet passes: kind, drawn radius, and how far to the side and up (units; a unit is a second of light). */
const LOOKS: Record<string, [PlanetClass, number, number, number]> = {
  Mercury: ['unknown-rocky', 1.5, -5, 0.6], Venus: ['unknown-rocky', 2.6, -6.5, 0.3], Earth: ['temperate-rocky', 2.7, -6.5, 0.4], Mars: ['unknown-rocky', 1.9, 5, 0.6],
  Jupiter: ['gas-giant', 6.5, -11, 1], Saturn: ['gas-giant', 5, -11, -1.5], Uranus: ['ice-giant', 4, -9, 0.6], Neptune: ['ice-giant', 3.9, -9, 0.4],
};
export const LIGHT_PLANETS = Object.keys(LOOKS);
const TELLS: Record<string, string> = {
  Mercury: 'Three minutes in, and you’re only at the first planet. Nothing in the universe can go faster than this.',
  Venus: 'Six minutes. It’s almost as large as the Earth, and hot enough to melt lead.',
  Earth: 'The sunlight on your face left the Sun 8 minutes and 19 seconds ago. If the Sun went out, that’s how long it would take you to notice.',
  Mars: 'Almost 13 minutes. That’s why nobody can steer a Mars rover live: every command takes minutes to get there.',
  Jupiter: 'After 43 minutes. From here on it’s mostly nothing.',
  Saturn: 'An hour and 19 minutes. The rings are 270,000 km wide and mostly only about 10 metres thick.',
  Uranus: 'Two hours and 40 minutes. Voyager 2 is the only spacecraft that has ever been here.',
  Neptune: 'Four hours and 10 minutes to the last planet. Look back: the Sun is still by far the brightest star.',
  'Voyager 1': 'A whole day. This is as far as anything we made has got, and it took almost 50 years.',
  'Proxima Centauri': 'More than four years to the very nearest star. To cross the Milky Way you’d need 100,000. Space is big, and light is slow.',
};
const REAL_S = 505;

const DUST_V = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute float aEnd;
uniform float uGone, uLong;
varying float vB;
void main() {
  vec3 p = position;
  p.z = mod(p.z + uGone, 240.0) - 180.0;
  vB = smoothstep(-180.0, -90.0, p.z) * (1.0 - smoothstep(30.0, 60.0, p.z)) * (1.0 - 0.8 * aEnd);
  p.z -= aEnd * uLong;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  #include <logdepthbuf_vertex>
}`;
const DUST_F = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform float uShow;
varying float vB;
void main() {
  gl_FragColor = vec4(vec3(0.62, 0.72, 0.9) * vB * uShow, 1.0);
  #include <logdepthbuf_fragment>
}`;

/** Leave the Sun together with its light. */
export const lightShow = (version?: string): MakeShow => (sky, renderer, camera) => {
  const real = version === 'real';
  const seconds = real ? REAL_S : RIDE_S;
  const at = (t: number): number => (real ? SUN_LS + 1 + t : lightAt(t));
  const scene = new Scene();
  scene.background = sky;
  scene.backgroundIntensity = 0.4;
  const world = new Group();
  scene.add(world);
  const white = new Color(1, 0.96, 0.86);
  const sun = new StarGlow(white, SUN_LS, SUN_LS * 4);
  const next = new StarGlow(teffColor(2990), 0.4, 3);
  const planets = LIGHT_PLANETS.map((name) => {
    const [cls, r, x, y] = LOOKS[name];
    const o = new PlanetObject(cls, planetSeed(name), { solarName: name, segments: 96, detail: 1 });
    o.group.scale.setScalar(r);
    o.group.position.set(x, y, 0);
    world.add(o.group);
    return { name, o, ls: PASSES.find((p) => p.name === name)!.at, r };
  });
  const r = mulberry32(299_792);
  const n = 420;
  const [pos, end] = [new Float32Array(n * 6), new Float32Array(n * 2)];
  for (let i = 0; i < n; i++) {
    const a = r() * 6.283;
    const far = 4 + 46 * r();
    const p = [Math.cos(a) * far, Math.sin(a) * far, r() * 240];
    pos.set([...p, ...p], i * 6);
    end[i * 2 + 1] = 1;
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('aEnd', new BufferAttribute(end, 1));
  const mat = new ShaderMaterial({ vertexShader: DUST_V, fragmentShader: DUST_F, uniforms: { uGone: { value: 0 }, uLong: { value: 1 }, uShow: { value: 0.4 } }, transparent: true, depthWrite: false, blending: AdditiveBlending });
  const dust = new LineSegments(g, mat);
  dust.frustumCulled = false;
  world.add(sun.group, next.group, dust);
  const tags = new Tags();
  const sunTag = tags.add('The Sun', new Vector3(), { size: 15, under: true });
  const nextTag = tags.add('Proxima Centauri', new Vector3(), { size: 15, under: true, show: 0 });
  const probe = tags.add('Voyager 1', new Vector3(), { dot: 3, size: 15, show: 0 });
  const names = planets.map((p) => tags.add(p.name, new Vector3(), { size: 15, under: true }));
  const stages: ShowStage[] = [
    { at: 0, title: real ? 'At its real speed' : 'You are a ray of light', text: real ? 'No tricks: this is how fast light goes. It takes over three minutes to the first planet and 8 minutes 19 seconds to Earth. Look around, or wind forward if you must.' : 'You leave the Sun at 299,792 km a second. In one second you could go round the Earth seven times.' },
    ...PASSES.filter((p) => !real || p.at < 505).map((p, i) => ({ at: real ? p.at - 6 : passAt(i) - 1, title: p.name, text: TELLS[p.name] })),
  ];
  // look back at the Sun, then ahead, and back once more past the last planet
  const [away, again, ahead] = real ? [[8, 14], [-2, -1], [-2, -1]] : [[2.4, 5], [passAt(7) + 2.4, passAt(7) + 4.4], [passAt(8) + 2.6, passAt(8) + 4.6]];
  const between = ([a, b]: number[], t: number): number => ease((t - a) / (b - a));
  const facing = (t: number): number => Math.PI * (real ? between(away, t) : between(away, t) + between(again, t) + between(ahead, t));
  const toSun = new Vector3();
  let gone = 0;
  let last = -1;
  return {
    name: 'Riding on light', seconds, scene, stages, from: new Vector3(0.12, -0.14, 1),
    distance: () => 9, reach: [0.3, 5],
    clock: (t) => `${sinceText(at(t))} since you left the Sun`,
    facts: [
      { label: 'Speed', value: '299,792 km/s', gen: false },
      { label: 'Once round the Earth', value: '0.13 seconds', gen: false },
      { label: 'To the Moon', value: '1.3 seconds', gen: false },
    ],
    notes: [real ? 'The planets are drawn much larger and closer to your path, or you’d never see them.' : 'The times are right, but the ride between the planets is sped up more and more. The planets are drawn much larger and closer to your path, or you’d never see them.', 'It’s how far light gets, not what you’d see: for light itself no time passes at all.'],
    choices: [
      { id: 'light', label: 'Sped up', on: !real },
      { id: 'light:real', label: 'At its real speed', on: real },
    ],
    frame(t, time, dt) {
      const ls = at(t);
      const turn = facing(t);
      world.rotation.y = turn;
      scene.backgroundRotation.set(0, turn, 0);
      world.updateMatrixWorld();
      const fast = last < 0 || dt <= 0 ? 0 : Math.max(0, (ls - last) / dt);
      last = ls;
      // the way ahead is -z. Dust shows the speed, up to a point
      const shown = Math.min(150, fast);
      gone += shown * dt;
      mat.uniforms.uGone.value = gone % 240;
      mat.uniforms.uLong.value = 0.4 + shown * 0.09;
      mat.uniforms.uShow.value = 0.3 + 0.35 * Math.min(1, shown / 60);
      const d = Math.min(2500, ls);
      sun.group.position.set(0, 0, d);
      const size = (SUN_LS * d) / ls;
      sun.set(white, Math.max(size, 0.0004 * d), size * 3.4 + d * 0.022);
      sun.update(time);
      sunTag.at.set(0, -Math.max(size, 0.012 * d), d);
      sunTag.show = ls > 30 ? 1 : 0;
      planets.forEach(({ o, ls: p, r: big }, i) => {
        const z = ls - p - 5 - big * 1.9;
        o.group.visible = z > -3000 && z < 700;
        names[i].show = 0;
        if (!o.group.visible) return;
        o.group.position.z = z;
        o.setLight(toSun.set(0, 0, ls).sub(o.group.position).transformDirection(world.matrixWorld), white);
        o.update(dt, time, 0.05);
        names[i].at.set(o.group.position.x, o.group.position.y - big, z);
        names[i].show = Math.min(1, Math.max(0, 1.3 - Math.abs(z) / 260));
      });
      const v1 = ls - PASSES[8].at;
      probe.at.set(-3, 1, v1 * 0.4);
      probe.show = Math.abs(v1) < 300 ? 1 - Math.abs(v1) / 300 : 0;
      const left = Math.max(0, PASSES[9].at - ls);
      next.group.visible = !real && left < 40_000;
      if (next.group.visible) {
        next.group.position.set(-6, 0.5, -8 - left);
        next.set(teffColor(2990), 1.7, 6.5);
        next.update(time);
      }
      nextTag.at.set(-6, -1.4, -8 - left);
      nextTag.show = next.group.visible ? 1 : 0;
      for (const tag of tags.list) tag.at.applyMatrix4(world.matrixWorld);
      renderer.render(scene, camera);
      tags.draw(camera);
    },
    dispose() {
      tags.dispose();
      for (const p of planets) p.o.dispose();
      sun.dispose();
      next.dispose();
      g.dispose();
      mat.dispose();
      scene.clear();
    },
  };
};
