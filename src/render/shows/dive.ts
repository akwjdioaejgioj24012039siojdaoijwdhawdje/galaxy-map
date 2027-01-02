import {
  BufferAttribute, BufferGeometry, Color, CustomBlending, DoubleSide, Float32BufferAttribute, GLSL3, Group, InstancedBufferAttribute, InstancedBufferGeometry, Matrix4, Mesh, OneFactor, OneMinusSrcAlphaFactor,
  PerspectiveCamera, Points, Scene, ShaderMaterial, Vector2, Vector3, Vector4,
} from 'three';
import { daylightAt, depthAt, DIVES, pressureAt, smoothWay, warmthAt, wayDown, type DiveId } from '../../core/dive';
import { SPAN, type SeaFloor } from '../../data/ocean';
import { mulberry32 } from '../../gen/rng';
import { el } from '../../ui/plain';
import { CLEAR_F, CLOUD_F, CLOUD_V, MOVE, PORT_F, RELIEF_F, RELIEF_V, SEA_F, SEA_V, SILT, SNOW_F, SNOW_V, SOLID_F, SOLID_V, waveAt } from '../deepShaders';
import { noiseVolumeSmooth } from '../noiseTexture';
import { amphipod, dumbo, Flesh, giantSquid, jellyfish, manta, reefFish, seaCucumber, snailfish, spermWhale } from '../seaLife';
import type { MakeShow, ShowStage } from '../showView';
import { LAMPS_AT, submersible } from '../submersible';
import { BOW, bowTop, flock, mud, mudAt, rough, STERN, STERN_LONG, titanicWreck } from '../wreck';
import { ease, lines, Tags } from './parts';

const TEXT: Record<DiveId, [number, string, string][]> = {
  mariana: [
    [0, 'Over the deepest place on Earth', 'The western Pacific, south-west of Guam. Under you are almost 11 kilometres of water. A submersible for two people is ready to go down.'],
    [12, 'Into the blue', 'Most of the life you know from films is up here, where the sun shines. Red light is swallowed first: look how the orange stripe turns brown.'],
    [36, 'Twilight', 'Below 200 metres there’s too little light for plants. Jellyfish drift by, and sparks flash in the dark: most animals down here can make their own light.'],
    [53, 'Deeper than any diver', 'The deepest that anyone has dived with a tank on their back is 332 metres. Here only hunters go on: a sperm whale can hold its breath for an hour or more.'],
    [67, 'The giant squid', 'Its eyes are about as big as a football, to catch the last bit of light. Nobody had filmed one alive at this depth until 2012.'],
    [79, 'No more daylight', 'From 1,000 metres down it’s night forever. The submersible’s ten lamps are the only light, and they reach no further than a house is wide.'],
    [93, 'As deep as the Titanic', 'About 3,800 metres, and that is only a third of the way. A dumbo octopus flaps by with fins that look like ears.'],
    [110, 'Into the trench', 'Below 6,000 metres there is hardly any sea floor left in the world, only trenches like this one. Here one part of the Earth’s crust slides under another.'],
    [122, 'The last fish', 'The Mariana snailfish has been caught down to about 8,000 metres. Further down, its body couldn’t take the pressure.'],
    [136, 'Mount Everest would fit', 'Put the highest mountain in the trench, and its top would still be two kilometres under water.'],
    [154, 'Challenger Deep', '10,935 metres, the bottom of the world. The first two people got here in 1960. The floor is soft yellowish mud, and it’s alive: sea cucumbers graze on it, and amphipods come for anything that falls down.'],
  ],
  titanic: [
    [0, 'Over the wreck', 'The North Atlantic, 600 km off Newfoundland. On 15 April 1912 the Titanic sank here. More than 1,500 people died.'],
    [11, 'Down', 'It takes a submersible more than an hour to get there. The ship’s bow took only minutes.'],
    [27, 'Twilight', 'Below 200 metres it gets dark fast. Sparks flash in the water: animals that make their own light.'],
    [50, 'No more daylight', 'From here on it’s night, and just above freezing. Nobody knew exactly where the wreck was until 1 September 1985.'],
    [82, 'The bow', '3,800 metres. It hit the mud so hard that it ploughed in 18 metres, up to its anchors. What hangs from it like icicles is rust, made by bacteria that eat the iron.'],
    [104, 'Over the forecastle', 'Anchor chains, winches and the crane still stand in their places. A piece of the railing on the left fell off a few years ago.'],
    [118, 'The bridge', 'The mast came down on it. Of the bridge itself only the bronze post that held the wheel is left. Behind it, a hole shows where the first funnel was.'],
    [131, 'The grand staircase', 'The famous stairs are gone, but their shaft is open, and small robots have gone down it into the rooms.'],
    [143, 'Where the ship broke', 'The ship tore in two as it sank. Behind here the decks lie on each other, and you look at the boilers inside.'],
    [158, 'Between the two halves', '600 metres of sea floor, strewn with coal, plates and pieces of the ship. The heavy boilers fell straight down.'],
    [174, 'The stern', 'It spun as it sank and was crushed by the water and the landing. The two engines at its front still stand, as high as a three-floor house.'],
    [192, 'A grave', 'Bacteria and currents are slowly eating the wreck. One day there will be only a stain of rust here.'],
  ],
};

