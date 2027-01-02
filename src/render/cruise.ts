import { AdditiveBlending, Color, CylinderGeometry, DoubleSide, Euler, Group, Mesh, PlaneGeometry, Quaternion, ShaderMaterial, Vector3, PerspectiveCamera, Scene, type WebGLRenderer } from 'three';
import { el } from '../ui/plain';
import { AIM, RIM_AT } from './battleStation';
import { Smash, type Target } from './smash';

/** Flying the Death Star between the planets of a system, and firing at them. */

export interface Steer { x: number; y: number; lookX: number; lookY: number; fire: boolean; boost: boolean }

/** How fast it may go, in lengths of the scene per second: quick in the open, slow near a world. `gap`: to the nearest surface. */
export const topSpeed = (gap: number, size: number): number => Math.min(7, Math.max(size * 2.2, gap * 0.75));

/** What a shot along `dir` from `from` hits: `reach` is how far. Shots that just miss a world are drawn to its edge. */
export function aimAt(from: Vector3, dir: Vector3, targets: readonly Target[], gone: (name: string) => boolean): { t: Target; hit: Vector3; reach: number } | null {
  let best: { t: Target; hit: Vector3; reach: number } | null = null;
  const to = new Vector3();
  const side = new Vector3();
  for (const t of targets) {
    if (gone(t.name)) continue;
    to.copy(t.obj.group.position).sub(from);
    const along = to.dot(dir);
    if (along <= 0) continue;
    side.copy(dir).multiplyScalar(along).sub(to); // from its middle to the line
    const off = side.length();
    if (off > t.size * 1.12 + along * 0.022) continue;
    if (off > t.size * 0.9) side.multiplyScalar((t.size * 0.9) / off);
    const reach = along - Math.sqrt(Math.max(0, t.size ** 2 - side.lengthSq()));
    if (best && best.reach < reach) continue;
    best = { t, reach, hit: t.obj.group.position.clone().add(side).addScaledVector(dir, reach - along) };
  }
  return best;
}

/** How long the laser needs for it, s. */
export const toughness = (size: number, earth: number): number => Math.min(8, Math.max(1.6, 3.6 * Math.sqrt(size / earth)));

const BEAM_V = `#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vN, vV;
varying float vL;
void main() {
  vL = position.y + 0.5;
  // far off it keeps a width that can be seen
  vec4 v = modelViewMatrix * vec4(0.0, position.y, 0.0, 1.0);
  float wide = max(1.0, 0.0016 * length(v.xyz) / length(modelMatrix[0].xyz));
  v = modelViewMatrix * vec4(position.x * wide, position.y, position.z * wide, 1.0);
  vN = normalize(normalMatrix * normal);
  // across the beam only: it is mostly seen from behind, along its length
  vec3 along = normalize((modelViewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), eye = normalize(-v.xyz);
  vV = eye - along * dot(eye, along);
  gl_Position = projectionMatrix * v;
  #include <logdepthbuf_vertex>
}`;
const BEAM_F = `#include <common>
#include <logdepthbuf_pars_fragment>
uniform float uNow, uPower, uLong;
varying vec3 vN, vV;
varying float vL;
void main() {
  float k = abs(dot(normalize(vN), normalize(vV))), core = smoothstep(0.72, 0.95, k), skin = pow(k, 2.5);
  float run = 0.85 + 0.15 * sin(vL * uLong - uNow * 60.0) * sin(vL * uLong * 0.37 - uNow * 31.0);
  gl_FragColor = vec4((vec3(0.1, 1.0, 0.32) * skin * 0.9 + vec3(0.75, 1.0, 0.85) * core) * uPower * run, 1.0);
  #include <logdepthbuf_fragment>
}`;
const GLOW_V = `#include <common>
#include <logdepthbuf_pars_vertex>
varying vec2 vAt;
void main() {
  vAt = position.xy * 2.0;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
}`;
const GLOW_F = `#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 uColor;
uniform float uPower;
varying vec2 vAt;
void main() {
  float r = length(vAt), a = atan(vAt.y, vAt.x);
  float c = exp(-r * r * 30.0) * 1.6 + exp(-r * 6.0) * (0.7 + 0.3 * sin(a * 6.0) * sin(a * 9.0 + 1.0)) * 0.9;
  gl_FragColor = vec4(uColor * c * uPower * (1.0 - smoothstep(0.7, 1.0, r)), 1.0);
  #include <logdepthbuf_fragment>
}`;
const glowing = { transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide } as const;

const KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyJ', 'KeyK', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'ShiftLeft', 'ShiftRight']);
const UP = new Vector3(0, 1, 0);
/** the hollow is turned up a little, so that you see the beams meet over the edge of the station */
const TILT = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.3);
const CHARGE = 0.45; // s from the trigger to the beam

export interface CruiseHost {
  canvas: HTMLCanvasElement;
  leave(): void;
  hint(text: string): void;
  /** the beam starts or stops */
  beam(on: boolean): void;
  targets(): readonly Target[];
}

export class Cruise {
  /** what has been done stays done when you land or look at something else */
  readonly smash = new Smash();
  readonly group = new Group();
  /** the station and its beams, measured by the station: drawn last, on top, with their own depth */
  private readonly close = new Scene();
  private readonly lens = new PerspectiveCamera();
  readonly pos = new Vector3();
  private readonly flung = new Vector3();
  /** Throw it away from a place, this fast. */
  shove(from: Vector3, speed: number): void {
    this.flung.copy(this.pos).sub(from).setLength(speed);
    this.speed = this.throttle = 0;
  }
  yaw = 0;
  pitch = 0;
  on = false;
  size = 0.03;
  speed = 0;
  /** -1..1 of what the engine is asked for */
  throttle = 0;
  readonly pad: Steer = { x: 0, y: 0, lookX: 0, lookY: 0, fire: false, boost: false };
  private earth = 0.1;
  private bank = 0;
  private turnX = 0;
  private turnY = 0;
  private lag = new Vector3();
  private charge = 0;
  private now = 0;
  private share = 1;
  private readonly keys = new Set<string>();
  private readonly touch = new Map<number, { x: number; y: number }>();
  private readonly push = { x: 0, y: 0 };
  private held = false;
  private fast = false;
  private sounding = false;
  private readonly heading = new Quaternion();
  private readonly beams: Mesh[] = [];
  private readonly lit: Mesh[] = [];

  private readonly ui = el('div', 'cruise');
  private readonly name = el('b');
  private readonly bar = el('i');
  private readonly state = el('div', 'cruise-target');
  private readonly stick = el('div', 'hud stick');
  private readonly fireBtn = el('button', 'cruise-fire', 'Fire') as HTMLButtonElement;
  private readonly fastBtn = el('button', 'cruise-fast', 'Faster') as HTMLButtonElement;
  private readonly mendBtn = el('button', '', 'Bring planets back') as HTMLButtonElement;

  constructor(private readonly host: CruiseHost) {
    const cyl = new CylinderGeometry(1, 1, 1, 16, 1, true);
    for (let i = 0; i < 9; i++) {
      const m = new Mesh(cyl, new ShaderMaterial({ vertexShader: BEAM_V, fragmentShader: BEAM_F, uniforms: { uNow: { value: 0 }, uPower: { value: 0 }, uLong: { value: i ? 8 : 40 } }, ...glowing }));
      m.frustumCulled = false;
      m.renderOrder = 7;
      this.beams.push(m);
    }
    for (const c of [0x59ff8f, 0xffb057]) {
      const m = new Mesh(new PlaneGeometry(1, 1), new ShaderMaterial({ vertexShader: GLOW_V, fragmentShader: GLOW_F, uniforms: { uColor: { value: new Color(c) }, uPower: { value: 0 } }, ...glowing }));
      m.frustumCulled = false;
      m.renderOrder = 8;
      this.lit.push(m);
    }
    this.close.add(...this.beams, this.lit[0]);
    this.group.add(this.lit[1]);
    this.group.visible = false;
    const cross = el('div', 'cruise-cross');
    const leave = el('button', 'back', 'Leave the Death Star');
    leave.addEventListener('click', () => this.host.leave());
    this.mendBtn.addEventListener('click', () => {
      this.smash.mend(this.host.targets());
      this.mendBtn.blur();
    });
    this.state.append(this.name, el('span'));
    this.state.lastElementChild!.append(this.bar);
    this.stick.append(el('i'));
    const top = el('div', 'cruise-top');
    top.append(leave, this.mendBtn);
    this.ui.append(cross, this.state, top, this.fireBtn, this.fastBtn, this.stick);
    this.ui.hidden = true;
    document.body.append(this.ui);
    const hold = (b: HTMLElement, set: (on: boolean) => void): void => {
      b.addEventListener('pointerdown', (e) => {
        b.setPointerCapture(e.pointerId);
        set(true);
        e.preventDefault();
      });
      for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(t, () => set(false));
      b.addEventListener('contextmenu', (e) => e.preventDefault());
    };
    hold(this.fireBtn, (on) => (this.held = on));
    hold(this.fastBtn, (on) => (this.fast = on));
    const move = (e: PointerEvent): void => {
      const b = this.stick.getBoundingClientRect();
      const [x, y] = [(e.clientX - b.left - b.width / 2) / (b.width / 2), (e.clientY - b.top - b.height / 2) / (b.height / 2)];
      const r = Math.max(1, Math.hypot(x, y));
      Object.assign(this.push, { x: x / r, y: y / r });
      (this.stick.firstChild as HTMLElement).style.transform = `translate(${this.push.x * 30}px, ${this.push.y * 30}px)`;
    };
    let id = -1;
    this.stick.addEventListener('pointerdown', (e) => {
      id = e.pointerId;
      this.stick.setPointerCapture(id);
      move(e);
    });
    this.stick.addEventListener('pointermove', (e) => void (e.pointerId === id && move(e)));
    for (const t of ['pointerup', 'pointercancel'] as const) this.stick.addEventListener(t, (e) => {
      if (e.pointerId !== id) return;
      id = -1;
      Object.assign(this.push, { x: 0, y: 0 });
      (this.stick.firstChild as HTMLElement).style.transform = '';
    });
  }

