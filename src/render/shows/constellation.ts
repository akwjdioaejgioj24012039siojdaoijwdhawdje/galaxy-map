import { Color, Group, Matrix4, Quaternion, Scene, Vector3 } from 'three';
import { equatorialToScene } from '../../core/coords';
import { LY_PER_PC } from '../../core/starPhysics';
import { SHAPES } from '../../data/constellationShapes';
import type { DecodedStars } from '../../data/decode';
import { hipIndex } from '../../data/nightSky';
import type { MakeShow } from '../showView';
import { ease, lines, starPoints, Tags, type Tag } from './parts';
import { pickStars, properName, type Names } from './skyParts';

const FOV = 50;
/** how wide each one looks, for the lens (degrees) */
const WIDE: Record<string, number> = { Orion: 36, 'Big Dipper': 42, Cassiopeia: 28, Leo: 46, 'Southern Cross': 15 };
const NAMES: Record<string, string> = { Orion: 'Orion', 'Big Dipper': 'The Big Dipper', Cassiopeia: 'Cassiopeia', Leo: 'Leo, the Lion', 'Southern Cross': 'The Southern Cross' };
const ORDER = ['Orion', 'Big Dipper', 'Cassiopeia', 'Leo', 'Southern Cross'];
/** units from the Sun to the middle of the constellation */
const HOME = 10;
export const constellationId = (name: string): string => `constellation:${name.toLowerCase().replace(' ', '-')}`;

/** The numbers of a constellation: its stars, how far each is, the nearest and the farthest. */
export function constellationStars(name: string, stars: DecodedStars, names: Names): { hip: number; i: number; ly: number }[] {
  const shape = SHAPES.find((s) => s.name === name)!;
  const hips = [...new Set(shape.lines.flat())];
  const index = hipIndex(names, new Set(hips));
  return hips.flatMap((hip) => {
    const i = index.get(hip);
    return i === undefined ? [] : [{ hip, i, ly: Math.hypot(stars.pos[i * 3], stars.pos[i * 3 + 1], stars.pos[i * 3 + 2]) * LY_PER_PC }];
  });
}

