import { CanvasTexture, CustomBlending, DepthTexture, BackSide, DoubleSide, Euler, FloatType, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, MeshBasicMaterial, NearestFilter, NoColorSpace, OneFactor, OneMinusSrcAlphaFactor, OrthographicCamera, PerspectiveCamera, Quaternion, Scene, ShaderMaterial, Vector3, Vector4, WebGLRenderTarget, type BufferGeometry, type IUniform, type WebGLRenderer } from 'three';
import { CABIN_F, CABIN_V, PANE_F, PANE_V } from './cockpitShaders';
import { cabin, CABINS, glass, pilot, standing, stick, throttle, type Slow } from './cockpitShapes';
import { noiseVolumeSmooth } from './noiseTexture';
import type { ShipDesign } from './ships';
import { trimSheet } from './trimSheet';

/** The view from the pilot's seat, drawn over the picture of what is outside. */

/** A dot on the radar: right, up and ahead of you, m. */
export interface Blip { x: number; y: number; z: number; them: boolean; big?: boolean; locked?: boolean }
/** What the instruments show. */
export interface Readings {
  /** m/s, and as a share of the fastest */
  speed: number;
  share: number;
  throttle: number;
  boost: boolean;
  /** over a planet: height m, heading 0..2π from north to the east, nose up, lean to the right */
  height?: number;
  heading?: number;
  rise?: number;
  roll?: number;
  gear?: boolean;
  /** how far up the sky ends, m */
  ceiling?: number;
  place?: string;
  /** in a battle */
  blips?: readonly Blip[];
  shield?: number;
  hull?: number;
  rockets?: number;
  target?: { name: string; far: number; hull: number } | null;
  wave?: string;
}
export interface Outside {
  /** away from the ground; straight up, if not given */
  up?: Vector3;
  /** which way the ship and your head point */
  ship: Quaternion;
  head: Quaternion;
  /** direction of the sun and its light, the sky overhead, at the horizon, and the ground */
  sun: Vector3;
  light: Vector3;
  high: Vector3;
  low: Vector3;
  ground: Vector3;
  /** -1..1: how you hold the stick */
  x: number;
  y: number;
  /** 0..1 */
  rain: number;
  shake: number;
  fine: boolean;
  /** 1 while you climb in .. 0 in the seat */
  away?: number;
}

const KEY = 'galaxy-map.cockpit';
/** Whether you sit inside is remembered. */
export const savedSeat = (): boolean => {
  try {
    return localStorage.getItem(KEY) === 'on';
  } catch {
    return false;
  }
};
export const keepSeat = (on: boolean): void => {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch { /* storage is not allowed here */ }
};

const [W, H] = [1024, 256];
const FONT = '"Atkinson Hyperlegible Next", sans-serif';
const clamp = (v: number, a = 0, b = 1): number => Math.max(a, Math.min(b, v));
interface Seat { body: BufferGeometry; lever: BufferGeometry; stick: BufferGeometry; pane: BufferGeometry }
const made = new Map<string, Seat>();
const building = new Map<string, Promise<void>>();
async function build(id: string): Promise<void> {
  const c = CABINS[id];
  const all = function* (): Slow<Seat> {
    return { body: yield* cabin(c), lever: yield* throttle(c), stick: yield* stick(c), pane: glass(c) };
  };
  const work = all();
  let t = performance.now();
  let most = 6; // ms at a time; more where pictures take long anyway, or it would never be done
  for (let s = work.next(); ; s = work.next()) {
    if (s.done) return void made.set(id, s.value);
    if (performance.now() - t < most) continue;
    const rest = performance.now();
    await new Promise((go) => setTimeout(go, 8));
    t = performance.now();
    most = Math.min(150, Math.max(6, (t - rest) * 0.3));
  }
}
const WINDS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