  /** Take the helm at `at`, looking at `to`. `body`: the model, a ball of radius 1. */
  start(body: { group: Group; body: Mesh }, at: Vector3, to: Vector3, size: number, earth: number): void {
    this.size = size;
    this.earth = earth;
    this.pos.copy(at);
    const d = to.clone().sub(at).normalize();
    this.yaw = Math.atan2(-d.x, -d.z);
    this.pitch = Math.asin(Math.max(-1, Math.min(1, d.y)));
    this.station = body;
    this.close.add(body.group);
    Object.assign(this, { speed: 0, bank: 0, turnX: 0, turnY: 0, charge: 0, throttle: 0, held: false, fast: false });
    this.lag.set(0, 0, 0);
    this.on = this.group.visible = true;
    this.ui.hidden = false;
    document.body.dataset.cruise = '';
    const coarse = matchMedia('(pointer: coarse)').matches;
    this.stick.hidden = this.fireBtn.hidden = this.fastBtn.hidden = !coarse;
    if (!this.told) this.host.hint(coarse ? 'Push the stick up to fly and drag to steer. Hold Fire to shoot. Fly right up to a planet to go down to it.' : 'W flies, drag or A and D steer, Shift goes faster, Space fires. Fly right up to a planet to go down to it.');
    this.told = true;
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    const c = this.host.canvas;
    c.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('pointercancel', this.onUp);
  }
  private told = false;
  private station: { group: Group; body: Mesh } | null = null;

  stop(): void {
    if (!this.on) return;
    this.on = this.group.visible = false;
    this.ui.hidden = true;
    delete document.body.dataset.cruise;
    this.onBlur();
    this.touch.clear();
    this.quiet();
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.host.canvas.removeEventListener('pointerdown', this.onDown);
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    window.removeEventListener('pointercancel', this.onUp);
  }