/** A constellation as we see it, and then from the side. */
export const constellationShow = (version: string | undefined, stars: DecodedStars, names: Names): MakeShow => (_sky, renderer, camera) => {
  const name = ORDER.find((n) => constellationId(n).endsWith(`:${version}`)) ?? 'Orion';
  const its = constellationStars(name, stars, names);
  const at = (i: number): Vector3 => new Vector3().fromArray(stars.pos, i * 3);
  const mid = new Vector3();
  for (const s of its) mid.add(at(s.i).normalize());
  mid.normalize();
  const far = its.map((s) => s.ly).sort((a, b) => a - b);
  const [near, most] = [far[0], far[far.length - 1]];
  const pc = Math.exp(far.reduce((s, l) => s + Math.log(l / LY_PER_PC), 0) / far.length); // the usual distance
  const k = HOME / pc;

  // the constellation in front, the north of our sky up
  const north = new Vector3(...equatorialToScene(0, 90, 1));
  const east = new Vector3().crossVectors(mid, north).normalize();
  const up = new Vector3().crossVectors(east, mid);
  const upright = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(east, up, mid.clone().negate()).transpose());

  const scene = new Scene();
  scene.background = new Color(0.008, 0.01, 0.018);
  const turn = new Group();
  const group = new Group();
  group.quaternion.copy(upright);
  group.scale.setScalar(k);
  group.position.copy(mid).multiplyScalar(-pc * k).applyQuaternion(upright);
  turn.add(group);
  scene.add(turn);

  const own = new Set(its.map((s) => s.i));
  const seen = (d: number, M: number): boolean => M + 5 * Math.log10(Math.max(d, 0.1) / 10) < 6;
  const back = pickStars(stars, (d, M, i) => !own.has(i) && seen(d, M));
  const ours = pickStars(stars, (_d, _M, i) => own.has(i));
  const others = starPoints(back.pos, back.color, back.mag);
  const main = starPoints(ours.pos, ours.color, ours.mag);
  main.material.uniforms.uFloor.value = 1.7;
  for (const p of [others, main]) p.material.uniforms.uPc.value = k;
  const place = new Map(its.map((s) => [s.hip, s.i]));
  const pairs: number[] = [];
  for (const line of SHAPES.find((s) => s.name === name)!.lines)
    line.slice(1).forEach((b, j) => {
      const [p, q] = [place.get(line[j]), place.get(b)];
      if (p !== undefined && q !== undefined) pairs.push(...at(p).toArray(), ...at(q).toArray());
    });
  const figure = lines(pairs, new Color(0.55, 0.7, 1));
  // how we look at each star: straight lines from home
  const looks = lines(its.flatMap((s) => [0, 0, 0, ...at(s.i).toArray()]), new Color(0.5, 0.56, 0.68), its.flatMap(() => [0.9, 0.25]));
  group.add(others, main, figure, looks);

  const tags = new Tags();
  const home = tags.add('The Sun and us', new Vector3(), { ring: true, size: 15 });
  const marks: { tag: Tag; at: Vector3; proper: boolean }[] = [...its].sort((a, b) => Number(properName(names.get(b.i)!.name)) - Number(properName(names.get(a.i)!.name))).map((s) => {
    const n = names.get(s.i)!.name;
    const ly = `${Number(s.ly.toPrecision(2)).toLocaleString('en-US')} light-years`;
    return { tag: tags.add(properName(n) ? n : ly, new Vector3(), { more: properName(n) ? ly : undefined }), at: at(s.i), proper: properName(n) };
  });
  const lens = camera.fov;
  const round = (ly: number): string => Number(ly.toPrecision(2)).toLocaleString('en-US');
  return {
    name: 'Constellations fall apart', seconds: 44, scene, from: new Vector3(0, 0, -1),
    distance: (t) => HOME + 19 * ease((t - 12) / 17),
    reach: [0.3, 3],
    facts: [
      { label: 'Nearest star in it', value: `${round(near)} light-years`, gen: false },
      { label: 'Farthest', value: `about ${round(most)} light-years`, gen: false },
      { label: 'Stars drawn', value: (back.index.length + ours.index.length).toLocaleString('en-US'), gen: false },
    ],
    stages: [
      { at: 0, title: `${NAMES[name]} from Earth`, text: 'This is how it looks from home. All the stars here are real, about as many as you can see without a telescope on a very dark night.' },
      { at: 5, title: 'Join the dots', text: 'People have been drawing pictures in the sky for thousands of years. The stars look as if they sit side by side.' },
      { at: 12, title: 'Now fly sideways', text: 'We’re leaving the Sun and going round. Watch the shape.' },
      { at: 22, title: 'It falls apart', text: `Its stars have nothing to do with each other’s distance. The nearest one is ${round(near)} light-years from us, the farthest about ${round(most)}. The thin lines show how we look at each of them.` },
      { at: 33, title: 'It’s only a shape from here', text: 'Someone on a planet of another star has other constellations. Turn it with your mouse or finger until it looks like the one you know: there’s only one place where it does.' },
    ],
    notes: ['Every star is at its measured distance. For the far ones that can be off by a tenth or more.'],
    choices: ORDER.map((n) => ({ id: constellationId(n), label: NAMES[n], on: n === name })),
    frame(t) {
      const out = ease((t - 12) / 17);
      turn.rotation.set(0.28 * out, 1.3 * out + 0.25 * ease((t - 29) / 15), 0);
      camera.fov = FOV + (Math.min(FOV, WIDE[name] * (innerWidth < 760 ? 1.35 : 1)) - FOV) * (1 - ease((t - 11) / 9));
      camera.updateProjectionMatrix();
      figure.material.uniforms.uShow.value = 0.62 * ease((t - 4.5) / 3);
      looks.material.uniforms.uShow.value = 0.4 * ease((t - 15) / 6);
      scene.updateMatrixWorld();
      home.at.setFromMatrixPosition(group.matrixWorld);
      home.show = ease((t - 14) / 4);
      for (const m of marks) {
        m.tag.at.copy(m.at).applyMatrix4(group.matrixWorld);
        m.tag.show = m.proper ? ease((t - 5) / 3) : ease((t - 21) / 4) * 0.8;
      }
      renderer.render(scene, camera);
      tags.draw(camera);
    },
    dispose() {
      camera.fov = lens;
      camera.updateProjectionMatrix();
      tags.dispose();
      for (const o of [others, main, figure, looks]) {
        o.geometry.dispose();
        o.material.dispose();
      }
      scene.clear();
    },
  };
};
