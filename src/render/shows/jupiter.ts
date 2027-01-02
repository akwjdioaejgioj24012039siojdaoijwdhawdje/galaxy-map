import {
  BufferAttribute, BufferGeometry, Color, CustomBlending, DoubleSide, Float32BufferAttribute, GLSL3, Group, LatheGeometry, LinearFilter, LineSegments, Matrix3, Matrix4, Mesh, OneFactor, OneMinusSrcAlphaFactor,
  PerspectiveCamera, PlaneGeometry, Points, Scene, ShaderMaterial, SphereGeometry, Vector2, Vector3, Vector4, WebGLRenderTarget, type Object3D, type Texture,
} from 'three';
import { smoothWay } from '../../core/dive';
import { planetSeed } from '../../core/planetClass';
import { CRUSH_KM, FALL_S, heightAt, JUPITER_R, MOMENTS, pressureIn, sunIn, warmthIn, windIn } from '../../core/plunge';
import { mulberry32 } from '../../gen/rng';
import { el } from '../../ui/plain';
import { PORT_F } from '../deepShaders';
import { noiseVolumeSmooth } from '../noiseTexture';
import { PlanetObject } from '../planetMaterial';
import { AIR_F, BACK_F, BLAZE_F, BLAZE_V, BOLT_F, BOLT_V, CRACK_F, CUT_F, CUT_V, DEPTHS_F, HAIL_F, HAIL_V, RUSH_F, RUSH_V, SCREEN_V, WRECKED_F, WRECKED_V } from '../plungeShaders';
import { Hull } from '../shipHull';
import { savedShip } from '../ships';
import { solarMap } from '../solarMaps';
import type { MakeShow, ShowStage } from '../showView';
import { ease, lines, Tags } from './parts';

const TEXT: [number, string, string][] = [
  [0, 'Jupiter ahead', 'Eleven Earths side by side would fit across it, and it has no ground to land on. Only one machine has ever measured it from the inside: NASA’s Galileo probe, in December 1995. You’ll follow its way, and then go on.'],
  [13, 'Into the air, at 47 km a second', 'Jupiter pulls you in at 170,700 km an hour. The gas in front of the probe got almost three times as hot as the Sun’s surface, and it braked with up to 230 times its own weight.'],
  [27, 'Over the clouds', 'What looked like stripes from space are clouds of frozen ammonia. The air is hydrogen and helium: nothing to breathe, and nothing to stop you. The Sun is small here, with a 25th of the light we get.'],
  [51, 'Through the white clouds', 'Halfway through them the air presses as hard as at home, but it’s minus 107 °C. The wind blows at 360 km an hour, and further down it gets even faster.'],
  [71, 'Between the layers', 'Under the white clouds probably lies a brown layer that smells of rotten eggs and ammonia. Blue light doesn’t get this far down, so everything turns golden.'],
  [87, 'The thunderstorm', 'The towers are water clouds, more than 60 km tall: seven Mount Everests. Juno saw lightning flash high up in them, and balls of slush fall, made of water and ammonia.'],
  [112, 'Under the storm', 'It’s as warm as a summer’s day here, and the last rain dries up on its way down. Below this there are no more clouds.'],
  [128, 'Galileo’s last words', 'You’re about to pass the spot where the probe went silent after 58 minutes, at 23 times the air’s pressure and 153 °C. Nobody has ever measured anything further down. From here on it’s all worked out.'],
  [141, 'Dark, and hot as an oven', 'No sunlight gets here. Soon the ship itself begins to glow, and the hull groans.'],
  [157, 'Too much', 'The pressure reaches that at the bottom of the deepest ocean, and soon twice that. Steel goes soft in this heat, then it melts.'],
  [167, 'Crushed', 'That was your ship. Its metal melts, then turns to gas, and becomes part of Jupiter. You go on without it.'],
  [180, 'Gas that turns into a sea', 'There’s no surface. The hydrogen only gets thicker, until it’s like a liquid that glows. Somewhere down here it probably rains drops of helium.'],
  [192, 'A sea of metal', 'With millions of times the air’s pressure, hydrogen becomes a liquid metal. Currents in it make Jupiter’s magnetic field, the strongest of all the planets.'],
  [210, 'The fuzzy heart', 'Juno found no hard ball of rock in the middle, but a core that is partly dissolved. Right in the middle it’s about 20,000 °C, far hotter than the surface of the Sun.'],
  [226, 'How far did the ship get?', 'Only a little more than one hundredth of the way to the middle. All the clouds and storms are in a skin that would be thinner than the line round this picture.'],
];
/** second, angle round the ship (0: behind it), radians higher, how near */
const VIEW: readonly (readonly [number, number, number, number])[] = [
  [0, 0.55, 0.16, 1.15], [11, 0.3, 0.3, 1.05], [18, 0.95, 0.12, 1.35], [25, 0.7, 0.3, 1.3], [34, 0.3, 0.27, 1.3], [47, 0.05, 0.16, 1.2], [60, -0.3, 0.02, 1.1], [72, -0.35, 0.1, 1.2], [86, -0.12, -0.02, 1.3], [100, 0.12, -0.16, 1.3],
  [114, 0.3, -0.12, 1.2], [128, 0.5, 0.06, 1], [142, 0.75, 0.16, 0.95], [158, 1.05, 0.2, 0.85], [166, 1.2, 0.22, 0.8], [174, 1.3, 0.1, 1.1], [190, 1.5, -0.2, 1.2], [210, 1.9, -0.1, 1.2], [226, 2.1, 0, 1.2],
];
/** second, nose up (radians), rolled */
const POSE: readonly (readonly [number, number, number])[] = [
  [0, -0.1, 0.1], [11, -0.3, 0], [17, 0.28, 0], [25, 0.2, 0], [34, -0.22, -0.1], [50, -0.35, 0.12], [64, -0.3, -0.06], [80, -0.18, 0.14], [92, -0.3, -0.2], [104, -0.12, 0.24], [118, -0.4, -0.1], [136, -0.5, 0.06], [150, -0.62, 0.2], [167, -0.85, 0.5], [180, -0.9, 0.7],
];
/** storm towers: where (km), how wide, how high */
const TOWERS: readonly (readonly [number, number, number, number])[] = [[-24, -60, 16, 31], [44, -92, 21, 23], [-92, -118, 25, 35]];
/** when it flashes, in which tower, how strong, and whether a bolt shows */
const STRIKES: readonly (readonly [at: number, where: number, strong: number, bolt: number])[] = [
  [74.5, 2, 0.5, -1], [80, 1, 0.7, -1], [87.6, 0, 1.2, 0], [91, 1, 0.9, 1], [94.2, 2, 0.8, -1], [96.4, 0, 1.1, 2], [100.1, 0, 1.3, 0], [102.6, 1, 1, 1], [106, 0, 1.2, 2], [109.5, 2, 0.8, -1], [111.3, 1, 0.9, 1], [115.4, 0, 1.1, 0], [120, 1, 0.6, -1],
];
type Seat = 'ship' | 'window' | 'cut';
const SEATS: [Seat, string][] = [['ship', 'Outside'], ['window', 'Through the window'], ['cut', 'Cut open']];
const rad = Math.PI / 180;