/** The way round the wreck: second, where the submersible is (wreck metres), where it looks. */
const TOUR: readonly (readonly [number, number, number, number, number, number, number])[] = [
  [84, -58, 21, 26, 4, 4, 0], [92, -34, 11, 14, 2, 4, 0], [100, -23, 8.5, 8, 2, 4.5, 0], [106, -11, 13, 11, 8, 6, 0], [112, 8, 15.5, 12, 22, 7, 0], [119, 34, 18, 10, 54, 10, 0], [126, 58, 21.5, -8, 68, 15, 2], [133, 84, 23.5, -11, 100, 14, 0],
  [140, 108, 24, -6, 121, 15, 0], [147, 145, 17, -20, 139, 6, -2], [154, 159, 8.5, -11, 138, 3, -1], [160, 190, 7, 12, 260, 2, 30], [169, STERN - 92, 8, 46, STERN - 48, 2, 68], [177, STERN - 21, 10, 15, STERN + 6, 6, 0], [185, STERN + 20, 19, 31, STERN + 40, 7, 0],
  [194, STERN + 84, 14, 32, STERN + 97, 5, 7], [208, STERN + 112, 11, 29, STERN + 97, 4, 6],
];
/** Where the view is from: second, angle round the submersible (0: in front of its windows, half a turn: behind it), radians higher, how near. */
const VIEW: Record<DiveId, readonly (readonly [number, number, number, number])[]> = {
  mariana: [[0, -0.75, 0.02, 1.15], [9, -0.75, 0.02, 1.05], [14, -0.7, 0.1, 1.1], [22, -0.5, -0.1, 1.25], [34, -0.75, -0.2, 1.15], [46, -0.6, 0, 0.95], [60, -0.95, 0.04, 1.6], [72, -0.8, 0.06, 1.35], [84, -0.5, 0.1, 1], [95, -0.7, 0.05, 0.85], [112, -1.1, 0.3, 1.2], [126, -0.75, 0.02, 0.85], [140, -0.4, 0.1, 1.1], [158, -0.65, 0.1, 0.8], [186, -0.25, 0.08, 0.6]],
  titanic: [[0, -0.75, 0.02, 1.15], [8, -0.75, 0.02, 1.05], [14, -0.65, 0.12, 1.1], [30, -0.5, 0, 1], [56, -0.6, 0.1, 1], [66, -0.7, 0.1, 1.05], [80, 2.45, 0.06, 2.2], [100, 2.35, -0.02, 2.2], [108, 2.5, 0.2, 2.2], [120, 2.55, 0.22, 2.3], [134, 2.5, 0.28, 2.3], [146, 2.55, 0.12, 2.2], [156, 2.6, 0.06, 2], [165, 2.6, 0.1, 1.8], [177, 2.45, 0.1, 2.3], [188, 2.5, 0.16, 2.5], [208, 2.35, 0.1, 2.4]],
};
type Seat = 'beside' | 'inside' | 'drained';
const SEATS: [Seat, string][] = [['beside', 'Beside it'], ['inside', 'Through the window'], ['drained', 'Without the water']];
/** heights are drawn this much taller in the view without water */
const TALLER = 4;
const SNOW = 2600;
/** the camera stays so far from the middle of the submersible */
const HULL = 3.3;
const rad = Math.PI / 180;

interface Guest {
  mesh: Mesh<BufferGeometry, ShaderMaterial>;
  /** it is there between these seconds, and nearest in the middle */
  from: number;
  to: number;
  /** -1..1 on its way past: where it is, and the turn about the vertical */
  way(k: number, t: number): [x: number, y: number, z: number, turn: number, pitch?: number];
  /** a small one is drawn close to the camera, which then lights it */
  small?: number;
  /** a big one gets light of its own, reaching so far */
  lit?: number;
}

