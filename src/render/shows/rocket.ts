import {
  BackSide, BoxGeometry, BufferAttribute, BufferGeometry, CustomBlending, DepthTexture, DoubleSide, Float32BufferAttribute, FrontSide, GLSL3, Group, InstancedBufferAttribute, InstancedBufferGeometry,
  Matrix3, Matrix4, Mesh, NearestFilter, OneFactor, OneMinusSrcAlphaFactor, OrthographicCamera, PerspectiveCamera, Points, Scene, ShaderMaterial, UnsignedIntType, Vector3, Vector4, WebGLRenderTarget,
  type Side, type Texture,
} from 'three';
import { clockText, flightAt, flownAt, HEADING, PAD, SECONDS, secondAt, sunAt, WHEN } from '../../core/ascent';
import { el } from '../../ui/plain';
import { mulberry32 } from '../../gen/rng';
import { armGeometry, ARM_HINGE, ARMS, DECK, padGeometry } from '../launchPad';
import { noiseVolumeSmooth } from '../noiseTexture';
import { BACK_F, BACK_V, EARTH_R, HULL_F, HULL_V, ICE_F, ICE_V, JET_F, JET_V, PUFF_F, PUFF_V, SHADE, SHADE_F, SHADE_V } from '../rocketShaders';
import { AT, F1_AT, J2_AT, paintSheet, saturnParts } from '../saturn';
import type { MakeShow, ShowStage } from '../showView';
import { solarMap } from '../solarMaps';
import { ease, Tags } from './parts';

const STAGES: [number, string, string][] = [
  [-99, 'Apollo 11 is ready', 'Cape Kennedy, 16 July 1969. Three astronauts sit on top of a rocket as high as a 36-storey building. Nine tenths of its weight is fuel.'],
  [WHEN.ignition, 'Ignition', 'Five engines light up and need nine seconds to reach full power. Together they burn 13 tonnes of fuel every second. Four arms still hold the rocket down.'],
  [0.3, 'Lift-off', 'Slowly at first: it takes about ten seconds just to get past its own tower. Sheets of ice crack off the cold tanks.'],
  [WHEN.roll, 'Tower cleared', 'The rocket rolls a little and leans out over the sea, towards the east. The Earth spins that way, and lends it a push.'],
  [56, 'Faster than sound', 'For a moment a collar of fog wraps around it. Soon after, the air presses on it harder than at any other time of the flight.'],
  [100, 'The sky turns black', 'Most of the air is below now. With nothing to hold them together, the flames spread out wide.'],
  [WHEN.cutoff - 4, 'The first stage falls away', 'Two and a half minutes, and about 2,000 tonnes of fuel are gone. The empty stage drops into the Atlantic, and five new engines light up.'],
  [WHEN.skirt - 2, 'Ring off, tower off', 'The ring around the engines slips away. Then the escape tower on the tip, which was there to save the crew, pulls off the cover. Now they have a window to look out of.'],
  [225, 'The long push', 'Almost no flame to see: this stage burns hydrogen, and that burns nearly clear. It climbs less now, and gets faster and faster.'],
  [WHEN.cutoff2 - 3, 'The second stage falls away', 'Nine minutes. One engine takes over for the last push.'],
  [WHEN.cutoff3 - 1, 'In orbit', 'Engine off, and everything floats. They’re 191 km up and go round the Earth in an hour and a half. They fall all the time, but the Earth curves away just as fast.'],
  [1100, 'Once round the world', 'Over Africa, towards the first sunset. After one and a half rounds the engine will light again and send them to the Moon.'],
];
/** What was said on the radio (NASA's air-to-ground transcript). */
const RADIO: [number, string, string][] = [
  [13, 'Armstrong', 'Roger. We got a roll program.'],
  [62, 'Houston', 'Apollo 11, Houston. You’re good at 1 minute.'],
  [137, 'Armstrong', 'Inboard cut-off.'],
  [164, 'Armstrong', 'Staging.'],
  [193, 'Armstrong', 'We’ve got skirt sep.'],
  [198.5, 'Armstrong', 'Tower’s gone.'],
  [208, 'The crew', 'Houston, be advised the visual is GO today.'],
  [216, 'The crew', 'Yes. They finally gave me a window to look out.'],
  [335, 'The crew', 'You sure sound clear down there, Bruce. Sounds like you’re sitting in your living room.'],
  [WHEN.cutoff3 + 2.5, 'Armstrong', 'Shutdown.'],
  [726, 'Houston', 'Apollo 11, this is Houston. You are confirmed GO for orbit.'],
];
type Seat = 'beside' | 'aboard' | 'ground';
const SEATS: [Seat, string][] = [['beside', 'Beside it'], ['aboard', 'On board'], ['ground', 'Riverside']];