/** "850 m" or "12.4 km" */
export const length = (m: number): string => (m < 995 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(m < 99_500 ? 1 : 0)} km`);

/** Looking round from the pilot's seat: your head turns, the ship flies straight on. Let go or steer, and you look ahead again. */
export class Gaze {
  readonly q = new Quaternion();
  yaw = 0;
  pitch = 0;
  private rest = 9;

  /** rad, to the left and up */
  turn(yaw: number, pitch: number): void {
    this.yaw = clamp(this.yaw + yaw, -GAZE_SIDE, GAZE_SIDE);
    this.pitch = clamp(this.pitch + pitch, -0.75, 1.1);
    this.rest = 0;
  }
  /** `held`: the button is still down; `steers`: the hands are busy flying. */
  update(dt: number, held: boolean, steers: boolean): void {
    this.rest = held && !steers ? 0 : this.rest + (steers ? dt * 6 : dt);
    if (this.rest > 1.2) {
      const k = Math.exp(-dt * 3.2);
      this.yaw *= k;
      this.pitch *= k;
    }
    this.q.setFromEuler(new Euler(this.pitch, this.yaw, 0, 'YXZ'));
  }
  front(): void {
    this.yaw = this.pitch = 0;
    this.q.identity();
  }
}
// the cabin ends behind the seat
const GAZE_SIDE = 1.45;

export class Cockpit {
  private readonly scene = new Scene();
  private readonly lens = new PerspectiveCamera(60, 1, 0.03, 9);
  private readonly shadeScene = new Scene();
  private readonly shadeEye = new OrthographicCamera(-1.25, 1.25, 1.25, -1.25, 0, 4);
  private readonly shade = new WebGLRenderTarget(1024, 1024, { depthTexture: new DepthTexture(1024, 1024, FloatType), minFilter: NearestFilter, magFilter: NearestFilter });
  private readonly canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
  private readonly pen = this.canvas.getContext('2d')!;
  private readonly picture = new CanvasTexture(this.canvas);
  private readonly u: Record<string, IUniform> = {
    uSun: { value: new Vector3(0, 1, 0) }, uSunColor: { value: new Vector3() }, uUp: { value: new Vector3(0, 1, 0) },
    uHigh: { value: new Vector3() }, uLow: { value: new Vector3() }, uGround: { value: new Vector3() }, uGlow: { value: new Vector3() },
    uAlarm: { value: new Vector4() }, uNow: { value: 0 }, uScreen: { value: this.picture }, uShade: { value: this.shade.depthTexture }, uShadeAt: { value: new Matrix4() },
    uNoise: { value: noiseVolumeSmooth() }, uSheet: { value: null }, uHorizon: { value: new Vector4() }, uDial: { value: new Vector4() }, uLamp: { value: [0, 0, 0, 0, 0] },
    uRain: { value: new Vector3() }, uCrack: { value: [new Vector4(), new Vector4(), new Vector4()] },
  };
  private readonly parts: { mesh: Mesh; shade: Mesh; at: IUniform<Matrix4> }[] = [];
  private readonly pane: Mesh;
  private design: ShipDesign | null = null;
  private drawn = -1;
  private now = 0;
  private readonly sway = new Vector3();
  private readonly lag = new Quaternion();
  private readonly hand = { x: 0, y: 0, gas: 0 };
  private flash = 0;
  private flashed: readonly number[] = [1, 0.4, 0.2];
  private last = 0;

  constructor() {
    this.picture.colorSpace = NoColorSpace;
    this.picture.minFilter = LinearMipmapLinearFilter;
    this.picture.magFilter = LinearFilter;
    this.picture.anisotropy = 4;
    this.picture.premultiplyAlpha = true;
    const black = new MeshBasicMaterial({ side: DoubleSide });
    for (let i = 0; i < 3; i++) {
      const at = { value: new Matrix4() };
      const mesh = new Mesh(undefined, new ShaderMaterial({ vertexShader: CABIN_V, fragmentShader: CABIN_F, uniforms: { ...this.u, uInShip: at }, side: DoubleSide }));
      const shade = new Mesh(undefined, black);
      shade.matrixAutoUpdate = false;
      mesh.frustumCulled = shade.frustumCulled = false;
      this.parts.push({ mesh, shade, at });
      this.scene.add(mesh);
      this.shadeScene.add(shade);
    }
    this.shadeScene.add(new Mesh(pilot(), black));
    this.pane = new Mesh(undefined, new ShaderMaterial({ vertexShader: PANE_V, fragmentShader: PANE_F, uniforms: this.u, side: BackSide, transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor }));
    this.pane.frustumCulled = false;
    this.pane.renderOrder = 2;
    this.scene.add(this.pane);
  }

  /** Is there a cockpit to sit in: this ship's, or the last one's until this one is built? */
  get ready(): boolean {
    return !!this.design || this.asked.some((id) => made.has(id));
  }
  private readonly asked: string[] = [];
  /** Is this ship's cockpit built? */
  has(d: ShipDesign): boolean {
    return made.has(d.id);
  }
  /** Builds it a few milliseconds at a time. Takes about a second, once for each ship. */
  async prepare(d: ShipDesign): Promise<void> {
    this.asked.push(d.id);
    if (made.has(d.id)) return;
    let job = building.get(d.id);
    if (!job) building.set(d.id, (job = build(d.id)));
    await job;
  }

  /** Sit down in another ship. */
  private sit(d: ShipDesign): void {
    if (d === this.design) return;
    const s = made.get(d.id);
    if (!s) return;
    this.design = d;
    [s.body, s.lever, s.stick].forEach((g, i) => (this.parts[i].mesh.geometry = this.parts[i].shade.geometry = g));
    this.pane.geometry = s.pane;
    (this.u.uGlow.value as Vector3).set(...d.fire).multiplyScalar(0.75).addScalar(0.2);
    this.u.uSheet.value ??= trimSheet();
    this.drawn = -1;
  }

  /** You were hit: a flash, and on the hull a crack from that side. `hull` 0..1. */
  hit(shield: boolean, hull: number): void {
    this.flash = shield ? 0.5 : 1;
    this.flashed = shield ? [0.35, 0.75, 1] : [1, 0.42, 0.14];
    const cracks = this.u.uCrack.value as Vector4[];
    const n = hull > 0.7 || shield ? 0 : hull > 0.45 ? 1 : hull > 0.22 ? 2 : 3;
    for (let i = 0; i < n; i++) if (!cracks[i].w) {
      const v = new Vector3([-0.52, 0.6, -0.16][i] + 0.1 * Math.random(), [0.2, 0.06, 0.36][i] + 0.1 * Math.random(), -1).normalize();
      cracks[i].set(v.x, v.y, v.z, 0.001);
    }
  }
  /** A new ship, without a scratch. */
  mend(): void {
    for (const c of this.u.uCrack.value as Vector4[]) c.w = 0;
    this.flash = 0;
  }

  update(dt: number, design: ShipDesign, o: Outside, read: Readings): void {
    this.sit(design);
    this.now += dt;
    const { u } = this;
    const near = (k: number): number => 1 - Math.exp(-dt * k);
    u.uNow.value = this.now;
    const back = o.ship.clone().invert();
    (u.uSun.value as Vector3).copy(o.sun).applyQuaternion(back);
    if (o.up) (u.uUp.value as Vector3).copy(o.up);
    else (u.uUp.value as Vector3).set(0, 1, 0);
    (u.uUp.value as Vector3).applyQuaternion(back);
    (u.uSunColor.value as Vector3).copy(o.light);
    (u.uHigh.value as Vector3).copy(o.high);
    (u.uLow.value as Vector3).copy(o.low);
    (u.uGround.value as Vector3).copy(o.ground);
    (u.uHorizon.value as Vector4).set(read.rise ?? 0, read.roll ?? 0, read.rise === undefined ? 0 : 1, o.fine ? 1 : 0);
    (u.uDial.value as Vector4).set(clamp(read.share), clamp(read.throttle), read.height === undefined ? clamp(read.shield ?? 0) : clamp(read.height / (read.ceiling ?? 1)) ** 0.5, read.hull === undefined ? clamp(0.5 + 0.5 * o.x) : clamp(read.hull));
    const rain = u.uRain.value as Vector3;
    rain.x += (o.rain - rain.x) * near(1.2);
    rain.y = clamp(read.speed / 160);
    rain.z = (rain.z + dt * (0.15 + 3.4 * rain.y)) % 1000;
    for (const c of u.uCrack.value as Vector4[]) if (c.w) c.w = Math.min(1, c.w + (1 - c.w) * near(9) + dt * 0.05);
    // --- lamps and light ---
    this.flash *= Math.exp(-dt * 5);
    const blink = Math.sin(this.now * 7) > 0 ? 1 : 0;
    const low = read.hull !== undefined && read.hull < 0.35;
    u.uLamp.value = [read.gear ? 1 : 0, read.boost ? 1 : 0, low ? blink : 0, read.target ? 1 : 0, read.height !== undefined && read.height < 120 && !read.gear && read.share > 0.3 ? blink : this.flash > 0.1 ? 1 : 0];
    const warn = low ? 0.1 * (0.5 + 0.5 * Math.sin(this.now * 7)) : 0;
    const w = this.flash * 0.6;
    (u.uAlarm.value as Vector4).set(this.flashed[0] * w + warn, this.flashed[1] * w + 0.08 * warn, this.flashed[2] * w + 0.03 * warn, 1);
    // --- lever and stick follow your hands ---
    this.hand.x += (clamp(o.x, -1, 1) - this.hand.x) * near(12);
    this.hand.y += (clamp(o.y, -1, 1) - this.hand.y) * near(12);
    this.hand.gas += (clamp(read.throttle) - this.hand.gas) * near(7);
    const c = CABINS[(this.design ?? design).id];
    this.parts[1].at.value.copy(standing(c, -1)).multiply(new Matrix4().makeRotationX(0.5 - 1.05 * this.hand.gas));
    this.parts[2].at.value.copy(standing(c, 1)).multiply(new Matrix4().makeRotationX(0.3 * this.hand.y)).multiply(new Matrix4().makeRotationZ(-0.3 * this.hand.x));
    for (const p of this.parts) p.shade.matrix.copy(p.at.value);
    // --- the cabin moves a little against your head ---
    const turned = o.head.clone().invert().multiply(o.ship).normalize();
    if (turned.w < 0) turned.set(-turned.x, -turned.y, -turned.z, -turned.w);
    const angle = 2 * Math.acos(Math.min(1, turned.w));
    if (angle > 1e-4) turned.slerpQuaternions(new Quaternion(), turned, (0.13 * Math.tanh((0.55 * angle) / 0.13)) / angle);
    this.lag.slerp(turned, dt ? near(14) : 1);
    const gain = dt ? (read.speed - this.last) / Math.max(dt, 1e-3) / 400 : 0;
    this.last = read.speed;
    this.sway.lerp(new Vector3(-0.014 * o.x, 0.01 * o.y, -0.02 * clamp(gain, -1, 1)), near(3));
    const s = o.shake + (read.boost ? 0.35 : 0) + 0.12 * read.share;
    const t = this.now;
    const away = o.away ?? 0;
    const g = this.scene;
    g.quaternion.copy(this.lag);
    g.position.copy(this.sway).add(new Vector3(0.0009 * s * Math.sin(t * 73), 0.0013 * s * Math.sin(t * 91 + 1) - 0.5 * away * away, 0.7 * away * away));
    // --- what the screens show, a few times a second ---
    const turn = Math.floor(this.now * 15);
    if (turn !== this.drawn) {
      this.drawn = turn;
      this.draw(read, design);
      this.picture.needsUpdate = true;
    }
  }

  /** `gaze`: how your head is turned in the cabin, which itself stays with the ship. */
  render(r: WebGLRenderer, eye: PerspectiveCamera, gaze?: Gaze): void {
    const { lens, u } = this;
    // --- shadows of the bars, the dash and your own head ---
    const sun = u.uSun.value as Vector3;
    const lit = (u.uSunColor.value as Vector3).length() > 0.01;
    const into = r.getRenderTarget();
    const clear = r.autoClear;
    if (lit) {
      const c = this.shadeEye;
      const middle = new Vector3(0, -0.05, -0.45);
      c.position.copy(middle).addScaledVector(sun, 2);
      c.up.set(0, 1, 0);
      if (Math.abs(sun.y) > 0.98) c.up.set(1, 0, 0);
      c.lookAt(middle);
      c.updateMatrixWorld();
      (u.uShadeAt.value as Matrix4).multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
      r.autoClear = true;
      r.setRenderTarget(this.shade);
      r.render(this.shadeScene, c);
      r.setRenderTarget(into);
    }
    lens.fov = eye.fov;
    lens.aspect = eye.aspect;
    // you sit as far back as it takes to have all three screens in view
    const up = Math.tan((eye.fov * Math.PI) / 360);
    const back = clamp(Math.max(0.505 / (0.97 * up) - 0.8, 0.42 / (up * eye.aspect) - 0.78), 0, 0.42);
    lens.position.set(0, 0.12 * back, back);
    if (gaze) lens.quaternion.copy(gaze.q);
    lens.updateProjectionMatrix();
    // on an upright phone the dash sits higher, clear of the stick and the buttons
    if (eye.aspect < 0.8) lens.projectionMatrix.elements[9] = -0.24;
    lens.projectionMatrixInverse.copy(lens.projectionMatrix).invert();
    r.autoClear = false;
    r.clearDepth();
    r.render(this.scene, lens);
    r.autoClear = clear;
  }

  // --- the screens -----------------------------------------------------------------------------------

  private draw(d: Readings, design: ShipDesign): void {
    const p = this.pen;
    p.clearRect(0, 0, W, H);
    const main = `rgb(${(this.u.uGlow.value as Vector3).toArray().map((v) => Math.round(255 * Math.min(1, v + 0.12))).join(',')})`;
    const [pale, quiet, red, blue] = ['#f1efea', 'rgba(241,239,234,0.55)', '#ff7a55', '#8cd7ff'];
    const text = (s: string, x: number, y: number, size: number, colour = pale, align: CanvasTextAlign = 'left', weight = 500): void => {
      p.font = `${weight} ${size}px ${FONT}`;
      p.textAlign = align;
      p.fillStyle = colour;
      p.fillText(s, x, y);
    };
    const bar = (x: number, y: number, w: number, h: number, k: number, colour: string): void => {
      p.fillStyle = 'rgba(241,239,234,0.13)';
      p.fillRect(x, y, w, h);
      p.fillStyle = colour;
      p.fillRect(x, y, w * clamp(k), h);
    };
    p.lineWidth = 2;
    p.strokeStyle = main;
    // --- left: compass or radar ---
    const [cx, cy, R] = [128, 134, 96];
    if (d.blips) {
      p.globalAlpha = 0.45;
      for (const k of [1, 0.5]) {
        p.beginPath();
        p.arc(cx, cy, R * k, 0, 7);
        p.stroke();
      }
      p.beginPath();
      p.moveTo(cx - R, cy);
      p.lineTo(cx + R, cy);
      p.moveTo(cx, cy);
      p.lineTo(cx - R * 0.72, cy - R * 0.69);
      p.moveTo(cx, cy);
      p.lineTo(cx + R * 0.72, cy - R * 0.69);
      p.stroke();
      p.globalAlpha = 1;
      for (const b of d.blips) {
        const far = Math.hypot(b.x, b.y, b.z);
        const k = (Math.min(1, far / 2000) ** 0.6 * R * 0.94) / Math.max(1, Math.hypot(b.x, b.z));
        const [x, y] = [cx + b.x * k, cy - b.z * k];
        p.fillStyle = b.them ? red : blue;
        p.beginPath();
        if (b.big) p.rect(x - 9, y - 4, 18, 8);
        else p.arc(x, y, b.locked ? 6 : 4.5, 0, 7);
        p.fill();
        if (b.locked) {
          p.strokeStyle = pale;
          p.beginPath();
          p.arc(x, y, 11, 0, 7);
          p.stroke();
          p.strokeStyle = main;
        }
      }
      p.fillStyle = pale;
      p.beginPath();
      p.moveTo(cx, cy - 8);
      p.lineTo(cx - 6, cy + 6);
      p.lineTo(cx + 6, cy + 6);
      p.fill();
      text(d.wave ?? '', cx, 27, 20, quiet, 'center');
    } else {
      const h = d.heading ?? 0;
      const turn = (((h / Math.PI) * 180) % 360 + 360) % 360;
      for (let a = 0; a < 360; a += 15) {
        const t = ((a - turn) * Math.PI) / 180 - Math.PI / 2;
        const long = a % 45 ? 7 : 13;
        p.globalAlpha = a % 45 ? 0.5 : 1;
        p.beginPath();
        p.moveTo(cx + Math.cos(t) * R, cy + Math.sin(t) * R);
        p.lineTo(cx + Math.cos(t) * (R - long), cy + Math.sin(t) * (R - long));
        p.stroke();
        p.globalAlpha = 1;
        if (a % 45) continue;
        p.textBaseline = 'middle';
        text(WINDS[a / 45], cx + Math.cos(t) * (R - 29), cy + Math.sin(t) * (R - 29), a % 90 ? 16 : 24, a ? pale : '#ffc65c', 'center', 600);
        p.textBaseline = 'alphabetic';
      }
      p.fillStyle = '#ffc65c';
      p.beginPath();
      p.moveTo(cx, cy - R - 2);
      p.lineTo(cx - 8, cy - R - 16);
      p.lineTo(cx + 8, cy - R - 16);
      p.fill();
      text(`${String(Math.round(turn) % 360).padStart(3, '0')}°`, cx, cy + 12, 34, pale, 'center', 600);
    }
    // --- middle: how you fly ---
    const kmh = (Math.round((d.speed * 3.6) / 10) * 10).toLocaleString('en-US');
    if (d.height !== undefined) {
      // on dark plates, so that the horizon behind doesn't get in the way
      p.fillStyle = 'rgba(8,10,12,0.82)';
      p.fillRect(270, 92, 132, 70);
      p.fillRect(622, 92, 132, 70);
      text(kmh, 394, 130, 36, pale, 'right', 600);
      text('km/h', 394, 153, 19, quiet, 'right');
      const [n, unit] = length(Math.max(0, d.height)).split(' ');
      text(n, 746, 130, 36, pale, 'right', 600);
      text(`${unit} up`, 746, 153, 19, quiet, 'right');
      // the ship itself: a small gull in the middle
      p.strokeStyle = '#ffc65c';
      p.lineWidth = 5;
      p.beginPath();
      p.moveTo(462, 128);
      p.lineTo(494, 128);
      p.lineTo(512, 143);
      p.lineTo(530, 128);
      p.lineTo(562, 128);
      p.stroke();
      if (d.place) {
        p.font = `500 21px ${FONT}`;
        const w = Math.min(470, p.measureText(d.place).width + 28);
        p.fillStyle = 'rgba(8,10,12,0.82)';
        p.fillRect(512 - w / 2, 207, w, 32);
        p.textAlign = 'center';
        p.fillStyle = pale;
        p.fillText(d.place, 512, 230, 450);
      }
    } else {
      text(kmh, 292, 84, 52, pale, 'left', 600);
      text('km/h', 292, 112, 21, quiet);
      bar(292, 128, 170, 9, d.share / 1.6, main);
      const t = d.target;
      if (t) {
        text(t.name, 732, 64, 28, red, 'right', 600);
        text(length(t.far), 732, 100, 26, pale, 'right');
        bar(552, 128, 180, 9, t.hull, red);
      } else text('No target', 732, 84, 25, quiet, 'right');
      p.globalAlpha = 0.35;
      p.beginPath();
      p.moveTo(292, 164);
      p.lineTo(732, 164);
      p.stroke();
      p.globalAlpha = 1;
      text('Rockets', 292, 212, 23, quiet);
      for (let i = 0; i < Math.max(4, d.rockets ?? 0); i++) {
        p.fillStyle = i < (d.rockets ?? 0) ? '#ffc65c' : 'rgba(241,239,234,0.14)';
        p.beginPath();
        p.roundRect(392 + i * 30, 190, 15, 29, 7);
        p.fill();
      }
      text(d.boost ? 'Boost' : '', 732, 212, 25, main, 'right', 600);
    }
    // --- right: the ship ---
    text(design.name, 896, 44, 26, pale, 'center', 600);
    const rows: [string, number, string][] = d.hull === undefined ? [['Engines', d.throttle, main], ['Speed', d.share, main]] : [['Shield', d.shield ?? 0, blue], ['Hull', d.hull, d.hull < 0.35 ? red : pale]];
    rows.forEach(([name, k, colour], i) => {
      const y = 92 + i * 56;
      text(name, 800, y, 21, quiet);
      text(`${Math.round(clamp(k) * 100)}%`, 992, y, 21, pale, 'right');
      bar(800, y + 11, 192, 10, k, colour);
    });
    const last = d.hull === undefined ? (d.gear ? 'Legs out' : 'Legs in') : d.hull < 0.35 ? 'Hull is failing' : 'Engines on';
    text(last, 896, 222, 21, d.hull !== undefined && d.hull < 0.35 ? red : quiet, 'center');
  }
}