/** A way down through the air that splits, as ribbons. */
function boltShape(seed: number, from: Vector3, to: Vector3): BufferGeometry {
  const rnd = mulberry32(seed);
  const [pos, next, look, index]: number[][] = [[], [], [], []];
  const jag = (v: number): number => (rnd() - 0.5) * v;
  const strand = (a: Vector3, b: Vector3, thick: number, soon: number, splits: number): void => {
    // halved again and again, each middle pushed aside
    let line = [a, b];
    let wild = a.distanceTo(b) * 0.34;
    while (wild > 0.35) {
      line = line.flatMap((p, i) => (i ? [line[i - 1].clone().lerp(p, 0.5).add(new Vector3(jag(wild), jag(wild * 0.45), jag(wild))), p] : [p]));
      wild *= 0.53;
    }
    const n = line.length - 1;
    const arms: [Vector3, number][] = [];
    line.forEach((p, i) => {
      const r = i === n ? p.clone().multiplyScalar(2).sub(line[n - 1]) : line[i + 1];
      const k = i / n;
      for (const s of [-1, 1]) {
        pos.push(p.x, p.y, p.z);
        next.push(r.x, r.y, r.z);
        look.push(s, Math.max(0.3, thick * (1 - 0.5 * k)), soon + k * (1 - soon));
      }
      const o = pos.length / 3;
      if (i) index.push(o - 4, o - 3, o - 2, o - 2, o - 3, o - 1);
      if (splits > 0 && k > 0.1 && k < 0.85 && rnd() < 5 / n) {
        arms.push([p, k]);
      }
    });
    for (const [p, k] of arms) {
      const far = a.distanceTo(b) * (0.16 + 0.3 * rnd()) * (1 - k * 0.5);
      strand(p, p.clone().add(new Vector3(jag(2.4), -0.8, jag(1.2)).normalize().multiplyScalar(far)), thick * 0.45, soon + k * (1 - soon), splits - 1);
    }
  };
  strand(from, to, 1, 0, 2);
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('aTo', new Float32BufferAttribute(next, 3));
  g.setAttribute('aBolt', new Float32BufferAttribute(look, 3));
  g.setIndex(index);
  return g;
}

/** Your own ship, every corner told which piece it goes with when it breaks. */
function shipShape(): BufferGeometry {
  const d = savedShip();
  const h = new Hull();
  d.body(h);
  d.canopy?.(h);
  const g = h.build(d.blocks);
  const p = g.attributes.position;
  const mid = new Float32Array(p.count * 3);
  const size = 1.05;
  for (let i = 0; i < p.count; i += 3) {
    // two triangles that make up a square go together, or the edges of the pieces look like combs
    const same = (a: number, b: number): boolean => [0, 1, 2].every((k) => Math.abs(p.getComponent(a, k) - p.getComponent(b, k)) < 1e-5);
    const pair = i + 5 < p.count && [0, 1, 2].filter((a) => [3, 4, 5].some((b) => same(i + a, i + b))).length > 1;
    const n = pair ? 6 : 3;
    const c = [0, 1, 2].map((k) => Array.from({ length: n }, (_, j) => p.getComponent(i + j, k)).reduce((a, b) => a + b) / n);
    const m = c.map((v, k) => (Math.floor(v / size + 0.37 * k) + 0.5 - 0.37 * k) * size);
    for (let j = 0; j < n; j++) mid.set(m, (i + j) * 3);
    if (pair) i += 3;
  }
  g.setAttribute('aMid', new BufferAttribute(mid, 3));
  return g;
}