const PUFFS = 290;
const FOCUS: [number, number][] = [[-20, 62], [WHEN.apart - 3, 62], [WHEN.second + 3, 66], [WHEN.escape + 8, 74], [WHEN.cutoff2, 74], [WHEN.third + 4, 86]];
const along = (list: [number, number][], x: number): number => {
  for (let i = 1; i < list.length; i++) if (x < list[i][0]) return list[i - 1][1] + (list[i][1] - list[i - 1][1]) * ease((x - list[i - 1][0]) / (list[i][0] - list[i - 1][0]));
  return list[list.length - 1][1];
};
const rad = Math.PI / 180;

export const rocketShow = (cape: Texture[], toMoon: () => void): MakeShow => (sky, renderer, camera) => {
  const noise = noiseVolumeSmooth();
  const today = solarMap('Earth')!;
  const scene = new Scene();
  const eye = new PerspectiveCamera();
  eye.matrixAutoUpdate = true;

  // --- what everything shares; "pad axes" are x east, y up, z south at the launch pad --------------
  const shade = new WebGLRenderTarget(2048, 2048, { depthBuffer: true });
  shade.depthTexture = new DepthTexture(2048, 2048, UnsignedIntType);
  shade.texture.minFilter = shade.texture.magFilter = NearestFilter;
  const u = {
    uSun: { value: new Vector3() }, uSunHere: { value: new Vector3() }, uSunC: { value: new Vector3() }, uSkyC: { value: new Vector3() }, uEarthC: { value: new Vector3() }, uHaze: { value: new Vector3() }, uThick: { value: 0 },
    uShade: { value: shade.depthTexture }, uShadeM: { value: new Matrix4() }, uLow: { value: new Vector3() }, uHigh: { value: new Vector3() }, uToPad: { value: new Matrix4() },
    uFireHere: { value: new Vector3() }, uFireAt: { value: new Vector3() }, uFire: { value: 0 }, uNear: { value: 1 }, uFrost: { value: 1 }, uNoise: { value: noise }, uTime: { value: 0 }, uPaint: { value: paintSheet() }, uStars: { value: sky },
    uRayF: { value: new Vector3() }, uRayX: { value: new Vector3() }, uRayY: { value: new Vector3() }, uUp: { value: new Vector3() }, uAt: { value: new Vector3() }, uH: { value: 0 }, uToMap: { value: new Matrix3() }, uToStars: { value: new Matrix3() },
    uBroken: { value: 1 }, uPx: { value: 0.001 }, uCape0: { value: cape[0] }, uCape1: { value: cape[1] }, uCape2: { value: cape[2] }, uToday: { value: today.surface }, uClouds: { value: today.cloudsWater ?? today.surface },
    uG: { value: 0 }, uScreen: { value: 800 }, uRocket: { value: new Matrix4() }, uRise: { value: 0 },
  };
  const see = (vertexShader: string, fragmentShader: string, more: object = {}, uniforms: object = {}): ShaderMaterial => new ShaderMaterial({ glslVersion: GLSL3, vertexShader, fragmentShader, uniforms: { ...u, ...uniforms }, ...more });
  const clear = { transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor };

  const wide = new BufferGeometry().setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const back = new Mesh(wide, see(BACK_V, BACK_F, { depthTest: false, depthWrite: false }));
  back.frustumCulled = false;
  back.renderOrder = -10;
  scene.add(back);

  // --- the rocket and the pad ----------------------------------------------------------------------
  const hull = (side: Side = FrontSide, hot = false): ShaderMaterial => see(HULL_V, HULL_F, { side }, { uHot: { value: new Vector4(0, 1, hot ? 1 : 0, 0) } });
  const parts = saturnParts();
  const skin = { first: hull(DoubleSide), ring: hull(DoubleSide), second: hull(DoubleSide), third: hull(DoubleSide), escape: hull(DoubleSide) };
  const rocket = new Group();
  const piece = Object.fromEntries(Object.entries(parts).map(([k, g]) => {
    const m = new Mesh(g, skin[k as keyof typeof skin]);
    m.frustumCulled = false;
    rocket.add(m);
    return [k, m];
  })) as Record<keyof typeof parts, Mesh<BufferGeometry, ShaderMaterial>>;
  scene.add(rocket);

  const site = new Group();
  const stone = hull(DoubleSide);
  const ground = new Mesh(padGeometry(), stone);
  site.add(ground);
  const arms = ARMS.map(([h, r]) => {
    const m = new Mesh(armGeometry(-ARM_HINGE[2] - r - 0.4), stone);
    m.position.set(ARM_HINGE[0] - 3.5, DECK + h, ARM_HINGE[2]);
    site.add(m);
    return m;
  });
  scene.add(site);

  // tower and pad keep still, so their shadows are worked out once
  const sun0 = new Vector3(...sunAt(0));
  {
    const lamp = new OrthographicCamera(-SHADE, SHADE, SHADE, -SHADE, 10, 900);
    const mid = new Vector3(-40, 40, -20);
    lamp.position.copy(mid).addScaledVector(sun0, 450);
    lamp.lookAt(mid);
    lamp.updateMatrixWorld();
    const only = new ShaderMaterial({ glslVersion: GLSL3, vertexShader: SHADE_V, fragmentShader: SHADE_F, side: DoubleSide });
    const room = new Scene();
    room.overrideMaterial = only;
    const copy = site.clone();
    room.add(copy);
    const was = renderer.getRenderTarget();
    renderer.setRenderTarget(shade);
    renderer.clear();
    renderer.render(room, lamp);
    renderer.setRenderTarget(was);
    u.uShadeM.value.multiplyMatrices(lamp.projectionMatrix, lamp.matrixWorldInverse);
    only.dispose();
  }

  // --- fire ------------------------------------------------------------------------------------------
  const box = new BoxGeometry(2, 1, 2);
  const jet = (kerosene: boolean, engines: number, ring: number): Mesh<BoxGeometry, ShaderMaterial> => {
    const m = new Mesh(box, see(JET_V, JET_F, { ...clear, side: BackSide }, { uForm: { value: new Vector4(200, 10, 7, engines) }, uKind: { value: new Vector4(kerosene ? 1 : 0, 0, 0, ring) }, uBack: { value: new Matrix4() } }));
    m.frustumCulled = false;
    m.renderOrder = 6;
    rocket.add(m);
    return m;
  };
  const jets = [jet(true, 5, F1_AT), jet(false, 5, J2_AT), jet(false, 1, 0)];

  // --- smoke -----------------------------------------------------------------------------------------
  const quad = new InstancedBufferGeometry();
  quad.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  quad.setIndex([0, 1, 2, 0, 2, 3]);
  const at = new InstancedBufferAttribute(new Float32Array(PUFFS * 4), 4);
  const look = new InstancedBufferAttribute(new Float32Array(PUFFS * 4), 4);
  quad.setAttribute('aAt', at);
  quad.setAttribute('aLook', look);
  const puffs = new Mesh(quad, see(PUFF_V, PUFF_F, clear));
  puffs.frustumCulled = false;
  puffs.renderOrder = 7;
  scene.add(puffs);
  const rnd = mulberry32(11);
  const dice = Array.from({ length: PUFFS }, () => [rnd(), rnd(), rnd(), rnd()] as const);
  const list: { x: number; y: number; z: number; w: number; age: number; n: number; hot: number; thick: number; far: number }[] = [];

  const flakes = new BufferGeometry();
  {
    const n = 900;
    const a = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) a.set([rnd() * 6.283, rnd() < 0.6 ? 25 + 13 * rnd() : 49 + 32 * rnd(), -0.8 + 10 * rnd() ** 1.4, rnd()], i * 4);
    flakes.setAttribute('aIce', new BufferAttribute(a, 4));
    flakes.setAttribute('position', new BufferAttribute(new Float32Array(n * 3), 3));
  }
  const ice = new Points(flakes, see(ICE_V, ICE_F, clear));
  ice.frustumCulled = false;
  ice.renderOrder = 5;
  scene.add(ice);

  // --- the panel ------------------------------------------------------------------------------------
  let seat: Seat = 'beside';
  /** which way the view was turned when this place was taken */
  let sat: [number, number] | null = null;
  let show: ReturnType<MakeShow> | null = null;
  const more = el('div');
  const seats = el('div', 'show-jumps');
  const buttons = SEATS.map(([id, label]) => {
    const b = el('button', '', label);
    b.addEventListener('click', () => sit(id));
    seats.append(b);
    return b;
  });
  const sit = (id: Seat): void => {
    seat = id;
    sat = null;
    if (show) show.settle = 0.9; // each place starts at its own distance
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(SEATS[i][0] === id)));
  };
  const table = el('dl', 'flight-numbers');
  const cells = ['Height', 'Speed', 'Push on the crew', 'Distance flown'].map((name) => {
    const d = el('dd');
    const row = el('div');
    row.append(el('dt', '', name), d);
    table.append(row);
    return d;
  });
  const radio = el('p', 'note radio');
  radio.setAttribute('aria-live', 'polite');
  more.append(seats, table, radio);
  const write = (d: HTMLElement, s: string): void => {
    if (d.textContent !== s) d.textContent = s;
  };

  const tags = new Tags();
  const names = ([['Three astronauts', 100], ['Third stage', 79], ['Second stage', 57], ['First stage', 31]] as const).map(([n, y]) => ({ tag: tags.add(n, new Vector3(), { size: 13 }), y }));

  // --- where things are ------------------------------------------------------------------------------
  // the way goes along a great circle; scene axes are the pad's, carried along it
  const ahead = new Vector3(Math.sin(HEADING * rad), 0, -Math.cos(HEADING * rad));
  const side = new Vector3().crossVectors(new Vector3(0, 1, 0), ahead).normalize();
  const turn = new Matrix4();
  const unturn = new Matrix4();
  const m3 = new Matrix3();
  {
    // from pad axes to the map: x to the meridian of Greenwich, z to the North Pole
    const [la, lo] = [PAD.lat * rad, PAD.lon * rad];
    const e = [-Math.sin(lo), Math.cos(lo), 0];
    const up = [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)];
    const s = [Math.sin(la) * Math.cos(lo), Math.sin(la) * Math.sin(lo), -Math.cos(la)];
    u.uToMap.value.set(e[0], up[0], s[0], e[1], up[1], s[1], e[2], up[2], s[2]);
  }
  const R = EARTH_R * 1000;
  const focus = new Vector3();
  const [p, q, w, axis] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  const lean = new Matrix4();
  const roll = new Matrix4();
  const seen = new Matrix4();
  /** From metres round the pad to the scene at `g`. */
  const fromPad = (v: Vector3): Vector3 => v.sub(focus).applyMatrix4(unturn);
  /** Where a point of the rocket is, `y` up from its end, in pad metres, at any moment; near the pad only. */
  const wayAt = (g: number, y: number, out: Vector3): Vector3 => {
    const f = flightAt(g);
    const l = f.lean;
    return out.copy(ahead).multiplyScalar(f.way + Math.sin(l) * y).setY(f.height + DECK + Math.cos(l) * y - (f.way * f.way) / (2 * R));
  };
  const spin = (m: Mesh, y: number, x: number, z: number, drop: number, aside: number): void => {
    m.position.set(aside, -drop, 0);
    m.rotation.set(x, 0, z);
    // it tumbles about its own middle
    p.set(0, y, 0).applyEuler(m.rotation);
    m.position.add(q.set(0, y, 0).sub(p));
  };

  const stages: ShowStage[] = STAGES.map(([g, title, text]) => ({ at: g < -50 ? 0 : secondAt(g), title, text }));
  /** how high the camera has to stay over the ground there, metres */
  const clearAt = (x: number, z: number): number => {
    if (Math.abs(x) < 9 && z > -34 && z < -15) return DECK + 128;
    if (Math.abs(x) < 26 && z > -42 && z < 18) return DECK + 4;
    return Math.abs(x) < 102 && Math.abs(z) < 104 ? 16 : 3.5;
  };
  const shake = new Vector3();
  const turnUp = new Vector3();
  show = {
    name: 'Ride a Saturn V', seconds: SECONDS, scene, stages, waits: 'Launch', from: new Vector3(-0.72, 0.06, -0.7), extra: more, reach: [0.25, 6],
    distance: (t: number) => (innerWidth < innerHeight ? 1.5 : 1) * along([[-20, 215], [8, 215], [24, 260], [90, 330], [150, 300], [170, 190], [215, 150], [540, 120], [570, 92], [700, 80], [730, 62], [1500, 62]], flownAt(t)),
    clock: (t: number) => clockText(flownAt(t)),
    after: [{ label: 'Go to where it landed', act: toMoon }],
    bangs: [secondAt(WHEN.apart)],
    roar(t: number): number {
      const g = flownAt(t);
      const burn = Math.max(ease((g - WHEN.ignition) / 5) * (g < WHEN.cutoff ? 1 : 0), 0);
      const far = seat === 'ground' ? 0.9 * Math.exp(-flightAt(g).height / 30_000) : 1 - 0.45 * ease((g - 60) / 90);
      const later = g > WHEN.second && g < WHEN.cutoff3 && !(g > WHEN.cutoff2 && g < WHEN.third) && seat !== 'ground' ? 0.16 : 0;
      return Math.max(burn * far, later);
    },
    tone(t: number) {
      // the beep before and after each call on the radio
      const g = flownAt(t);
      const on = RADIO.some(([s]) => g >= s - 0.3 && g < s && t > 0);
      return { hz: 2525, gain: on ? 0.05 : 0 };
    },
    notes: [
      'Height, speed and times are those NASA measured on Apollo 11, and the words on the radio are the real ones. The long burns go by faster here, the rest runs at its true speed.',
      'The rocket, its tower and the platform have their real sizes. Small parts, the exact paint, flames, smoke and the clouds near the pad are drawn to look like the films of that day.',
      'The coast is a picture by the Sentinel-2 satellites from our time, so you can see newer buildings. Real cameras in space would show no stars beside the bright Earth; here a few are left in.',
    ],
    frame(t: number, time: number) {
      const g = flownAt(t);
      const f = flightAt(g);
      u.uTime.value = time % 600;
      u.uG.value = g;

      // the rocket, and the scene that goes with it
      const phi = f.way / R;
      turnUp.set(0, Math.cos(phi), 0).addScaledVector(ahead, Math.sin(phi));
      turn.makeRotationAxis(side, phi);
      unturn.copy(turn).transpose();
      const high = along(FOCUS, g);
      axis.set(0, Math.cos(f.lean), 0).addScaledVector(ahead, Math.sin(f.lean));
      // the middle of the scene: a point on the rocket
      w.copy(axis).multiplyScalar(high).applyMatrix4(turn);
      const r = f.height + DECK;
      focus.copy(turnUp).multiplyScalar(r).add(p.copy(ahead).multiplyScalar(Math.sin(phi) * R)).add(q.set(0, R * (Math.cos(phi) - 1), 0)).add(w);
      lean.makeRotationAxis(side, f.lean);
      // it turns 18 degrees after the tower, so that the crew lies head down over the sea
      roll.makeRotationY((-18 + 18 * ease((g - WHEN.roll) / 14)) * -rad);
      rocket.matrixAutoUpdate = false;
      rocket.matrix.multiplyMatrices(lean, roll).setPosition(p.copy(axis).multiplyScalar(-high));
      rocket.updateMatrixWorld(true);

      // --- stages that have gone
      const a1 = g - WHEN.apart;
      const gone1 = Math.max(0, a1);
      spin(piece.first, 20, 0.0016 * gone1 * gone1, 0.0022 * gone1 * gone1, 1.6 * gone1 + 4.6 * gone1 * gone1, 0);
      piece.first.visible = gone1 < 40;
      const gone2 = Math.max(0, g - WHEN.skirt);
      spin(piece.ring, 45.3, 0.05 * gone2, 0.07 * gone2, 1.2 * gone2 + 3.4 * gone2 * gone2, 0);
      piece.ring.visible = gone2 < 40;
      const gone3 = Math.max(0, g - WHEN.escape);
      const fly = gone3 < 3.2 ? 24 * gone3 * gone3 : 24 * 3.2 ** 2 + 48 * 3.2 * (gone3 - 3.2);
      spin(piece.escape, 103, 0.02 * gone3, -0.07 * gone3, -fly, 0.32 * fly);
      piece.escape.visible = gone3 < 14;
      const gone4 = Math.max(0, g - WHEN.apart2);
      spin(piece.second, 60, 0.0012 * gone4 * gone4, 0.0016 * gone4 * gone4, 1.3 * gone4 + 1.9 * gone4 * gone4, 0);
      piece.second.visible = gone4 < 60;

      // --- engines
      const air = Math.exp(-f.height / 8000);
      const spread = ease((f.height - 8000) / 60_000);
      const burn1 = g >= WHEN.ignition && g < WHEN.cutoff ? ease((g - WHEN.ignition) / 4) : g >= WHEN.cutoff ? Math.exp(-(g - WHEN.cutoff) * 3) * (g < WHEN.cutoff + 2 ? 1 : 0) : 0;
      const burn2 = g > WHEN.second && g < WHEN.cutoff2 ? ease((g - WHEN.second) / 2) : 0;
      const burn3 = g > WHEN.third && g < WHEN.cutoff3 ? ease((g - WHEN.third) / 2) : 0;
      const set = (i: number, y: number, on: number, long: number, end: number, start: number): void => {
        const j = jets[i];
        j.visible = on > 0.01;
        if (!j.visible) return;
        const un = j.material.uniforms;
        j.position.copy(i ? q.set(0, y, 0) : q.set(0, 0.3, 0).applyEuler(piece.first.rotation).add(piece.first.position));
        j.updateMatrixWorld();
        un.uForm.value.x = long;
        un.uForm.value.y = end;
        un.uForm.value.z = start;
        un.uKind.value.y = i ? 1 : spread;
        un.uKind.value.z = on * (i ? 1 : 1 - 0.45 * spread);
        un.uBack.value.copy(j.matrixWorld).invert();
      };
      const onPad = Math.min(1, (f.height + 20) / 190); // there is no room under it at first
      set(0, 0, burn1, (Math.min(230, DECK + 3 + f.height * 1.15) + 420 * spread) * (0.3 + 0.7 * burn1), 7 + 9 * onPad * (1 - spread) + 95 * spread, 6.6);
      set(1, AT.second - 4.5, burn2, 75, 20, 3.9);
      set(2, AT.third - 4.2, burn3, 42, 11, 1.15);
      // the fire stands for its light a little below the engines
      u.uFire.value = burn1 * (1 - 0.8 * spread) * (0.94 + 0.06 * Math.sin(time * 41) * Math.sin(time * 27));
      p.set(0, -14 - 12 * onPad, 0).applyMatrix4(rocket.matrix);
      u.uFireHere.value.copy(p);
      u.uFireAt.value.copy(p.applyMatrix4(turn).add(focus));
      for (const k of Object.keys(skin) as (keyof typeof skin)[]) skin[k].uniforms.uHot.value.z = 0;
      skin.first.uniforms.uHot.value.set(-0.5, 7, burn1 * 0.5 + (g > WHEN.cutoff ? 0.8 * Math.exp(-(g - WHEN.cutoff) * 0.25) : 0), 0);
      u.uFrost.value = 1 - 0.85 * ease((g - 2) / 60);

      // --- light
      const [sx, sy, sz] = sunAt(Math.max(0, g));
      u.uSun.value.set(sx, sy, sz);
      const sun = u.uSunHere.value.copy(u.uSun.value).applyMatrix4(unturn);
      const low = Math.max(0.02, sun.y);
      const way = (air * 1.0) / (low + 0.05);
      const dip = Math.acos(R / (R + f.height));
      const lit = ease((Math.asin(sun.y) + dip) / 0.05);
      const red = f.height > 20_000 ? ease((0.14 - Math.asin(sun.y) - dip) / 0.14) : 0;
      u.uSunC.value.set(2.5 * Math.exp(-0.07 * way), 2.42 * Math.exp(-0.13 * way) * (1 - 0.45 * red), 2.3 * Math.exp(-0.28 * way) * (1 - 0.75 * red)).multiplyScalar(lit);
      const day = ease((sun.y + 0.1) / 0.35);
      u.uSkyC.value.set(0.2, 0.33, 0.58).multiplyScalar((0.04 + 0.96 * Math.exp(-f.height / 14_000)) * day);
      u.uEarthC.value.set(0.17, 0.25, 0.33).lerp(p.set(0.2, 0.32, 0.5), 1 - air).multiplyScalar(0.02 + 0.98 * day);
      u.uHaze.value.set(0.55, 0.72, 0.95).multiplyScalar(Math.exp(-f.height / 9000) * day);
      u.uThick.value = 0.00003 * Math.exp(-f.height / 4000);

      // --- pad
      const near = f.height < 60_000 && f.way < 60_000;
      site.visible = near;
      site.matrixAutoUpdate = false;
      site.matrix.copy(unturn).setPosition(p.copy(focus).negate().applyMatrix4(unturn));
      site.updateMatrixWorld(true);
      u.uToPad.value.copy(turn).setPosition(focus);
      u.uNear.value = near && f.height < 3000 ? 1 : 0;
      // arms swing away, the lower ones first
      arms.forEach((m, i) => {
        m.rotation.y = 1.9 * ease((g + (i < 1 ? 20 : 1.5) - i * 0.25) / 3.4);
      });
      for (const [v, y] of [[u.uLow.value, 2], [u.uHigh.value, 108]] as const) v.set(0, y, 0).applyMatrix4(rocket.matrix).applyMatrix4(turn).add(focus);

      // --- the camera
      eye.copy(camera, false);
      eye.near = 0.2;
      eye.far = 600_000;
      shake.set(Math.sin(time * 43) + Math.sin(time * 71), Math.sin(time * 53) + Math.sin(time * 89), 0).multiplyScalar(0.5);
      const rough = burn1 * (0.35 + 0.65 * Math.exp(-(((g - 75) / 30) ** 2)) + 0.6 * Math.exp(-Math.max(0, g) / 9));
      const d = camera.position.length();
      let place = seat;
      if (seat === 'ground' && g > 76) place = 'beside'; // too far away to be seen from there
      u.uBroken.value = place === 'ground' ? 0.3 : 1;
      if (place === 'beside') {
        // never inside the rocket: seen along its axis you would be
        const along_ = eye.position.dot(axis);
        if (along_ > -high - 12 && along_ < 112 - high) {
          q.copy(eye.position).addScaledVector(axis, -along_);
          const out = q.length();
          if (out < 15) eye.position.add(out > 0.1 ? q.multiplyScalar(15 / out - 1) : q.copy(side).multiplyScalar(15));
        }
        // nor under the ground, in the platform or in the tower
        p.copy(eye.position).applyMatrix4(turn).add(focus);
        const over = Math.hypot(p.x, p.y + R, p.z) - R;
        const least = clearAt(p.x, p.z);
        if (over < least) eye.position.y += least - over;
        eye.lookAt(0, 0, 0);
        eye.translateX(shake.x * rough * d * 0.0009);
        eye.translateY(shake.y * rough * d * 0.0009);
      } else if (place === 'aboard') {
        // on the side of the rocket, looking back down; turning the view turns it here too
        const turned = Math.atan2(camera.position.x, camera.position.z);
        const up = Math.asin(camera.position.y / d);
        const y = along([[-20, 72], [WHEN.cutoff2 - 30, 72], [WHEN.cutoff2 - 5, 90], [9999, 90]], g);
        const out = (y < 80 ? 8.2 : 6) * Math.min(3, Math.max(0.85, Math.sqrt(d / (show!.distance(t) || d))));
        const a = turned + 0.75;
        p.set(Math.sin(a) * out, y, Math.cos(a) * out).applyMatrix4(rocket.matrix);
        q.set(Math.sin(a) * (out * 0.35 + 9 * (0.5 - up)), y - 34, Math.cos(a) * (out * 0.35 + 9 * (0.5 - up))).applyMatrix4(rocket.matrix);
        eye.position.copy(p);
        eye.up.set(Math.sin(a), 0.25, Math.cos(a)).transformDirection(rocket.matrix);
        eye.lookAt(q);
        eye.rotateX(shake.x * rough * 0.0045);
        eye.rotateY(shake.y * rough * 0.0045);
        eye.fov = Math.min(95, camera.fov * (innerWidth < innerHeight ? 1.25 : 1.7));
      } else {
        // by the water south of the pad: it flies away from you, to the right
        eye.position.copy(fromPad(p.set(-900, 6, 2900)));
        eye.up.copy(q.set(0, 1, 0).applyMatrix4(unturn));
        // the fire is as big as the rocket: look a little below it
        eye.lookAt(p.copy(axis).multiplyScalar(-Math.min(90, 20 + f.height * 0.1)));
        const far = eye.position.length();
        eye.fov = Math.min(camera.fov, Math.max(1.1, (2 * Math.atan((235 * (1 + spread) * (innerWidth < innerHeight ? 1.3 : 1)) / 2 / far)) / rad) * (d / show!.distance(t)));
        // turning the view looks around
        const now: [number, number] = [Math.atan2(camera.position.x, camera.position.z), Math.asin(camera.position.y / d)];
        sat ??= now;
        const wayRound = now[0] - sat[0];
        eye.rotateY(Math.tanh(Math.atan2(Math.sin(wayRound), Math.cos(wayRound))) * eye.fov * 0.007);
        eye.rotateX((now[1] - sat[1]) * -eye.fov * 0.007 + shake.x * 0.00006);
      }
      eye.updateProjectionMatrix();
      eye.updateMatrixWorld();

      // the rays of the screen, in pad axes
      const inv = eye.projectionMatrixInverse;
      const ray = (x: number, y: number, out: Vector3): Vector3 => out.set(x, y, 0.5).applyMatrix4(inv).multiplyScalar(1).divideScalar(-out.z || 1);
      ray(0, 0, u.uRayF.value);
      ray(1, 0, u.uRayX.value).sub(u.uRayF.value);
      ray(0, 1, u.uRayY.value).sub(u.uRayF.value);
      seen.multiplyMatrices(turn, eye.matrixWorld).setPosition(0, 0, 0);
      for (const v of [u.uRayF.value, u.uRayX.value, u.uRayY.value]) v.applyMatrix4(seen);
      const tall = renderer.domElement.height;
      u.uPx.value = (2 * Math.tan((eye.fov * rad) / 2)) / tall;
      u.uScreen.value = tall / (2 * Math.tan((eye.fov * rad) / 2));
      p.copy(eye.position).applyMatrix4(turn).add(focus);
      u.uAt.value.copy(p).divideScalar(1000);
      // height over the curved ground, without losing metres to rounding
      const flat = p.x * p.x + p.z * p.z;
      const over = (flat + p.y * (p.y + 2 * R)) / (Math.sqrt(flat + (p.y + R) ** 2) + R);
      u.uH.value = Math.max(0.0015, over / 1000);
      u.uUp.value.set(p.x, p.y + R, p.z).normalize();
      u.uToStars.value.copy(m3.setFromMatrix4(unturn));

      // --- smoke of the start, its trail, and the flash between the stages
      list.length = 0;
      if (g > WHEN.ignition && near) {
        for (let i = 0; i < 150; i++) {
          const [a, b, c, e] = dice[i];
          const born = WHEN.ignition + 1 + (i / 150) * 17;
          const age = g - born;
          if (age < 0 || age > 50) continue;
          const s = i % 2 ? 1 : -1; // out of both ends of the trench
          const run = 150 * (1 - Math.exp(-age * 0.42)) * (0.5 + 0.9 * a) + age * 2.2;
          const rise = (7 + 24 * b * b) * (1 - Math.exp(-age * 0.25)) + age * (0.5 + 2.1 * b);
          const wideN = 11 + 33 * (1 - Math.exp(-age * 0.3)) + age * 1.1 + 9 * c;
          p.set((c - 0.5) * (14 + run * 0.95) - age * 0.9, 3 + rise + wideN * 0.3, s * (26 + run));
          fromPad(p);
          list.push({ x: p.x, y: p.y, z: p.z, w: wideN, age: age / 50, n: e, hot: 0.85 * Math.exp(-age * 2.4) * burn1, thick: Math.min(1, age * 2.5) * (1 - ease((age - 22) / 28)) * 0.92, far: 0 });
        }
        for (let i = 150; i < 270; i++) {
          const [a, b, c, e] = dice[i];
          const born = ((i - 150) / 120) ** 1.5 * 88;
          const age = g - born - 0.9;
          if (age < 0) continue;
          wayAt(born, -95 - 60 * a, p);
          if (p.y < 15) p.y = 15 + 20 * a;
          const wideN = 9 + 15 * (1 - Math.exp(-age * 0.7)) + age * 2.1 + born * 0.35;
          p.x += (b - 0.5) * (8 + age * 2.2) - age * 1.6;
          p.z += (c - 0.5) * (8 + age * 2.2) + age * 0.8;
          fromPad(p);
          list.push({ x: p.x, y: p.y, z: p.z, w: wideN, age: Math.min(1, age / 60), n: e, hot: 0, thick: Math.min(1, age * 1.4) * (1 - ease((age - 18) / 55)) * 0.46 * (1 - 0.6 * ease((born - 30) / 50)), far: 0 });
        }
      }
      // fog round the middle as it breaks the sound barrier
      const fog = Math.exp(-(((g - 63.5) / 2.6) ** 2)) * (0.75 + 0.25 * Math.sin(time * 9));
      if (fog > 0.03) for (let i = 0; i < 40; i++) {
        const [a, b, c, e] = dice[i];
        const h = 66 - 13 * a;
        const o = 5.6 + (66 - h) * 0.45;
        p.set(Math.cos(b * 6.283) * o, h, Math.sin(b * 6.283) * o).applyMatrix4(rocket.matrix);
        list.push({ x: p.x, y: p.y, z: p.z, w: 4.6 + 2.6 * c, age: 1, n: e, hot: 0, thick: 0.24 * fog * (1 - a * 0.6), far: 0 });
      }
      for (const [when, y, big, count] of [[WHEN.apart - 0.15, AT.skirt, 1, 60], [WHEN.apart2 - 0.1, AT.third - 2, 0.45, 36]] as const) {
        const age = g - when;
        if (age < 0 || age > 5) continue;
        for (let i = 0; i < count; i++) {
          const [a, b, c, e] = dice[i + 120];
          const start = a * 0.5;
          const k = age - start;
          if (k < 0) continue;
          const o = (4.4 + k * (15 + 34 * c) * (1 - 0.12 * k)) * (big > 0.9 ? 1 : 0.6);
          p.set(Math.cos(b * 6.283) * o, y - 1 + (e - 0.62) * 34 * k * big, Math.sin(b * 6.283) * o).applyMatrix4(rocket.matrix);
          list.push({ x: p.x, y: p.y, z: p.z, w: (2.2 + k * 11) * (0.5 + 0.5 * big), age: k / 3, n: e, hot: big * Math.exp(-k * 1.9), thick: 0.55 * Math.exp(-k * 0.95) * (1 - ease((k - 2.5) / 2)), far: 0 });
        }
      }
      for (const o of list) o.far = (o.x - eye.position.x) ** 2 + (o.y - eye.position.y) ** 2 + (o.z - eye.position.z) ** 2;
      list.sort((x, y) => y.far - x.far);
      const n = Math.min(PUFFS, list.length);
      for (let i = 0; i < n; i++) {
        const o = list[list.length - n + i];
        // one that the camera is in would fill the whole screen
        const close = ease((Math.sqrt(o.far) / o.w - 0.35) / 0.9);
        at.setXYZW(i, o.x, o.y, o.z, o.w);
        look.setXYZW(i, o.age, o.n, o.hot, o.thick * close);
      }
      quad.instanceCount = n;
      puffs.visible = n > 0;
      at.needsUpdate = look.needsUpdate = true;
      ice.visible = g > -2.5 && g < 14;
      u.uRocket.value.copy(rocket.matrix);

      // --- words
      const first_ = f.height < 900;
      write(cells[0], first_ ? `${Math.round(f.height)} m` : `${(f.height / 1000).toFixed(f.height < 100_000 ? 1 : 0)} km`);
      write(cells[1], `${Math.round(f.speed * 3.6).toLocaleString('en')} km/h`);
      write(cells[2], g > WHEN.cutoff3 ? 'none, they float' : f.force < 0.05 ? 'none for a moment' : `${f.force.toFixed(1)} × their weight`);
      write(cells[3], f.way < 1000 ? '0 km' : `${Math.round(f.way / 1000).toLocaleString('en')} km`);
      const call = RADIO.filter(([s]) => s <= g && g < s + Math.max(7, 6 * ((flownAt(t + 0.5) - g) / 0.5))).pop();
      write(radio, call ? `${call[1]}: “${call[2]}”` : '');
      radio.hidden = !call;
      for (const { tag, y } of names) {
        tag.at.set(0, y, 0).applyMatrix4(rocket.matrix);
        p.setFromMatrixColumn(eye.matrixWorld, 0);
        tag.at.addScaledVector(p, -7 - ((tag.text.length * 6.6 + 22) * tag.at.distanceTo(eye.position)) / (innerHeight / (2 * Math.tan((eye.fov * rad) / 2))));
        tag.show = place === 'beside' ? 0.95 * (1 - ease((g + 9.5) / 1.2)) : 0;
      }
      renderer.render(scene, eye);
      tags.draw(eye);
    },
    dispose() {
      tags.dispose();
      shade.depthTexture?.dispose();
      shade.dispose();
      u.uPaint.value.dispose();
      for (const g of [wide, ...Object.values(parts), ground.geometry, ...arms.map((m) => m.geometry), box, quad, flakes]) g.dispose();
      for (const m of [back, puffs, ice, ground, ...Object.values(piece), ...jets]) (m.material as ShaderMaterial).dispose();
      scene.clear();
    },
  };
  sit('beside');
  return show;
};