  private quiet(): void {
    if (this.sounding) this.host.beam(false);
    this.sounding = false;
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey || !KEYS.has(e.code)) return;
    if (e.target instanceof HTMLButtonElement) e.target.blur();
    this.keys.add(e.code);
    e.preventDefault();
  };
  private readonly onKeyUp = (e: KeyboardEvent): void => void this.keys.delete(e.code);
  private readonly onBlur = (): void => {
    this.keys.clear();
    this.held = this.fast = false;
  };
  private readonly onDown = (e: PointerEvent): void => void this.touch.set(e.pointerId, { x: e.clientX, y: e.clientY });
  private readonly onMove = (e: PointerEvent): void => {
    const t = this.touch.get(e.pointerId);
    if (!t) return;
    const k = 2.6 / Math.max(500, innerHeight);
    this.turnX -= (e.clientX - t.x) * k;
    this.turnY -= (e.clientY - t.y) * k;
    Object.assign(t, { x: e.clientX, y: e.clientY });
  };
  private readonly onUp = (e: PointerEvent): void => void this.touch.delete(e.pointerId);

  get forward(): Vector3 {
    return new Vector3(0, 0, -1).applyEuler(new Euler(this.pitch, this.yaw, 0, 'YXZ'));
  }

  /** Steer, move and place the camera. Returns the world it is about to fly into, if any. `sun`: radius of the star in the middle. */
  move(dt: number, camera: PerspectiveCamera, sun: number, share: number): Target | null {
    this.share = share;
    this.now += dt;
    const k = this.keys;
    const on = (...c: string[]): number => (c.some((q) => k.has(q)) ? 1 : 0);
    const { pad, push } = this;
    const turn = Math.max(-1, Math.min(1, on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft') + push.x * Math.abs(push.x) + pad.x + pad.lookX));
    const climb = Math.max(-1, Math.min(1, on('KeyJ') - on('KeyK') - pad.lookY));
    this.throttle = Math.max(-0.5, Math.min(1, on('KeyW', 'ArrowUp') - on('KeyS', 'ArrowDown') - (Math.abs(push.y) > 0.15 ? push.y : 0) + pad.y));
    // what was dragged comes in softly: it is a heavy thing
    const take = 1 - Math.exp(-dt * 7);
    const [dx, dy] = [this.turnX * take, this.turnY * take];
    this.turnX -= dx;
    this.turnY -= dy;
    const spin = dx - turn * 1.1 * dt;
    this.yaw += spin;
    this.pitch = Math.max(-1.35, Math.min(1.35, this.pitch + dy + climb * 0.9 * dt));
    this.bank += (Math.max(-0.35, Math.min(0.35, (spin / Math.max(dt, 1e-3)) * 0.3)) - this.bank) * (1 - Math.exp(-dt * 3));
    const ahead = this.forward;
    const targets = this.host.targets();
    let gap = this.pos.length() - sun;
    for (const t of targets) if (!this.smash.gone(t.name) && t.size > this.size * 0.25) gap = Math.min(gap, this.pos.distanceTo(t.obj.group.position) - t.size);
    const top = topSpeed(Math.max(0, gap), this.size) * (this.fast || pad.boost || on('ShiftLeft', 'ShiftRight') ? 2.6 : 1);
    this.speed += (this.throttle * top - this.speed) * (1 - Math.exp(-dt * (this.throttle ? 1.8 : 2.6)));
    this.pos.addScaledVector(ahead, this.speed * dt);
    // the star and the worlds are solid
    let into: Target | null = null;
    const out = new Vector3();
    const keep = (at: Vector3, r: number): boolean => {
      out.copy(this.pos).sub(at);
      const d = out.length();
      if (d >= r) return false;
      this.pos.copy(at).addScaledVector(out.divideScalar(Math.max(d, 1e-9)), r);
      return true;
    };
    if (this.flung.lengthSq() > 1e-8) {
      this.pos.addScaledVector(this.flung, dt);
      this.flung.multiplyScalar(Math.exp(-2.4 * dt));
    }
    keep(out.set(0, 0, 0).clone(), sun * 1.5 + this.size);
    for (const t of targets) {
      if (this.smash.gone(t.name) || t.size < this.size * 0.25) continue;
      const near = t.size * 1.5 + this.size * 1.4;
      const facing = t.obj.group.position.clone().sub(this.pos).normalize().dot(ahead);
      if (keep(t.obj.group.position, near) && this.throttle > 0.2 && facing > 0.75) into = t;
    }
    if (this.pos.length() > 90) this.pos.setLength(90);

    this.heading.setFromEuler(new Euler(this.pitch, this.yaw, this.bank, 'YXZ'));
    const back = new Vector3(0, 2.05, 6.4 + 1.2 * Math.min(1, Math.abs(this.speed) / (top + 1e-6))).multiplyScalar(this.size);
    camera.quaternion.setFromEuler(new Euler(this.pitch - 0.02, this.yaw, this.bank * 0.25, 'YXZ'));
    camera.position.copy(this.pos).add(back.applyEuler(new Euler(this.pitch, this.yaw, 0, 'YXZ')));
    camera.updateMatrixWorld();
    const s = this.station;
    if (s) {
      // the hollow, which the laser comes from, looks ahead and a little up
      s.body.quaternion.copy(this.heading).multiply(TILT).multiply(new Quaternion().setFromAxisAngle(UP, Math.PI - Math.atan2(AIM.x, AIM.z)));
    }
    this.shoot(dt, camera);
    return into;
  }

  /** After the system itself. */
  render(r: WebGLRenderer, camera: PerspectiveCamera): void {
    const { lens } = this;
    lens.copy(camera, false);
    lens.near = 0.05;
    lens.far = 1e7;
    lens.updateProjectionMatrix();
    lens.position.copy(camera.position).sub(this.pos).divideScalar(this.size);
    r.clearDepth();
    r.render(this.close, lens);
  }

  /** 0..1: how hard the engines work, and how much of the view the closest world fills */
  get power(): number { return 0.25 + 0.5 * Math.abs(this.throttle) + (this.fast ? 0.25 : 0); }
  get nearness(): number {
    let most = 0;
    for (const t of this.host.targets()) if (!this.smash.gone(t.name)) most = Math.max(most, t.size / this.pos.distanceTo(t.obj.group.position));
    return Math.min(1, most * 1.5);
  }

  /** The next world ahead, to make ready before you reach it. */
  ahead(): Target | null {
    const f = this.forward;
    let best: Target | null = null;
    let near = Infinity;
    for (const t of this.host.targets()) {
      const to = t.obj.group.position.clone().sub(this.pos);
      const d = to.length();
      if (this.smash.gone(t.name) || d > t.size * 9 + this.size * 6 || to.dot(f) < d * 0.8 || d >= near) continue;
      [best, near] = [t, d];
    }
    return best;
  }

  private shoot(dt: number, camera: PerspectiveCamera): void {
    const want = this.held || this.keys.has('Space') || this.pad.fire;
    const view = new Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const aim = aimAt(camera.position, view, this.host.targets().filter((t) => t.size > 0), (n) => this.smash.gone(n));
    this.charge = want ? this.charge + dt : 0;
    const firing = this.charge > CHARGE;
    if (want !== this.sounding) {
      this.host.beam(want);
      this.sounding = want;
    }
    // --- what it looks like ---
    const s = this.station;
    const power = firing ? 1 : want ? (this.charge / CHARGE) ** 2 * 0.8 : 0;
    for (const m of [...this.beams, ...this.lit]) m.visible = power > 0;
    if (power > 0 && s) {
      const at = (v: Vector3): Vector3 => v.applyQuaternion(s.body.quaternion);
      const near = (v: Vector3): Vector3 => v.sub(this.pos).divideScalar(this.size);
      const e1 = new Vector3().crossVectors(AIM, UP).normalize();
      const e2 = new Vector3().crossVectors(e1, AIM);
      const focus = at(AIM.clone().multiplyScalar(1.34));
      for (let i = 1; i < 9; i++) {
        const a = (i / 8) * Math.PI * 2;
        const foot = at(AIM.clone().multiplyScalar(RIM_AT - 0.04).addScaledVector(e1, 0.27 * Math.cos(a)).addScaledVector(e2, 0.27 * Math.sin(a)));
        this.ray(this.beams[i], foot, focus, 0.014, power * 0.8);
      }
      const end = near(aim?.hit.clone() ?? camera.position.clone().addScaledVector(view, 60));
      const wide = 1 + 0.12 * Math.sin(this.now * 47);
      this.beams[0].visible = firing;
      if (firing) this.ray(this.beams[0], focus, end, 0.062 * wide, 1);
      this.flare(this.lit[0], focus, (firing ? 1.5 : 0.9) * wide, power, camera);
      this.lit[1].visible = firing && !!aim;
      if (firing && aim) this.flare(this.lit[1], aim.hit.clone().lerp(camera.position, 0.01), aim.t.size * 0.7 * wide, 1, camera);
    }
    if (firing && aim) this.smash.burn(aim.t, aim.hit, dt, toughness(aim.t.size, this.earth), this.share);
    // --- what is ahead ---
    this.state.hidden = !aim;
    if (aim) {
      if (this.name.textContent !== aim.t.name) this.name.textContent = aim.t.name;
      const left = 1 - this.smash.state(aim.t.name);
      this.bar.style.transform = `scaleX(${left.toFixed(3)})`;
      this.state.classList.toggle('hurt', left < 1);
    }
    this.mendBtn.hidden = !this.smash.any;
  }

  private ray(m: Mesh, a: Vector3, b: Vector3, r: number, power: number): void {
    const d = b.clone().sub(a);
    const long = d.length();
    m.position.copy(a).addScaledVector(d, 0.5);
    m.scale.set(r, long, r);
    m.quaternion.setFromUnitVectors(UP, d.divideScalar(Math.max(long, 1e-9)));
    const u = (m.material as ShaderMaterial).uniforms;
    u.uNow.value = this.now;
    u.uPower.value = power;
  }
  private flare(m: Mesh, at: Vector3, size: number, power: number, camera: PerspectiveCamera): void {
    m.position.copy(at);
    m.scale.setScalar(size);
    m.quaternion.copy(camera.quaternion);
    (m.material as ShaderMaterial).uniforms.uPower.value = power;
  }
}