/** Fall into Jupiter, until there is no more ship. */
export const jupiterShow: MakeShow = (sky, renderer, camera) => {
  const scene = new Scene();
  const space = new Scene();
  const storm = new Scene();
  const airScene = new Scene();
  const deepScene = new Scene();
  const cut = new Scene();
  space.background = sky;
  space.backgroundIntensity = 0.5;
  cut.background = new Color(0.014, 0.014, 0.02);
  const eye = new PerspectiveCamera();
  const far = new PerspectiveCamera();
  const rnd = mulberry32(1995);
  const noise = noiseVolumeSmooth();
  const small = { minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false } as const;
  const air = new WebGLRenderTarget(8, 8, small);
  const deep = new WebGLRenderTarget(8, 8, small);

  const u = {
    uNoise: { value: noise }, uTime: { value: 0 }, uRayF: { value: new Vector3() }, uRayX: { value: new Vector3() }, uRayY: { value: new Vector3() },
    uSun: { value: new Vector3() }, uSunny: { value: new Vector3() }, uOver: { value: new Vector3() }, uUnder: { value: new Vector3() }, uFlashDir: { value: new Vector3(0, 1, 0) }, uFlashing: { value: new Vector3() },
    uGain: { value: 1 }, uWarm: { value: 100 }, uView: { value: new Vector2(1, 1) }, uMid: { value: new Vector2() }, uAir: { value: air.texture },
  };
  const all: { dispose(): void }[] = [air, deep];
  const see = (vertexShader: string, fragmentShader: string, uniforms: object = {}, more: object = {}): ShaderMaterial => {
    const m = new ShaderMaterial({ glslVersion: GLSL3, vertexShader, fragmentShader, uniforms: { ...u, ...uniforms }, ...more });
    all.push(m);
    return m;
  };
  const clear = { transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor };
  const put = <T extends Object3D & { geometry: BufferGeometry }>(o: T, to: Object3D, order = 0): T => {
    o.frustumCulled = false;
    o.renderOrder = order;
    to.add(o);
    all.push(o.geometry);
    return o;
  };
  const wide = new BufferGeometry().setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));

  // --- the air, drawn small; then everything behind the ship
  const flashes = [0, 1, 2].map(() => new Vector4(0, 0, 0, 0));
  const flat = { depthTest: false, depthWrite: false };
  const airLook = see(SCREEN_V, AIR_F, {
    uH: { value: 100 }, uWay: { value: new Vector2() }, uBar: { value: 0 }, uTower: { value: TOWERS.map((t) => new Vector4(...t)) }, uFlash: { value: flashes }, uFar: { value: 40 }, uGrain: { value: 0 }, uStars: { value: sky }, uToStars: { value: new Matrix3().set(-1, 0, 0, 0, 1, 0, 0, 0, 1) },
  }, flat);
  put(new Mesh(wide, airLook), airScene);
  const backLook = see(SCREEN_V, BACK_F, { uDot: { value: new Vector2() }, uDeep: { value: deep.texture }, uMix: { value: 0 }, uWhite: { value: 0 }, uBlaze: { value: new Vector3(1, 0.86, 0.66) } }, flat);
  const deepLook = see(SCREEN_V, DEPTHS_F, { uFall: { value: 0 }, uMetal: { value: 0 }, uCore: { value: 0 } }, flat);
  put(new Mesh(wide, deepLook), deepScene);
  const back = put(new Mesh(wide, backLook), storm, -10);
  // the blaze over space and planet, before the clouds are there
  const veilLook = see(SCREEN_V, 'uniform float uPower; uniform vec3 uBlaze; in vec2 vQ; out vec4 outColor; void main() { outColor = vec4(uBlaze * uPower, uPower); }', { uPower: { value: 0 }, uBlaze: { value: new Vector3(1, 0.86, 0.66) } }, { ...clear, depthTest: false });
  const veil = put(new Mesh(wide, veilLook), scene, 18);

  const planet = new PlanetObject('gas-giant', planetSeed('Jupiter'), { solarName: 'Jupiter', segments: 192, detail: 1 });
  space.add(planet.group);

  // --- lightning
  const PATHS: [Vector3, Vector3][] = [
    [new Vector3(-12, -6, -46), new Vector3(-5, -74, -43)], [new Vector3(27, -2, -72), new Vector3(20, -78, -66)], [new Vector3(-24, 2, -44), new Vector3(-31, -72, -47)],
  ];
  const bolts = PATHS.map(([a, b], i) => {
    const m = put(new Mesh(boltShape(77 + i * 13, a, b), see(BOLT_V, BOLT_F, { uThick: { value: 0.011 }, uPower: { value: 0 }, uGrown: { value: 1 }, uWhole: { value: new Vector2(1, 1) } }, { ...clear, depthTest: false, side: DoubleSide })), storm);
    return m;
  });

  // --- the ship
  const ship = new Group();
  scene.add(ship);
  const d = savedShip();
  const shipLook = see(WRECKED_V, WRECKED_F, { uGain: { value: 1 }, uCrush: { value: 0 }, uGone: { value: 0 }, uSkin: { value: 200 }, uEntry: { value: 0 }, uWind: { value: new Vector3(0, -1, 0) }, uFire: { value: new Vector3(...d.fire) }, uThrust: { value: 0 }, uLamps: { value: 0 } }, { side: DoubleSide });
  const body = put(new Mesh(shipShape(), shipLook), ship);
  const blaze = new Group();
  scene.add(blaze);
  const shells = [0, 1, 2].map((i) => {
    const r = 4.6 + i * 1.5;
    const shape = Array.from({ length: 26 }, (_, k) => {
      const y = (k / 25) ** 1.7 * (34 + i * 8);
      return new Vector2(Math.max(0.01, r * Math.sqrt(1 - Math.exp(-y * 0.42)) * (1 - 0.35 * (k / 25) ** 2)), y);
    });
    return put(new Mesh(new LatheGeometry(shape, 48), see(BLAZE_V, BLAZE_F, { uPower: { value: 0 }, uShell: { value: i } }, { ...clear, side: DoubleSide })), blaze, 10 + i);
  });

  // --- what rushes past
  const streaks = 340;
  const sp = new Float32Array(streaks * 6);
  const se = new Float32Array(streaks * 2);
  for (let i = 0; i < streaks; i++) {
    const p = [rnd(), rnd(), rnd()];
    sp.set([...p, ...p], i * 6);
    se[i * 2 + 1] = 1;
  }
  const rushLook = see(RUSH_V, RUSH_F, { uShift: { value: new Vector3() }, uDir: { value: new Vector3(0, 1, 0) }, uLong: { value: 1 }, uBox: { value: 44 }, uTint: { value: new Vector3(1, 1, 1) }, uShow: { value: 0 } }, clear);
  const rush = put(new LineSegments(new BufferGeometry().setAttribute('position', new BufferAttribute(sp, 3)).setAttribute('aEnd', new BufferAttribute(se, 1)), rushLook), scene, 5);
  const balls = 420;
  const hailLook = see(HAIL_V, HAIL_F, { uShift: { value: new Vector3() }, uBox: { value: 40 }, uSize: { value: 800 }, uShow: { value: 0 } }, clear);
  const hail = put(new Points(new BufferGeometry().setAttribute('position', new BufferAttribute(Float32Array.from({ length: balls * 3 }, rnd), 3)).setAttribute('aKey', new BufferAttribute(Float32Array.from({ length: balls }, rnd), 1)), hailLook), scene, 6);

  // --- the window
  const port = put(new Mesh(wide, see(SCREEN_V, PORT_F, { uShow: { value: 1 } }, { ...clear, depthTest: false })), scene, 20);
  const crackLook = see(SCREEN_V, CRACK_F, { uCracked: { value: 0 } }, { ...clear, depthTest: false });
  const cracks = put(new Mesh(wide, crackLook), scene, 19);

  // --- Jupiter cut open
  const light = new Vector3(0.75, 0.45, 0.75).normalize();
  const cutLook = (face: number): ShaderMaterial => see(CUT_V, CUT_F, { uMap: { value: (solarMap('Jupiter')?.surface ?? null) as Texture | null }, uFace: { value: face }, uLight: { value: light } }, { side: face ? DoubleSide : 0 });
  const ball = new Group();
  ball.rotation.z = 0.054;
  cut.add(ball);
  put(new Mesh(new SphereGeometry(1, 160, 96), cutLook(0)), ball);
  const faces = cutLook(1);
  put(new Mesh(new PlaneGeometry(1, 2).translate(0.5, 0, 0), faces), ball);
  put(new Mesh(new PlaneGeometry(1, 2).translate(-0.5, 0, 0).rotateY(Math.PI / 2), faces), ball);
  // the way down, on the cut
  const WAY = new Vector3(Math.cos(0.95), Math.sin(0.95), 0.004);
  const rope = put(lines([...WAY.clone().multiplyScalar(1.12).toArray(), ...WAY.clone().multiplyScalar(0.05).toArray()], new Color(1, 0.98, 0.94), [0.6, 0.6]), ball);
  all.push(rope.material);
  const tags = new Tags();
  const mark = (r: number, a: number): Vector3 => new Vector3(Math.cos(a) * r, Math.sin(a) * r, 0.01).applyEuler(ball.rotation);
  const here = tags.add('You', new Vector3(), { dot: 5, color: '#ffc65c' });
  const MORE = ['850 km', 'thicker and thicker', 'probably', '', '20,000 °C'];
  const names = ([['The ship got this far', 1 - CRUSH_KM / JUPITER_R, 0.95], ['Hydrogen gas', 0.92, 0.42], ['Rain of helium', 0.825, 0.14], ['Hydrogen as liquid metal', 0.6, -0.75], ['Fuzzy core', 0.11, -0.5]] as const)
    .map(([name, r, a]) => tags.add(name, mark(r, a), { dot: 3 }));
  /** how the camera stood when the cut came into view: [round it, above it, how near] */
  let stood: [number, number, number] | null = null;

  // --- the panel
  let seat: Seat = 'ship';
  let sat: [number, number] | null = null;
  let show: ReturnType<MakeShow> | null = null;
  const more = el('div');
  const seats = el('div', 'show-jumps seats');
  const sit = (s: Seat): void => {
    seat = s;
    sat = stood = null;
    if (show) show.settle = 0.9;
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(SEATS[i][0] === s)));
  };
  const buttons = SEATS.map(([s, label]) => {
    const b = el('button', '', label);
    b.addEventListener('click', () => sit(s));
    seats.append(b);
    return b;
  });
  const table = el('dl', 'flight-numbers');
  const cells = ['Pressure', 'Temperature', 'Wind', 'Sunlight left'].map((name) => {
    const v = el('dd');
    const row = el('div');
    row.append(el('dt', '', name), v);
    table.append(row);
    return v;
  });
  more.append(seats, table);
  let last = false;
  const write = (n: HTMLElement, s: string): void => {
    if (n.textContent !== s) n.textContent = s;
  };
  /** about two figures, as people say it */
  const about = (v: number): string => {
    if (v >= 1e6) return `${(v / 1e6).toFixed(v < 1e7 ? 1 : 0)} million`;
    const step = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(1, v))) - 1);
    return (Math.round(v / step) * step).toLocaleString('en');
  };

  const views = [1, 2, 3].map((i) => VIEW.map((r) => [r[0], r[i]] as const));
  const poses = [1, 2].map((i) => POSE.map((r) => [r[0], r[i]] as const));
  const tall = (): boolean => innerWidth < innerHeight;
  const p = new Vector3();
  const q = new Vector3();
  const turn = new Matrix4();
  const wind = new Vector3();
  const sunSpace = new Vector3(0.55, 0.5, 0.67).normalize();
  const sunLow = new Vector3(0.42, 0.34, -0.84).normalize();
  const white = new Color(1, 0.97, 0.9);
  let fallen = 0;
  let frames = 0;
  const stages: ShowStage[] = TEXT.map(([at, title, text]) => ({ at, title, text }));

  show = {
    name: 'Fall into Jupiter', seconds: FALL_S, scene, stages, waits: 'Fall', from: new Vector3(-0.1, 0, 1), extra: more, reach: [0.45, 2.2],
    bangs: [MOMENTS.fire, MOMENTS.crush], thunder: STRIKES.map(([at, where]) => [at, 0.25 + where * 0.6] as const),
    distance: () => (tall() ? 28 : 17),
    clock(t) {
      const h = heightAt(t);
      if (t >= MOMENTS.cut) return 'The ship: 850 of 70,000 km';
      if (h > 150) return `${about(h)} km over the clouds`;
      if (h > 25) return `${Math.round(h / 5) * 5 - 20} km over the clouds`;
      return h > -10 ? 'In the white clouds' : `${about(25 - h)} km under the cloud tops`;
    },
    roar(t) {
      const fire = ease((t - 13) / 4) * (1 - ease((t - 22) / 5));
      const gale = 0.16 * ease((t - 24) / 6) * (1 - ease((t - 128) / 20));
      const crash = t > MOMENTS.crush ? 0.9 * Math.exp(-(t - MOMENTS.crush) * 0.9) : 0;
      return Math.max(0.85 * fire, gale, crash, 0.14 * ease((t - 172) / 8) * (1 - ease((t - 222) / 6)));
    },
    tone(t) {
      // the hull groans
      if (t < 140 || t > MOMENTS.crush) return { hz: 60, gain: 0 };
      const k = (t * 0.43) % 1;
      const near = ease((t - 140) / 24);
      return { hz: 54 + 26 * Math.sin(Math.floor(t * 0.43) * 2.4) + 16 * k * near, gain: (0.1 + 0.3 * near) * Math.sin(Math.PI * Math.min(1, k * 1.8)) ** 2 };
    },
    notes: [
      'As far as 23 times the air’s pressure, all but the sunlight is as the Galileo probe measured it; the sunlight is guessed. The probe fell into a dry, clear spot, though; the clouds and storms are as Juno and other spacecraft saw them or worked them out. The brown layer has never been seen up close.',
      'Below that, pressure and heat are worked out, and nobody knows them exactly. Down there you’d really see nothing but a blinding glow: the currents are drawn so that you can see something move.',
      'The fall is sped up, more and more: the probe alone took an hour to where it went silent. Your ship is invented, and lasts far longer than any real one would. The shapes of the clouds are invented too.',
    ],
    frame(t, time, dt) {
      const h = heightAt(t);
      const depth = -h;
      const clock = time % 600;
      u.uTime.value = clock;
      frames = (frames + 1) % 64;
      if (dt > 0) fallen = (fallen + dt * (t > MOMENTS.quiet ? 1.5 : 1)) % 4000;
      const warm = warmthIn(depth);
      const bar = pressureIn(depth);
      const inSpace = t < MOMENTS.fire + 1.6;
      const ended = seat === 'cut' || t >= MOMENTS.cut;
      const gone = Math.max(0, t - MOMENTS.crush);
      const entry = ease((t - 14) / 3) * (1 - ease((t - 20) / 5.5));

      // --- the camera round the ship
      eye.copy(camera, false);
      eye.near = 0.3;
      eye.far = 400;
      const dist = camera.position.length();
      const near = dist / show!.distance(t);
      const turned = Math.atan2(camera.position.x, camera.position.z) - Math.atan2(-show!.from.x, -show!.from.z);
      const risen = Math.asin(Math.min(1, Math.max(-1, camera.position.y / dist)));
      const v = views.map((c) => smoothWay(c, t));
      ship.rotation.set(smoothWay(poses[0], t) + 0.03 * Math.sin(clock * 0.9), 0.05 * Math.sin(clock * 0.53), smoothWay(poses[1], t) + 0.05 * Math.sin(clock * 0.7), 'YXZ');
      const shake = entry * 0.09 + 0.05 * ease((t - 158) / 8) * (gone ? Math.exp(-gone * 1.2) * 4 : 1) + 0.02 * ease((t - 84) / 8) * (1 - ease((t - 122) / 8));
      const jolt = (k: number): number => shake * (Math.sin(clock * 31 * k) + Math.sin(clock * 47 * k + 2)) * 0.5;
      ship.position.set(jolt(1), jolt(1.13), jolt(0.91));
      ship.updateMatrixWorld(true);
      const window_ = seat === 'window' && !gone;
      if (window_) {
        sat ??= [turned, risen];
        const aside = Math.atan2(Math.sin(turned - sat[0]), Math.cos(turned - sat[0]));
        eye.position.set(jolt(0.8) * 0.3, 0.4, -3);
        eye.rotation.set(0.02 + v[1] * -0.8 - Math.tanh(risen - sat[1]) * 0.9, v[0] * 0.35 + Math.tanh(aside) * 1.2, jolt(0.5) * 0.3 + 0.4 * ship.rotation.z, 'YXZ');
        eye.fov = Math.min(88, Math.max(20, (tall() ? 78 : 62) * near));
      } else {
        const a = v[0] + turned;
        const b = Math.min(1.45, Math.max(-1.45, v[1] + risen));
        eye.position.set(Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)).multiplyScalar(dist * v[2]);
        eye.lookAt(0, 0, 0);
      }
      eye.updateProjectionMatrix();
      eye.updateMatrixWorld();
      far.copy(eye, false);
      far.position.set(0, 0, 0);
      far.updateMatrixWorld();

      // --- rays of the screen
      const inv = eye.projectionMatrixInverse;
      const ray = (x: number, y: number, out: Vector3): Vector3 => { out.set(x, y, 0.5).applyMatrix4(inv); return out.divideScalar(-out.z || 1); };
      ray(0, 0, u.uRayF.value);
      ray(1, 0, u.uRayX.value).sub(u.uRayF.value);
      ray(0, 1, u.uRayY.value).sub(u.uRayF.value);
      turn.extractRotation(eye.matrixWorld);
      for (const r of [u.uRayF.value, u.uRayX.value, u.uRayY.value]) r.applyMatrix4(turn);
      const [W, H] = [renderer.domElement.width, renderer.domElement.height];
      u.uView.value.set(W, H);
      u.uMid.value.set(-eye.projectionMatrix.elements[8], -eye.projectionMatrix.elements[9]);

      // --- lightning
      let strongest = 0;
      u.uFlashing.value.set(0, 0, 0);
      flashes.forEach((f) => (f.w = 0));
      for (const b of bolts) b.visible = false;
      for (const [at, where, strong, bolt] of STRIKES) {
        const k = t - at;
        if (k < 0 || k > 0.95) continue;
        // it flickers: two or three strokes down the same way
        const power = strong * Math.max(Math.exp(-k * 13), 0.75 * Math.exp(-Math.max(0, k - 0.16) * 15) * (k > 0.16 ? 1 : 0), 0.9 * Math.exp(-Math.max(0, k - 0.34) * 7) * (k > 0.34 ? 1 : 0));
        const tower = TOWERS[where];
        const way = bolt >= 0 ? PATHS[bolt][0].clone().lerp(PATHS[bolt][1], 0.4) : p.set(tower[0], -18, tower[1]).clone();
        flashes[where].set(way.x, way.y, way.z, 7 * power);
        if (power <= strongest) continue;
        strongest = power;
        u.uFlashDir.value.set(way.x, way.y - h, way.z).normalize();
        u.uFlashing.value.set(0.74, 0.82, 1).multiplyScalar(1.5 * power);
        if (bolt < 0) continue;
        const m = bolts[bolt];
        m.visible = true;
        m.position.y = -h;
        const b = (m.material as ShaderMaterial).uniforms;
        b.uPower.value = Math.min(1.6, power * 1.5);
        b.uGrown.value = Math.min(1, k / 0.05 + 0.1);
        b.uWhole.value.set(W, H);
        airLook.uniforms.uFar.value = Math.hypot(way.x, way.z);
      }

      // --- light
      const low = Math.max(0, 1 - Math.exp(-bar * 0.19));
      const gain = Math.min(9, 1 / Math.max(0.02, Math.exp(-bar * 0.15)) ** 0.4) * (1 - ease((depth - 112) / 50) * 0.9);
      u.uGain.value = inSpace ? 1 : gain;
      u.uSun.value.copy(inSpace ? sunSpace : sunLow);
      // clouds over the ship take the sun away
      const covered = inSpace ? 0 : Math.max(0.94 * ease((20 - h) / 12), 0);
      const day = [Math.exp(-bar * 0.09), Math.exp(-bar * 0.15), Math.exp(-bar * 0.26)];
      u.uSunny.value.set(day[0], day[1] * 0.96, day[2] * 0.9).multiplyScalar(1.9 * (1 - covered) * (inSpace ? 1.15 : 1));
      if (inSpace) {
        u.uOver.value.setScalar(0.02);
        u.uUnder.value.set(0.5, 0.4, 0.31).multiplyScalar(0.8 * ease(t / 14) + 0.12);
      } else {
        u.uOver.value.set(day[0] * 0.52, day[1] * (0.56 - 0.1 * low), day[2] * (0.62 - 0.2 * low));
        u.uUnder.value.set(day[0] * 0.5, day[1] * 0.42, day[2] * 0.34).multiplyScalar(1 + 0.7 * low);
      }
      // in the dark there are the ship's own lights, then the glow of everything
      const dark = ease((depth - 90) / 60);
      u.uOver.value.multiplyScalar(1 - 0.7 * dark).add(p.set(0.3, 0.35, 0.42).multiplyScalar(dark));
      const ember = ease((warm - 800) / 1500);
      u.uUnder.value.multiplyScalar(1 - 0.7 * dark).add(p.set(0.9, 0.3, 0.08).multiplyScalar(ember * 0.9));
      u.uOver.value.add(p.set(0.5, 0.13, 0.03).multiplyScalar(ember * 0.6));
      u.uWarm.value = warm;

      // --- the ship
      const s = shipLook.uniforms;
      s.uCrush.value = gone ? 1 : 0.86 * ease((t - 141) / 26) ** 1.5 * (0.94 + 0.06 * Math.sin(t * 5));
      s.uGain.value = u.uGain.value + (1.3 - u.uGain.value) * dark;
      s.uGone.value = gone;
      s.uSkin.value = depth > 40 ? warm + 180 * ease((t - 158) / 9) : 200;
      s.uEntry.value = entry * (0.85 + 0.15 * Math.sin(clock * 23));
      wind.set(0, inSpace ? -0.55 : -0.8 - ease((t - 24) / 8), -0.9 * (1 - ease((t - 24) / 10))).normalize();
      s.uWind.value.copy(wind);
      s.uLamps.value = ease((t - 15) / 8); // from then on it's scorched
      s.uThrust.value = 0.5 * (1 - ease((t - 9) / 3));
      body.visible = !window_ && gone < 8;
      blaze.visible = entry > 0.01;
      if (blaze.visible) {
        blaze.quaternion.setFromUnitVectors(p.set(0, 1, 0), q.copy(wind).negate());
        blaze.position.copy(ship.position).addScaledVector(wind, window_ ? 7.5 : 5.2);
        for (const m of shells) (m.material as ShaderMaterial).uniforms.uPower.value = entry * (window_ ? 0.45 : 0.9);
      }

      // --- what rushes past
      const ice = ease((34 - h) / 10) * (1 - ease((6 - h) / 8));
      const rain = ease((-36 - h) / 10) * (1 - ease((-76 - h) / 14));
      const helium = ease((t - 184) / 4) * (1 - ease((t - 202) / 6));
      const r = rushLook.uniforms;
      r.uDir.value.copy(wind).negate();
      const speed = entry > 0.05 ? 60 : helium > 0 ? 9 : 26;
      r.uShift.value.addScaledVector(r.uDir.value, dt * speed);
      for (const k of ['x', 'y', 'z'] as const) r.uShift.value[k] %= 44;
      r.uLong.value = entry > 0.05 ? 5 : helium > 0 ? 0.5 : 1.3;
      r.uShow.value = Math.max(0.75 * entry, 0.3 * ice, 0.26 * rain, 0.8 * helium);
      r.uTint.value.set(1, 0.95, 0.9);
      if (entry > 0.05) r.uTint.value.set(1, 0.62, 0.28);
      else if (helium > 0) r.uTint.value.set(1, 0.92, 0.72);
      else r.uTint.value.copy(u.uOver.value).multiplyScalar(u.uGain.value * 1.2);
      rush.visible = r.uShow.value > 0.01;
      const stones = ease((t - 89) / 4) * (1 - ease((t - 113) / 6));
      hail.visible = stones > 0.01;
      hailLook.uniforms.uShow.value = stones;
      hailLook.uniforms.uSize.value = H / (2 * Math.tan((eye.fov * rad) / 2));
      hailLook.uniforms.uShift.value.y = (hailLook.uniforms.uShift.value.y - dt * 13) % 40;
      hailLook.uniforms.uShift.value.x = (hailLook.uniforms.uShift.value.x + dt * 2.4) % 40;

      // --- what is behind
      const mix = ease((depth - 118) / 70);
      const b = backLook.uniforms;
      b.uMix.value = mix;
      const e = deepLook.uniforms;
      e.uFall.value = fallen;
      e.uMetal.value = ease((t - MOMENTS.metal + 2) / 7);
      e.uCore.value = ease((t - MOMENTS.core + 3) / 8);
      const blind = Math.max(entry ** 3 * 0.93 * (1 - 0.25 * Math.sin(clock * 9) ** 2), 0);
      const burst = gone ? Math.exp(-Math.max(0, gone - 0.22) * 2.2) * ease(gone / 0.22) : 0;
      const whole = Math.max(ease((t - MOMENTS.cut + 3) / 3), 0);
      // hide the change from the round planet to the flat clouds
      const change = Math.exp(-(((t - MOMENTS.fire - 1.6) / 1.5) ** 2));
      b.uWhite.value = blind * 0.5;
      veilLook.uniforms.uPower.value = Math.max(change * 0.97, burst * 0.72, whole);
      (veilLook.uniforms.uBlaze.value as Vector3).set(1, burst > change ? 0.8 : 0.88, burst > change ? 0.55 : 0.72);
      veil.visible = veilLook.uniforms.uPower.value > 0.004;
      port.visible = window_;
      crackLook.uniforms.uCracked.value = ease((t - 146) / 21);
      cracks.visible = window_ && t > 146;

      // --- words
      const pressure = bar / 1.013;
      write(cells[0], pressure < 0.01 ? 'almost none' : pressure < 0.95 ? `${Math.round(pressure * 100)}% of the air’s` : pressure < 9.5 ? `${pressure.toFixed(1)} times the air’s` : `${about(pressure)} times the air’s`);
      const c = warm - 273.15;
      write(cells[1], entry > 0.35 ? 'about 15,000 °C in front' : h > 300 ? 'the cold of space' : depth < 135 ? `${c < 0 ? 'minus ' : ''}${Math.abs(Math.round(c))} °C` : `about ${about(c)} °C`);
      const gale = windIn(depth);
      write(cells[2], h > 300 || depth > 3000 ? 'none' : depth > 135 ? 'nobody knows' : `about ${about(gale)} km/h`);
      const lit = sunIn(depth) * 100;
      write(cells[3], lit > 97 ? 'all of it' : lit >= 1 ? `about ${about(lit)}%` : lit > 0.02 ? 'less than 1%' : 'none');

      // --- draw
      const finale = t >= MOMENTS.cut;
      if (finale !== last) {
        last = finale;
        buttons.forEach((b, i) => {
          (b as HTMLButtonElement).disabled = finale && i < 2;
          b.setAttribute('aria-pressed', String(SEATS[i][0] === (finale ? 'cut' : seat)));
        });
        table.hidden = finale;
      }
      if (!ended) {
        stood = null;
        for (const n of [here, ...names]) n.show = 0;
      }
      if (ended) {
        // it always opens with the cut towards you
        stood ??= [turned, risen, near];
        const a = turned - stood[0] + 0.3 + 0.06 * Math.sin(clock * 0.15);
        const e = Math.min(1.4, Math.max(-1.4, risen - stood[1] + 0.26));
        eye.near = 0.05;
        eye.far = 60;
        eye.fov = camera.fov;
        eye.position.set(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)).multiplyScalar((tall() ? 5.4 : 3.1) * Math.min(2.2, Math.max(0.45, near / stood[2])));
        eye.lookAt(0, 0, 0);
        eye.updateProjectionMatrix();
        eye.updateMatrixWorld();
        here.at.copy(WAY).multiplyScalar(Math.min(1.12, 1 + h / JUPITER_R)).applyEuler(ball.rotation);
        // the words lie on the cut: from behind there is nothing to point at
        const open = Math.cos(a) * Math.cos(e) > 0.06;
        rope.visible = open;
        names.forEach((n, i) => {
          n.show = open ? 0.95 : 0;
          n.more = (!tall() && MORE[i]) || undefined;
        });
        here.show = open && !finale ? 1 : 0;
        renderer.render(cut, eye);
        tags.draw(eye);
        return;
      }
      const auto = renderer.autoClear;
      if (inSpace) {
        // in units of Jupiter's own size
        const away = 1 + Math.max(h, 1500) / JUPITER_R;
        const tip = smoothWay([[0, 0.16], [9, 0.34], [15, 0.9], [19, 1.25]], t);
        planet.group.position.set(-0.12 * away * (1 - ease(t / 14)), -Math.sin(tip), -Math.cos(tip)).normalize().multiplyScalar(away);
        planet.body.rotation.y = 2.1 + 0.003 * clock;
        planet.setLight(sunSpace, white);
        planet.update(dt, clock, 0.02);
        far.near = 0.005;
        far.far = 40;
        far.updateProjectionMatrix();
        renderer.render(space, far);
      } else {
        const to = renderer.getRenderTarget();
        const k = Math.min(0.5, 900 / W, 620 / H);
        const [w2, h2] = [Math.max(8, Math.round(W * k)), Math.max(8, Math.round(H * k))];
        for (const x of [air, deep]) if (x.width !== w2 || x.height !== h2) x.setSize(w2, h2);
        (b.uDot.value as Vector2).set(1 / w2, 1 / h2);
        if (mix < 1) {
          airLook.uniforms.uH.value = h;
          airLook.uniforms.uBar.value = bar;
          (airLook.uniforms.uWay.value as Vector2).set(t * 0.55, -t * 0.2);
          airLook.uniforms.uGrain.value = dt > 0 ? (frames * 0.618) % 1 : 0;
          renderer.setRenderTarget(air);
          renderer.render(airScene, far);
        }
        if (mix > 0) {
          renderer.setRenderTarget(deep);
          renderer.render(deepScene, far);
        }
        renderer.setRenderTarget(to);
        far.near = 0.5;
        far.far = 900;
        far.updateProjectionMatrix();
        back.visible = true;
        renderer.render(storm, far);
      }
      renderer.autoClear = false;
      renderer.clearDepth();
      renderer.render(scene, eye);
      renderer.autoClear = auto;
      tags.draw(eye);
    },
    dispose() {
      tags.dispose();
      planet.dispose();
      for (const x of all) x.dispose();
      for (const x of [scene, space, storm, airScene, deepScene, cut]) x.clear();
    },
  };
  sit('ship');
  return show;
};