export const diveShow = (id: DiveId, floor: SeaFloor): MakeShow => (_sky, renderer, camera) => {
  const dive = DIVES[id];
  const wreckDive = id === 'titanic';
  const scene = new Scene();
  const eye = new PerspectiveCamera();
  eye.matrixAutoUpdate = true;
  const rnd = mulberry32(wreckDive ? 3800 : 10935);

  const u = {
    uNoise: { value: noiseVolumeSmooth() }, uTime: { value: 0 }, uDepth: { value: 0 }, uRough: { value: wreckDive ? 0.62 : 0.34 }, uDown: { value: new Vector3() }, uWater: { value: new Vector3() }, uClear: { value: new Vector3(0.09, 0.035, 0.022) },
    uSun: { value: new Vector3(...(wreckDive ? [0.5, 0.5, -0.7] : [0.42, 0.74, -0.52])).normalize() }, uGrey: { value: wreckDive ? 1 : 0 }, uLampAt: { value: new Vector3() }, uLampDir: { value: new Vector3(0, 0, 1) }, uLamp: { value: 0 }, uFlood: { value: new Vector2() }, uFloodAt: { value: new Vector3() },
    uRayF: { value: new Vector3() }, uRayX: { value: new Vector3() }, uRayY: { value: new Vector3() }, uPx: { value: 0.001 }, uShift: { value: new Vector3() }, uBox: { value: 24 }, uSize: { value: 800 }, uSparks: { value: 0 }, uView: { value: new Vector2(1, 1) }, uBeam: { value: 1 },
  };
  const see = (vertexShader: string, fragmentShader: string, more: object = {}, uniforms: object = {}): ShaderMaterial => new ShaderMaterial({ glslVersion: GLSL3, vertexShader, fragmentShader, uniforms: { ...u, ...uniforms }, ...more });
  const clear = { transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor };
  const solid = (o: { move?: number; swim?: number[]; flock?: boolean; clear?: number; fades?: boolean } = {}): ShaderMaterial =>
    see(SOLID_V, o.clear === undefined ? SOLID_F : CLEAR_F, { side: DoubleSide, defines: { ...(o.flock ? { FLOCK: 1 } : {}), ...(o.fades ? { FADES: 1 } : {}) }, ...(o.clear === undefined ? {} : clear) }, { uMode: { value: o.move ?? 0 }, uSwim: { value: new Vector4(...(o.swim ?? [0, 0, 0, 1])) }, uShow: { value: 1 }, uGlass: { value: 0 }, uFill: { value: new Vector2(0, 1) }, uOwn: { value: o.clear ?? 0 } });
  const all: { dispose(): void }[] = [];
  const put = <G extends BufferGeometry, M extends ShaderMaterial>(g: G, m: M, to: Group | Scene = scene): Mesh<G, M> => {
    const mesh = new Mesh(g, m);
    mesh.frustumCulled = false;
    to.add(mesh);
    all.push(g, m);
    return mesh;
  };

  const wide = new BufferGeometry().setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const sea = put(wide, see(SEA_V, SEA_F, { depthWrite: false }));
  sea.renderOrder = 2; // only where nothing else is

  // --- the submersible ------------------------------------------------------------------------------
  const sub = new Group();
  scene.add(sub);
  const body = put(submersible(), solid(), sub);
  // it goes over the sea, which hides the part under water
  Object.assign(body.material, clear, { depthWrite: true });
  body.renderOrder = 3;

  // --- the sea floor -----------------------------------------------------------------------------------
  const ground = new Group();
  scene.add(ground);
  const wreck = wreckDive ? titanicWreck() : null;
  let low: Mesh[] = [];
  if (wreck) {
    const rust = solid();
    const many = solid({ flock: true });
    low = [
      put(mud(-130, BOW + 110, 100, 2.5), solid(), ground), put(mud(BOW + 110, STERN - 130, 100, 6), solid(), ground), put(mud(STERN - 130, STERN + STERN_LONG + 130, 130, 2.5), solid(), ground),
      put(wreck.bow, rust, ground), put(wreck.stern, rust, ground), put(wreck.rust, many, ground), put(wreck.bits, many, ground), put(wreck.plates, many, ground),
    ];
    low.forEach((m, i) => (m.renderOrder = i < 3 ? 1 : 0)); // the mud last: much of it is behind the wreck
  } else {
    const f = new Flesh(SILT);
    const flat = (x: number, z: number): number => (1.5 * rough(x * 0.03, z * 0.03) + 0.5 * rough(x * 0.13, z * 0.13)) * ease((Math.hypot(x, z) - 1.5) / 14) + 0.035 * rough(x * 1.1, z * 1.1);
    // finer under the submersible
    const out = (k: number): number => Math.sign(k) * (4 * Math.abs(k) + 86 * Math.abs(k) ** 3);
    f.grid(150, 150, (a, b) => { const [x, z] = [out(a * 2 - 1), out(b * 2 - 1)]; return [x, flat(x, z), z]; }, () => [0.62, 0.55, 0.38]);
    low = [put(f.build(3), solid(), ground)];
    const place = (one: BufferGeometry, n: number, near: number, far: number, lift: number, size: [number, number], move: number, swim: number[]): void => {
      const [a, t]: number[][] = [[], []];
      for (let i = 0; i < n; i++) {
        const [w, r] = [rnd() * 6.283, near + (far - near) * rnd() ** 0.8];
        const [x, z] = [Math.cos(w) * r, Math.sin(w) * r];
        const s = size[0] + (size[1] - size[0]) * rnd();
        a.push(x, flat(x, z) + lift * rnd() ** 2 + 0.005, z, rnd());
        t.push(s, s, s, rnd() * 6.283);
      }
      const g = flock(one, new Float32Array(a), new Float32Array(t));
      low.push(put(g, solid({ flock: true, move, swim }), ground));
      all.push(one);
    };
    place(seaCucumber(), 46, 1.9, 13, 0, [0.9, 1.9], MOVE.still, [0, 0, 0, 1]);
    place(amphipod(), 130, 1.3, 6, 0.9, [0.8, 1.9], MOVE.fish, [0.004, 3, 9, 0.05]);
  }
  // silt that the thrusters stir up
  const quad = new InstancedBufferGeometry();
  quad.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  quad.setIndex([0, 1, 2, 0, 2, 3]);
  const PUFFS = 26;
  const at = new InstancedBufferAttribute(new Float32Array(PUFFS * 4), 4);
  const look = new InstancedBufferAttribute(new Float32Array(PUFFS * 2), 2);
  quad.setAttribute('aAt', at);
  quad.setAttribute('aLook', look);
  const silt = put(quad, see(CLOUD_V, CLOUD_F, clear));
  silt.renderOrder = 4;
  const dice = Array.from({ length: PUFFS }, () => [rnd(), rnd(), rnd()] as const);

  const specks = new BufferGeometry().setAttribute('position', new BufferAttribute(Float32Array.from({ length: SNOW * 3 }, () => rnd()), 3));
  const snow = new Points(specks, see(SNOW_V, SNOW_F, { ...clear, depthTest: true }));
  snow.frustumCulled = false;
  snow.renderOrder = 5;
  scene.add(snow);
  all.push(specks, snow.material);

  // --- animals -----------------------------------------------------------------------------------------
  const guests: Guest[] = [];
  const invite = (g: BufferGeometry, m: ShaderMaterial, from: number, to: number, way: Guest['way'], small?: number, lit?: number): void => {
    const mesh = put(g, m);
    mesh.visible = false;
    if (m.transparent) mesh.renderOrder = 3;
    guests.push({ mesh, from, to, way, small, lit });
  };
  const school = (from: number, to: number, x: number, y: number, z: number, turn: number): void => {
    const n = 150;
    const [a, t] = [new Float32Array(n * 4), new Float32Array(n * 4)];
    for (let i = 0; i < n; i++) {
      const [p, q, r] = [rnd() + rnd() + rnd() - 1.5, rnd() + rnd() + rnd() - 1.5, rnd() + rnd() + rnd() - 1.5];
      a.set([p * 4.2, q * 1.9 + 0.25 * Math.sin(p * 3), r * 2.2, rnd()], i * 4);
      const s = 0.85 + 0.4 * rnd();
      t.set([s, s, s, (rnd() - 0.5) * 0.35], i * 4);
    }
    const one = reefFish();
    all.push(one);
    invite(flock(one, a, t), solid({ fades: true, flock: true, move: MOVE.fish, swim: [0.035, 3.2, 11, 0.27] }), from, to, (k, s) => [x * k, y + 0.5 * Math.sin(s * 0.6), z + 2 * k * k, turn]);
  };
  const jelly = (from: number, to: number, r: number, long: number, c: [number, number, number], d: [number, number, number], x: number, z: number, own: number): void =>
    invite(jellyfish(r, long, c, d), solid({ fades: true, move: MOVE.bell, swim: [0.1, 5, 2.1, long], clear: own }), from, to, (k, s) => [x + 0.3 * Math.sin(s * 0.3), 1.5 + 4.5 * k + 8 * k ** 5, z, s * 0.05]);
  if (!wreckDive) {
    school(11, 31, 15, 0.6, -5.5, 0);
    invite(manta(), solid({ fades: true, move: MOVE.wings, swim: [0.55, 1.6, 1.9, 2] }), 15, 37, (k) => [-13 * k, 1.2 + 2.6 * k, -7 + 3.4 * k * k, Math.PI + 0.25 * k, 0.1]);
    jelly(36, 56, 0.32, 2.3, [0.95, 0.5, 0.42], [1, 0.72, 0.5], 3.6, -2.5, 0.3);
    jelly(39, 58, 0.2, 1.5, [0.5, 0.75, 1], [0.7, 0.85, 1], -2.9, -3.6, 0.55);
    jelly(41, 60, 0.26, 1.7, [0.95, 0.6, 0.8], [1, 0.8, 0.9], 1.2, -6.5, 0.4);
    invite(spermWhale(), solid({ fades: true, move: MOVE.whale, swim: [2.3, 2.6, 1.15, 15] }), 52, 69, (k) => [25 * k, 4.4 - 3.5 * k, -6.5 + 3 * k * k, -0.14, -0.14], undefined, 15);
    invite(giantSquid(), solid({ fades: true, move: MOVE.arms, swim: [0.3, 4, 1.7, 6] }), 66, 83, (k) => [-13 * k + 1, 2.9 + 1.6 * k, -2, Math.PI - 0.3 * k, 0.08], undefined, 8);
    invite(dumbo(), solid({ fades: true, move: MOVE.dumbo, swim: [0.75, 3, 3.1, 0.25] }), 92, 109, (k, s) => [0.5 * k, 0.05 + 0.1 * Math.sin(s * 3.1) + 0.25 * k, 0, -1 - 0.5 * k], 1.9);
    invite(snailfish(), solid({ fades: true, move: MOVE.fish, swim: [0.032, 3.4, 5.5, 0.25] }), 121, 136, (k, s) => [-0.55 * k, 0.02 * Math.sin(s), 0, Math.PI - 0.35 * k], 0.85);
  } else {
    jelly(27, 46, 0.3, 2.2, [0.95, 0.5, 0.42], [1, 0.72, 0.5], 3.2, -2.6, 0.3);
    jelly(31, 51, 0.19, 1.4, [0.5, 0.75, 1], [0.7, 0.85, 1], -2.9, -3.4, 0.55);
    invite(dumbo(), solid({ fades: true, move: MOVE.dumbo, swim: [0.75, 3, 3.1, 0.25] }), 52, 67, (k, s) => [0.5 * k, 0.05 + 0.1 * Math.sin(s * 3.1) + 0.25 * k, 0, -1 - 0.5 * k], 1.9);
  }

  // --- without the water ---------------------------------------------------------------------------------
  const dry = new Scene();
  dry.background = new Color(0.018, 0.028, 0.055);
  const n = floor.size;
  const km = (i: number): number => (i / (n - 1) - 0.5) * SPAN;
  // the deepest or nearest spot of the data, close to the middle
  let spot = [(n - 1) / 2, (n - 1) / 2];
  if (!wreckDive) {
    let least = 0;
    for (let j = 112; j < 144; j++) for (let i = 112; i < 144; i++) if (floor.height[j * n + i] < least) [least, spot] = [floor.height[j * n + i], [i, j]];
  }
  const relief = new BufferGeometry();
  {
    const p = new Float32Array(n * n * 3);
    const deep = new Float32Array(n * n);
    let [min, max] = [Infinity, 0];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const h = Math.min(0, floor.height[j * n + i]);
      p.set([km(i), (h / 1000) * TALLER, km(j)], (j * n + i) * 3);
      deep[j * n + i] = -h;
      min = Math.min(min, -h);
      max = Math.max(max, -h);
    }
    const index: number[] = [];
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const a = j * n + i; index.push(a, a + n, a + 1, a + 1, a + n, a + n + 1); }
    relief.setAttribute('position', new BufferAttribute(p, 3));
    relief.setAttribute('aDeep', new BufferAttribute(deep, 1));
    relief.setIndex(index);
    relief.computeVertexNormals();
    const m = new Mesh(relief, see(RELIEF_V, RELIEF_F, { side: DoubleSide }, { uRange: { value: new Vector2(wreckDive ? 0 : min, max) } }));
    dry.add(m);
    all.push(relief, m.material);
  }
  const [cx, cz] = [km(spot[0]), km(spot[1])];
  const bottom = (-dive.floor / 1000) * TALLER;
  const rope = lines([cx, 0, cz, cx, bottom, cz], new Color(0.9, 0.95, 1), [0.5, 0.5]);
  const top = lines([-130, 0, -130, 130, 0, -130, 130, 0, -130, 130, 0, 130, 130, 0, 130, -130, 0, 130, -130, 0, 130, -130, 0, -130], new Color(0.35, 0.6, 0.8), new Array(8).fill(0.5));
  // the sea's surface round the way down
  const ring: number[] = [];
  for (let i = 0; i < 64; i++) for (const k of [i, i + 1]) ring.push(cx + 5 * Math.cos((k / 64) * 6.2832), 0, cz + 5 * Math.sin((k / 64) * 6.2832));
  const hoop = lines(ring, new Color(0.9, 0.95, 1));
  dry.add(rope, top, hoop);
  all.push(rope.geometry, rope.material, top.geometry, top.material, hoop.geometry, hoop.material);

  const port = new Mesh(wide, see(SEA_V, PORT_F, { ...clear, depthTest: false }, { uShow: { value: 1 }, uMid: { value: new Vector2() } }));
  port.frustumCulled = false;
  port.renderOrder = 20;
  port.visible = false;
  scene.add(port);
  all.push(port.material);

  // --- the panel -----------------------------------------------------------------------------------------
  let seat: Seat = 'beside';
  const perch = new Map<Guest, Vector3>();
  let sat: [number, number] | null = null;
  let show: ReturnType<MakeShow> | null = null;
  const more = el('div');
  const seats = el('div', 'show-jumps seats');
  const buttons = SEATS.map(([s, label]) => {
    const b = el('button', '', label);
    b.addEventListener('click', () => sit(s));
    seats.append(b);
    return b;
  });
  const sit = (s: Seat): void => {
    seat = s;
    sat = null;
    perch.clear(); // what was in front of the old seat belongs in front of the new one
    if (show) show.settle = 0.9;
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(SEATS[i][0] === s)));
  };
  const table = el('dl', 'flight-numbers');
  const cells = ['Depth', 'Pressure', 'Daylight left', 'Water'].map((name) => {
    const d = el('dd');
    const row = el('div');
    row.append(el('dt', '', name), d);
    table.append(row);
    return d;
  });
  more.append(seats, table);
  const write = (d: HTMLElement, s: string): void => {
    if (d.textContent !== s) d.textContent = s;
  };
  const tags = new Tags();
  const names = wreckDive
    ? [tags.add('The Titanic', new Vector3(cx, bottom, cz), { more: '3,800 m', dot: 3 }), tags.add('Grand Banks', new Vector3(-62, -0.4, -124), { more: 'shallow sea off Newfoundland' })]
    : [tags.add('Challenger Deep', new Vector3(cx, bottom, cz), { more: '10,935 m', dot: 3 }), tags.add('Mariana Trench', new Vector3(70, -30, -28)), tags.add('Pacific plate', new Vector3(20, -22, 90), { more: 'slides under the other one' })];
  const here = tags.add('You', new Vector3(), { dot: 5, color: '#ffc65c' });

  // --- what is where ---------------------------------------------------------------------------------------
  const p = new Vector3();
  const q = new Vector3();
  const aim = new Vector3();
  const from = new Vector3();
  const turn = new Matrix4();
  const column = (i: number): (readonly [number, number])[] => TOUR.map((r) => [r[0], r[i]] as const);
  const tour = [1, 2, 3, 4, 5, 6].map(column);
  const views = [1, 2, 3].map((i) => VIEW[id].map((r) => [r[0], r[i]] as const));
  /** how far it has sunk past the specks, at a speed that the eye can follow */
  let sunk = 0;
  let before = -1;
  let heading = 0.5;
  const tall = (): boolean => innerWidth < innerHeight;

  const stages: ShowStage[] = TEXT[id].map(([s, title, text]) => ({ at: s, title, text }));
  show = {
    name: wreckDive ? 'Dive to the Titanic' : 'Dive into the Mariana Trench', seconds: dive.seconds, scene, stages, waits: 'Dive', from: new Vector3(-0.45, 0.06, 0.9), extra: more, reach: [0.3, 3],
    distance: () => (tall() ? 15.5 : 11),
    clock: (t) => wayDown(depthAt(dive, t) + 21 * ease((t - 78) / 6)),
    choices: [{ id: 'dive:mariana', label: 'Mariana Trench', on: !wreckDive }, { id: 'dive:titanic', label: 'The Titanic', on: wreckDive }],
    tone(t) {
      // a ping into the deep, and what comes back
      const d = depthAt(dive, t);
      if (d < 8) return { hz: 900, gain: 0 };
      const k = t % 7;
      const back = k - Math.min(2.4, 0.5 + (dive.floor - d) / 4000);
      const tap = (x: number): number => (x < 0 ? 0 : Math.min(1, x * 60) * Math.exp(-x * 3.2));
      return { hz: 1180, gain: 0.11 * tap(k) + 0.045 * tap(back) };
    },
    notes: wreckDive
      ? [
        'Depth, lengths, the gap between the two parts, how deep the bow is stuck and what is broken are as surveys found them. Dents, holes and where small things lie are invented. The shape of the sea floor without the water is real, and drawn four times taller.',
        'In real life you’d see only about ten metres at a time down here. The light for the whole wreck is invented. So are the animals’ exact shapes and the moment you meet them.',
        'The submersible has the size of the “Limiting Factor”, which dived here in 2019.',
      ]
      : [
        'Depth, pressure, temperature and the depths of the animals are real. Their shapes are simplified, and when you meet them is invented. The trench without the water has its real shape, drawn four times taller.',
        'Water gets dark even faster than here; your eyes would get used to it, so the picture does too. The ground close up is drawn to look like the films from the bottom.',
        'The submersible has the size of the “Limiting Factor”, which has been down there many times since 2019. It sinks at about a metre a second.',
      ],
    frame(t, time, dt) {
      const depth = depthAt(dive, t);
      const clock = time % 600;
      u.uTime.value = clock;
      const jumped = before < 0 || Math.abs(t - before) > 1.5;
      const rate = jumped || t <= before ? 0 : (depthAt(dive, t) - depthAt(dive, before)) / Math.max(1e-3, t - before);
      before = t;
      if (jumped) perch.clear();
      sunk = (sunk + (Math.min(4.5, rate) * (dt > 0 ? 1 : 0) + 0.03) * 0.016) % 1000;
      const arrived = ease((t - dive.arrives + 9) / 9);
      const floating = 1 - ease(depth / 3);

      // --- light in the water
      // the eye gets used to the dark: it fades slower than the real daylight
      const day = Math.exp(-depth * 0.0021) * (1 - ease((depth - 560) / 460));
      const grey = wreckDive ? 0.62 : 1;
      u.uDown.value.set(1.2 * Math.exp(-depth * 0.11), 1.35 * Math.exp(-depth * 0.0065), 1.4 * Math.exp(-depth * 0.0036)).multiplyScalar(grey * (1 - ease((depth - 500) / 400)));
      u.uWater.value.set(0.025 * Math.exp(-depth * 0.006), (wreckDive ? 0.3 : 0.33) * Math.exp(-depth * 0.0026), (wreckDive ? 0.38 : 0.64) * Math.exp(-depth * 0.0009)).multiplyScalar(day * grey)
        .add(p.set(0.004, 0.012, 0.024).multiplyScalar(1 - 0.5 * ease((depth - 1000) / 3000))).add(p.set(0.006, 0.026, 0.036).multiplyScalar(wreckDive ? arrived : 0));
      const dark = ease((depth - 120) / 300);
      const wreckNear = wreckDive ? arrived : 0;
      u.uClear.value.set(0.09, 0.035, 0.022).lerp(p.set(0.07, 0.034, 0.03), dark).lerp(p.set(0.017, 0.0105, 0.0095), wreckNear);
      u.uLamp.value = (seat === 'inside' && !wreckNear ? 1.3 : 2.6) * ease((depth - 90) / 120); // animals in front of the window are right in the lamps
      u.uSparks.value = ease((depth - 180) / 200) * (1 - 0.75 * ease((depth - 5000) / 3000)) * (1 - 0.9 * wreckNear);
      u.uDepth.value = depth;
      body.material.uniforms.uGlass.value = 0.06;
      body.material.uniforms.uFill.value.set(0.3 * dark * (1 - wreckNear), 1 - 0.62 * wreckNear);

      // --- the submersible
      const bob = floating * waveAt(0, 0, clock, u.uRough.value);
      const slow = 0.06 * Math.sin(clock * 0.7) * (1 - floating) * (1 - (wreckDive ? 0 : arrived));
      if (wreckDive) {
        const s = Math.max(t, 84);
        const v = tour.map((c) => smoothWay(c, s));
        from.set(v[0], v[1], v[2]);
        aim.set(v[3] - v[0], v[4] - v[1], v[5] - v[2]);
        const to = Math.atan2(aim.x, aim.z);
        heading = 0.3 + Math.atan2(Math.sin(to - 0.3), Math.cos(to - 0.3)) * ease((t - 66) / 14);
        ground.position.copy(from).negate();
        ground.position.y -= 1 * Math.max(0, 3779 - depth);
      } else {
        heading = 0.3 + 0.006 * t;
        ground.position.set(0, -(dive.floor - depth), 0);
      }
      ground.visible = (wreckDive ? 3800 : dive.floor) - depth < 130;
      sub.position.set(0, bob - floating * 0.95 + slow, 0);
      const sway = floating * 0.07;
      sub.rotation.set(sway * Math.sin(clock * 1.1) + (wreckDive ? 0.1 * arrived : 0), heading, sway * Math.sin(clock * 0.83 + 1), 'YXZ');
      sub.updateMatrixWorld(true);
      u.uLampAt.value.set(...LAMPS_AT).applyMatrix4(sub.matrixWorld);
      u.uLampDir.value.set(0, -0.2, 1).transformDirection(sub.matrixWorld);
      u.uShift.value.set(0.05 * clock, sunk * 1, 0.03 * clock);
      if (wreckDive) u.uShift.value.sub(from);
      else if (arrived > 0) u.uShift.value.y = sunk;

      // --- the camera
      eye.copy(camera, false);
      eye.near = 0.12;
      eye.far = 3000;
      const d = camera.position.length();
      const near = d / show!.distance(t);
      // how far you have turned the view from where the show has it
      const turned = Math.atan2(camera.position.x, camera.position.z) - Math.atan2(-show!.from.x, -show!.from.z);
      const risen = Math.asin(Math.min(1, Math.max(-1, camera.position.y / d)));
      const v = views.map((c) => smoothWay(c, t));
      const round = heading + v[0] + (tall() && wreckDive ? 0.45 * (Math.PI - v[0]) * arrived : 0) + turned;
      if (seat === 'inside') {
        // at the middle window; turning the view looks around a little
        const now: [number, number] = [turned, risen];
        sat ??= now;
        const aside = Math.atan2(Math.sin(now[0] - sat[0]), Math.cos(now[0] - sat[0]));
        eye.position.set(0, -0.5, 1.28).applyMatrix4(sub.matrixWorld);
        eye.quaternion.setFromRotationMatrix(turn.extractRotation(sub.matrixWorld));
        eye.rotateY(Math.PI + Math.tanh(aside) * 0.6);
        eye.rotateX(-0.06 - Math.tanh(now[1] - sat[1]) * 0.6);
        eye.fov = Math.min(88, Math.max(20, (tall() ? 78 : 64) * near));
      } else if (seat === 'beside') {
        const a = round;
        const b = Math.min(1.45, Math.max(-1.3, risen + v[1]));
        const far = Math.max(HULL, d * v[2]);
        eye.position.set(Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)).multiplyScalar(far);
        if (t < dive.down[1][0] + 4) {
          // it starts just over the waves
          const over = waveAt(eye.position.x, eye.position.z, clock, u.uRough.value) + depth;
          eye.position.y = Math.max(eye.position.y, over + 0.75 - 3.2 * ease((t - dive.down[1][0] + 0.5) / 4.5) - (eye.position.y > 2 ? 9 : 0));
        }
        if (ground.visible) {
          // never in the mud or in the ship
          p.copy(eye.position).sub(ground.position);
          const mudHere = wreckDive ? mudAt(p.x, p.z) + 0.8 : 0.35;
          let least = mudHere;
          if (wreckDive && Math.abs(p.z) < 17) least = Math.max(least, bowTop(p.x) + 1, p.x > STERN - 4 && p.x < STERN + STERN_LONG + 6 ? 17 : 0);
          if (p.y < least) eye.position.y += least - p.y;
        }
        // nor in the submersible: lifted out of the mud, it goes further aside
        if (eye.position.length() < HULL) {
          const flat = Math.sqrt(Math.max(0, HULL ** 2 - eye.position.y ** 2));
          eye.position.set(Math.sin(a) * flat, eye.position.y, Math.cos(a) * flat);
        }
        // on a wreck the view is of what the submersible looks at too
        p.set(0, 0, 0);
        if (wreckDive) p.addScaledVector(q.copy(aim).setLength(Math.min(aim.length(), far * (tall() ? 0.35 : 0.55))), arrived);
        eye.lookAt(p);
      } else {
        eye.near = 0.5;
        const a = turned + 0.35 + t * 0.006;
        const b = Math.min(1.4, Math.max(0.12, risen + 0.5));
        q.set(cx * 0.8, -14, cz * 0.8);
        eye.position.set(Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)).multiplyScalar((tall() ? 300 : 190) * near).add(q);
        eye.lookAt(q);
      }
      eye.updateProjectionMatrix();
      eye.updateMatrixWorld();

      // --- animals
      u.uFlood.value.set(0, 1);
      if (wreckNear > 0) {
        u.uFlood.value.set(3 * wreckNear, 82);
        u.uFloodAt.value.set(0, 0, 0).addScaledVector(q.copy(aim).setLength(Math.min(28, aim.length())), 1);
      }
      for (const g of guests) {
        const k = ((t - g.from) / (g.to - g.from)) * 2 - 1;
        const on = Math.abs(k) < 1 && seat !== 'drained';
        g.mesh.visible = on;
        if (!on) {
          perch.delete(g);
          continue;
        }
        const [x, y, z, yaw, pitch = 0] = g.way(k, t);
        g.mesh.rotation.set(0, yaw, pitch, 'YXZ');
        g.mesh.material.uniforms.uShow.value = ease((1 - Math.abs(k)) / 0.12);
        if (g.small) {
          // small ones pass right in front of you
          let spotAt = perch.get(g);
          if (!spotAt) {
            const aside = tall() ? 0 : seat === 'inside' ? 0.08 : 0.34;
            spotAt = new Vector3(aside * g.small, (tall() ? -0.2 : -0.05) * g.small, -g.small * (tall() ? 1.25 : 1)).applyMatrix4(eye.matrixWorld);
            perch.set(g, spotAt);
          }
          const r = new Vector3().setFromMatrixColumn(eye.matrixWorld, 0).setY(0).normalize();
          g.mesh.position.copy(spotAt).addScaledVector(r, x).setY(spotAt.y + y);
          g.mesh.rotation.y = Math.atan2(-r.z, r.x) + yaw;
          u.uFlood.value.set((seat === 'inside' ? 0.5 : 1.45) * ease((1 - Math.abs(k)) / 0.25), g.small * 2.2);
          u.uFloodAt.value.copy(g.mesh.position);
          if (seat === 'inside') u.uLamp.value *= 1 - 0.8 * ease((1 - Math.abs(k)) / 0.15);
        } else {
          // the others go by between the far side of the submersible and the dark
          const way = round + Math.PI;
          const [s, c] = [Math.sin(seat === 'inside' ? heading + Math.PI : way + Math.PI), Math.cos(seat === 'inside' ? heading + Math.PI : way + Math.PI)];
          const inside = seat === 'inside';
          const off = inside && g.lit ? z - (tall() ? 13 : 4) : z;
          g.mesh.position.set(c * x + s * off, inside ? y * 0.3 - 0.9 : y, c * off - s * x);
          g.mesh.rotation.y = yaw + Math.atan2(s, c);
          if (g.lit) {
            const on_ = ease((1 - Math.abs(k)) / 0.5);
            u.uFlood.value.set((inside ? (tall() ? 2.2 : 1.1) : 2.4) * on_, g.lit);
            u.uFloodAt.value.copy(g.mesh.position);
            u.uClear.value.multiplyScalar(1 - 0.55 * on_);
          }
        }
      }

      // --- silt under the thrusters
      const stir = wreckDive ? 0 : ease((t - 151) / 4) * (1 - 0.72 * ease((t - 160) / 16));
      silt.visible = stir > 0.02 && seat !== 'drained';
      if (silt.visible) {
        for (let i = 0; i < PUFFS; i++) {
          const [a, b, c] = dice[i];
          const age = Math.max(0, t - 151 - a * 3);
          const r = 0.8 + 3.4 * (1 - Math.exp(-age * 0.35)) * (0.4 + 0.9 * c);
          at.setXYZW(i, Math.cos(b * 6.283) * r, ground.position.y + 0.25 + 0.5 * c * (1 - Math.exp(-age * 0.3)), Math.sin(b * 6.283) * r, 0.5 + 1.5 * (1 - Math.exp(-age * 0.3)));
          look.setXY(i, 0.34 * stir * Math.min(1, age), c);
        }
        at.needsUpdate = look.needsUpdate = true;
      }

      // --- the rays of the screen
      const inv = eye.projectionMatrixInverse;
      const ray = (x: number, y: number, out: Vector3): Vector3 => { out.set(x, y, 0.5).applyMatrix4(inv); return out.divideScalar(-out.z || 1); };
      ray(0, 0, u.uRayF.value);
      ray(1, 0, u.uRayX.value).sub(u.uRayF.value);
      ray(0, 1, u.uRayY.value).sub(u.uRayF.value);
      turn.extractRotation(eye.matrixWorld);
      for (const r of [u.uRayF.value, u.uRayX.value, u.uRayY.value]) r.applyMatrix4(turn);
      const high = renderer.domElement.height;
      u.uPx.value = (2 * Math.tan((eye.fov * rad) / 2)) / high;
      u.uSize.value = high / (2 * Math.tan((eye.fov * rad) / 2));
      u.uView.value.set(renderer.domElement.width, high);
      port.visible = seat === 'inside';
      u.uBeam.value = seat === 'inside' ? 0.3 : 1; // right behind the lamps their own glare would hide everything
      (port.material.uniforms.uMid.value as Vector2).set(-eye.projectionMatrix.elements[8], -eye.projectionMatrix.elements[9]); // the sidebar moves the middle
      body.visible = seat !== 'inside';

      // --- words
      const said = Math.round(depth + (wreckDive ? 21 - smoothWay(tour[1], Math.max(84, t)) : 2 * arrived));
      write(cells[0], `${said.toLocaleString('en')} m`);
      const bar = pressureAt(said);
      write(cells[1], bar < 1.1 ? 'as in the air' : `${bar < 9.5 ? (bar / 1.013).toFixed(1) : Math.round(bar / 1.013).toLocaleString('en')} times the air’s`);
      const left = daylightAt(depth) * 100;
      write(cells[2], depth >= 1000 ? 'none' : left > 99 ? 'all of it' : left >= 1 ? `about ${Math.round(left)}%` : 'less than 1%');
      write(cells[3], `about ${Math.round(warmthAt(dive, depth))} °C`);
      const drained = seat === 'drained';
      for (const g of names) g.show = drained ? 0.95 : 0;
      here.show = drained ? 1 : 0;
      here.at.set(cx, (-depth / 1000) * TALLER, cz);
      if (drained && dive.floor - depth < 700) here.show = 0;
      renderer.render(drained ? dry : scene, eye);
      tags.draw(eye);
    },
    dispose() {
      tags.dispose();
      for (const x of all) x.dispose();
      scene.clear();
      dry.clear();
    },
  };
  sit('beside');
  return show;
};
