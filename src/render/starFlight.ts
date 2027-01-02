import { AdditiveBlending, BufferAttribute, DoubleSide, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, Matrix4, Mesh, PerspectiveCamera, Quaternion, Scene, ShaderMaterial, Vector3, Vector4, type Color, type IUniform, type Object3D, type WebGLRenderer } from 'three';
import { boosted, facing, FAMOUS, FASTEST, flyingTime, inLight, KINDS, leanOf, landfall, levelling, Lookout, looksLike, pullOf, evening, shipSpeed, starsSeen, steepest, straightUp, waiting, wayRound } from '../core/spaceFlight';
import { trueWay } from '../core/scale';
import { elementsAt, EARTH_KM, ownerName, placeOn, semiMajorKm, type Satellites } from '../data/satellites';
import { CRAFT_M, type CraftModel } from '../data/spacecraft';
import type { SmallBody } from '../data/smallBodies';
import { mulberry32 } from '../gen/rng';
import { el, sidebar } from '../ui/plain';
import { CRAFT_F, CRAFT_V, THREAD_F, THREAD_V } from './battleShaders';
import { Cockpit, Gaze, keepSeat, savedSeat } from './cockpit';
import { CraftObject } from './craft';
import type { Steer } from './cruise';
import { friend } from './foes';
import { keepShip, savedShip, SHIPS, type ShipDesign } from './ships';
import { trimSheet } from './trimSheet';

/** Your own ship in space: up from the air of one world, past the satellites, and down into the air of the next. What is close to the ship is
 *  measured in metres around it and drawn over the system with its own depth, like the battle. */

/** A world or moon as it stands now. `at`: in the system; `km`: its true radius. */
export interface World { key: string; kind: 'planet' | 'moon' | 'small'; name: string; at: Vector3; size: number; km: number; /** throws everyone out */ barred?: boolean; solid: boolean; /** too small or too odd to go down to */ tint: Vector3; air: boolean }
export interface StarHost {
  canvas: HTMLCanvasElement;
  leave(): void;
  hint(text: string): void;
  /** you were thrown out of a world */
  away(): void;
  worlds(): readonly World[];
  /** the place on this world that you flew away from: the way to it from the middle, and its name */
  left(key: string): { out: Vector3; name: string } | null;
  light(): Color;
  /** get a scene ready out of sight */
  warm(s: Scene): Promise<void>;
  mirror(): void;
  /** the mouse drags the view along, instead of pointing */
  pulls(): boolean;
}
/** How the sky's axes lie now, and what time it is there. */
export interface Sky { q: Quaternion; ms: number; earth: World }

const KEYS = new Set(['KeyF', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyJ', 'KeyK', 'KeyV', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'ShiftLeft', 'ShiftRight']);
const DUST = 220;
const BOX = 420;
const MOST = 420;
const EYES = new Vector3(0, 1.1, -2.6);
const SPACE = new Vector3(0.012, 0.014, 0.02);
const FOV = 62;
/** nothing is drawn smaller than this, m, or you couldn't find it beside your ship */
const LEAST_M = 2.4;
const clamp = (v: number, a = -1, b = 1): number => Math.max(a, Math.min(b, v));
const smooth = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const number = (n: number): string => Math.round(n).toLocaleString('en-GB');
/** 412.3 → "412 km", 35786 → "35,800 km" */
const AU_KM = 149_597_871;
/** the same for what lies between planets: "225 million km" */
export const farKm = (km: number): string => (km < 1e6 ? roughKm(km) : km < 1e9 ? `${Number((km / 1e6).toPrecision(3)).toLocaleString('en-GB')} million km` : `${Number((km / 1e9).toPrecision(3))} billion km`);
/** how far from the star (AU) something really is that is drawn this far from it; the other way round than `orbitDisplayRadius` in systemView.ts */
/** how far out the ship may go: well past the last planet */
const EDGE = 48;
const trueAu = (drawn: number): number => (10 ** (Math.max(0, drawn - 2) / 6) - 1) / 10;
const TURN_S = 0.65;
const JUMP_S = 2.3;
/** how many worlds get a sign */
const SIGNS = 1;
export const roughKm = (km: number): string => `${number(km < 1000 ? Math.max(1, km) : Number(km.toPrecision(3)))} km`;

interface Met { i: number; model: CraftModel; own: boolean; size: number; grown: boolean; obj: CraftObject; scene: Scene; at: Vector3; km: number; age: number; up: Quaternion; /** how far off it goes by, m */ pass: number }

export class StarFlight {
  on = false;
  readonly pos = new Vector3();
  readonly q = new Quaternion();
  readonly pad: Steer = { x: 0, y: 0, lookX: 0, lookY: 0, fire: false, boost: false };
  /** 0..1 of what it can do, and what it does, in lengths of the system a second */
  go = 0.6;
  speed = 0;
  private boost = 0;
  private readonly scene = new Scene();
  private readonly lens = new PerspectiveCamera();
  private readonly lens2 = new PerspectiveCamera();
  private readonly head = new Quaternion();
  private readonly eye = new Vector3();
  private readonly rate = new Vector3();
  private readonly drag = { x: 0, y: 0 };
  private lean = 0;
  private now = 0;
  private ship: ShipDesign = savedShip();
  private readonly hulls = new Map<string, InstancedMesh>();
  private readonly state = new InstancedBufferAttribute(new Float32Array(4), 4).setUsage(DynamicDrawUsage);
  private readonly own: Record<string, IUniform> = {
    uNow: { value: 0 }, uSheet: { value: null }, uSun: { value: new Vector3(0, 1, 0) }, uSunColor: { value: new Vector3(1, 1, 1) },
    uGlobe: { value: new Vector3(0, -1, 0) }, uGlobeColor: { value: new Vector3() }, uGlobeCos: { value: 0.9 },
  };
  private readonly threads: Mesh;
  private readonly th: Record<'from' | 'to' | 'tint' | 'shape', InstancedBufferAttribute>;
  private thN = 0;
  private readonly dust: Vector3[] = [];
  /** m flown since the start, for the dust */
  private readonly ran = new Vector3();
  /** the closest world, how far off its ground is (in its radii), and which way is up from it */
  near: World | null = null;
  gap = 9;
  private readonly up = new Vector3(0, 1, 0);
  private held: { key: string; at: Vector3 } | null = null;
  /** how high above it (in its radii) the ground takes over, and whether that is there already */
  low = 0.012;
  landReady = false;
  /** how far you have rolled the ship: it stays like that, and the view keeps level */
  rolled = 0;
  /** glow of the air around the ship, 0..1 */
  private heat = 0;

  // --- satellites ---
  private sats: Satellites | null = null;
  private lookout: Lookout | null = null;
  private sky: Sky | null = null;
  private met: Met | null = null;
  private calm = 2.5;
  private readonly models = new Map<CraftModel, { obj: CraftObject; scene: Scene; ready: Promise<void> }>();
  private coming = false;
  /** 0 flying .. 1 stopped beside it */
  private visit = 0;
  private visiting = false;
  private readonly round = { yaw: 0.7, pitch: 0.22 };

  // --- controls and what is written ---
  /** the world you left last: there is always an arrow back to it */
  home = '';
  /** the world you point at, and the jump to it */
  private lock: World | null = null;
  private jump: { key: string; t: number; from: Vector3; q: Quaternion; ways: [Vector3, Vector3]; to: Vector3 } | null = null;
  private warp = 0;
  /** how fast the view turns level now, rad/s */
  private even = 0;
  /** s since you last steered */
  private quiet = 9;
  private readonly keys = new Set<string>();
  private readonly touch = new Map<number, { x: number; y: number }>();
  private readonly push = { x: 0, y: 0 };
  private fast = false;
  private coarse = false;
  private told = false;
  private readonly ui = el('div', 'cruise starflight');
  private readonly slip = el('div', 'cruise-target');
  private readonly word = el('b');
  private readonly lines = [el('p'), el('p'), el('p', 'truth')];
  private readonly stopBtn = el('button', 'primary', 'Stop beside it');
  private readonly stick = el('div', 'hud stick');
  private readonly fastBtn = el('button', 'cruise-fast boost', 'Boost');
  private readonly shipBtn = el('button');
  private readonly seatBtn = el('button');
  private readonly satsBtn = el('button');
  private readonly panel = el('aside', 'planet-panel surface-panel');
  private readonly title = el('h2');
  private readonly lead = el('p', 'lead');
  private readonly line = el('p', 'flight');
  /** satellites are only shown when you ask for them */
  private wanted = false;
  private readonly mark = el('div', 'meet-mark');
  private readonly signs = FAMOUS.map(() => el('div', 'sat-sign'));
  private readonly glow = el('div', 'air-glow');
  private readonly worldSigns = Array.from({ length: SIGNS }, () => {
    const [box, text, name, far] = [el('div', 'world-sign'), el('span'), el('b'), el('small')];
    text.append(name, far);
    box.append(el('i'), text);
    box.hidden = true;
    return { box, name, far, wide: 0, tall: 0, said: '' };
  });
  /** what the sidebar leaves free, px; measured now and then */
  private room = { left: 0, bottom: 0, at: -1, slip: [0, 0, 0, 0] as [number, number, number, number], hands: [] as [number, number, number, number][] };
  private seat = false;
  private cockpit: Cockpit | null = null;
  private readonly gaze = new Gaze();
  /** this drag turns your head when you sit in the cockpit */
  private looking = false;
  private climb = 0;

  constructor(private readonly host: StarHost) {
    const r = mulberry32(8);
    for (let i = 0; i < DUST; i++) this.dust.push(new Vector3(r(), r(), r()).multiplyScalar(BOX));
    const line = new InstancedBufferGeometry();
    line.setAttribute('position', new BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3));
    line.setIndex([0, 1, 2, 0, 2, 3]);
    const each = (size: number): InstancedBufferAttribute => new InstancedBufferAttribute(new Float32Array(MOST * size), size).setUsage(DynamicDrawUsage);
    this.th = { from: each(3), to: each(3), tint: each(4), shape: each(2) };
    line.setAttribute('aFrom', this.th.from).setAttribute('aTo', this.th.to).setAttribute('aTint', this.th.tint).setAttribute('aShape', this.th.shape);
    this.threads = new Mesh(line, new ShaderMaterial({ vertexShader: THREAD_V, fragmentShader: THREAD_F, uniforms: { uPx: { value: 0.001 } }, transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending }));
    this.threads.renderOrder = 6;
    this.threads.frustumCulled = false;
    this.scene.add(this.threads);
    this.build();
  }

  private build(): void {
    const leave = el('button', 'back', 'Back to the map');
    leave.addEventListener('click', () => this.host.leave());
    this.shipBtn.addEventListener('click', () => {
      this.shipBtn.blur();
      this.change(SHIPS[(SHIPS.indexOf(this.ship) + 1) % SHIPS.length]);
    });
    this.seatBtn.title = 'V';
    this.seatBtn.addEventListener('click', () => {
      this.seatBtn.blur();
      this.sit(!this.seat);
    });
    this.satsBtn.addEventListener('click', () => {
      this.satsBtn.blur();
      this.wanted = !this.wanted;
      this.satsBtn.setAttribute('aria-pressed', String(this.wanted));
      this.satsBtn.textContent = this.wanted ? 'Hide satellites' : 'Show satellites';
      if (!this.wanted) this.drop();
      this.calm = 0;
    });
    this.satsBtn.textContent = 'Show satellites';
    const actions = el('div', 'actions');
    actions.append(this.shipBtn, this.seatBtn, this.satsBtn);
    leave.className = 'back';
    this.panel.append(leave, this.title, this.lead, actions, this.line);
    this.panel.hidden = true;
    sidebar().append(this.panel);
    this.stopBtn.addEventListener('click', () => {
      this.stopBtn.blur();
      if (!this.met) this.leap();
      else if (this.visiting) this.flyOn();
      else this.stopBeside();
    });
    this.slip.append(this.word, ...this.lines, this.stopBtn);
    this.stick.append(el('i'));
    this.mark.append(el('span'));
    this.ui.append(this.glow, this.leftSign, ...this.worldSigns.map((s) => s.box), ...this.signs, this.mark, this.slip, this.fastBtn, this.stick);
    this.ui.hidden = true;
    document.body.append(this.ui);
    this.fastBtn.addEventListener('pointerdown', (e) => {
      this.fastBtn.setPointerCapture(e.pointerId);
      this.fast = true;
      e.preventDefault();
    });
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) this.fastBtn.addEventListener(t, () => (this.fast = false));
    this.fastBtn.addEventListener('contextmenu', (e) => e.preventDefault());
    let id = -1;
    const knob = this.stick.firstChild as HTMLElement;
    const move = (e: PointerEvent): void => {
      const b = this.stick.getBoundingClientRect();
      const [x, y] = [(e.clientX - b.left - b.width / 2) / (b.width / 2), (e.clientY - b.top - b.height / 2) / (b.height / 2)];
      const r = Math.max(1, Math.hypot(x, y));
      Object.assign(this.push, { x: x / r, y: y / r });
      knob.style.transform = `translate(${this.push.x * 30}px, ${this.push.y * 30}px)`;
    };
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
      knob.style.transform = '';
    });
  }

  private sit(on: boolean): void {
    this.seat = on;
    this.gaze.front();
    this.climb = on ? 1 : 0;
    keepSeat(on);
    this.seatBtn.textContent = on ? 'Outside view' : 'Cockpit view';
    if (on) void (this.cockpit ??= new Cockpit()).prepare(this.ship);
  }
  private get inside(): boolean {
    return this.seat && !!this.cockpit?.ready && this.visit === 0;
  }

  private change(d: ShipDesign): void {
    this.ship = d;
    keepShip(d);
    if (this.seat) void this.cockpit?.prepare(d);
    this.hull(d);
    for (const [id, m] of this.hulls) m.visible = id === d.id;
    this.shipBtn.textContent = `Ship: ${d.name}`;
    this.shipBtn.title = `${d.about} Press to change.`;
  }

  private hull(d: ShipDesign): InstancedMesh {
    let m = this.hulls.get(d.id);
    if (m) return m;
    const look = friend(d);
    // a crowd of one: the battle's shaders count in crowds
    const g = look.geometry().clone();
    g.setAttribute('aState', this.state);
    m = new InstancedMesh(g, new ShaderMaterial({
      vertexShader: CRAFT_V, fragmentShader: CRAFT_F,
      uniforms: { ...this.own, uBig: { value: 1 }, uFire: { value: new Vector3(...look.fire) }, uEngines: { value: Array.from({ length: 4 }, (_, i) => new Vector4(...look.engines[i % look.engines.length])) } },
    }), 1);
    m.setMatrixAt(0, new Matrix4());
    m.frustumCulled = false;
    this.scene.add(m);
    this.hulls.set(d.id, m);
    return m;
  }

  // --- start and stop ---------------------------------------------------------------------------------

  /** Everything that will be needed first, so that nothing stutters when it appears. */
  ready(): Scene {
    this.own.uSheet.value ??= trimSheet();
    this.ship = savedShip();
    this.hull(this.ship);
    return this.scene;
  }
  /** The satellites, once they are there. */
  set satellites(s: Satellites) {
    if (this.sats === s) return;
    this.sats = s;
    this.lookout = new Lookout(s);
  }
  get seesSatellites(): boolean {
    return !!this.sats && this.wanted;
  }

  /** Take the ship at `at`, pointing as `q` says, already `speed` fast. */
  start(at: Vector3, q: Quaternion, go: number, rolled = 0, speed = 0): void {
    this.fresh = true;
    this.pos.copy(at);
    this.q.copy(q).normalize();
    this.head.copy(this.q);
    this.coarse = matchMedia('(pointer: coarse)').matches;
    Object.assign(this, { go: clamp(go, 0.25, 1), speed, lean: 0, jump: null, lock: null, warp: 0, even: 0, rolled, landReady: false, on: true, boost: 0, visit: 0, visiting: false, rising: true, heat: 0, calm: 2, held: null, fast: false });
    this.rate.set(0, 0, 0);
    this.drag.x = this.drag.y = 0;
    this.drop();
    this.ui.hidden = false;
    document.body.dataset.cruise = document.body.dataset.space = '';
    this.panel.hidden = false;
    this.stick.hidden = this.fastBtn.hidden = !this.coarse;
    this.ready();
    this.change(savedShip());
    this.sit(savedSeat());
    this.head_();
    this.lead.textContent = this.coarse ? 'Drag to steer, with two fingers to look round from the cockpit. Push the round stick up to go faster, down to slow down.' : 'Drag to steer, or to look round from the cockpit. W faster, S slower, A and D to turn, arrows up and down move the nose, Q and E to roll, Shift to boost.';
    if (!this.told) this.host.hint(this.coarse ? 'You are in space. Point at a world to jump there, or fly down to land.' : 'You are in space. Point at a world and press F to jump there, or fly down to land.');
    this.told = true;
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    this.host.canvas.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('pointercancel', this.onUp);
  }

  stop(): void {
    if (!this.on) return;
    this.on = false;
    // what was said about space is not for the air
    const line = document.getElementById('hint');
    if (line?.textContent?.startsWith('You are in space')) line.textContent = '';
    this.ui.hidden = this.panel.hidden = true;
    delete document.body.dataset.cruise;
    delete document.body.dataset.space;
    this.drop();
    this.onBlur();
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.host.canvas.removeEventListener('pointerdown', this.onDown);
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    window.removeEventListener('pointercancel', this.onUp);
  }

  /** Keys that are held go along from one view to the next. */
  take(keys: Iterable<string>): void {
    for (const k of keys) if (KEYS.has(k)) this.keys.add(k);
  }
  get holding(): readonly string[] {
    return [...this.keys];
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey || !KEYS.has(e.code)) return;
    if (e.code === 'KeyV') {
      if (!e.repeat) this.sit(!this.seat);
      return;
    }
    if (e.target instanceof HTMLButtonElement) e.target.blur();
    if (e.code === 'KeyF') {
      if (!e.repeat) this.leap();
      return;
    }
    this.keys.add(e.code);
    e.preventDefault();
  };
  private readonly onKeyUp = (e: KeyboardEvent): void => void this.keys.delete(e.code);
  private readonly onBlur = (): void => {
    this.keys.clear();
    this.touch.clear();
    this.fast = false;
  };
  private readonly onDown = (e: PointerEvent): void => {
    this.touch.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.looking = e.pointerType === 'mouse' || this.touch.size > 1;
  };
  private readonly onMove = (e: PointerEvent): void => {
    const t = this.touch.get(e.pointerId);
    if (!t) return;
    let k = (((this.lens.fov * Math.PI) / 180) / Math.max(300, this.host.canvas.clientHeight)) * 1.15;
    const [dx, dy] = [e.clientX - t.x, e.clientY - t.y];
    Object.assign(t, { x: e.clientX, y: e.clientY });
    if (this.visiting) {
      this.round.yaw -= dx * 0.006;
      this.round.pitch = clamp(this.round.pitch + dy * 0.005, -1.2, 1.2);
      return;
    }
    // a finger pulls the view along; a mouse points where to look
    if (e.pointerType === 'mouse' && !this.host.pulls()) k = -k;
    // in the seat the mouse (or a second finger) turns your head, and the ship flies on
    if (this.inside && this.looking) {
      this.gaze.turn(dx * k * (this.touch.size > 1 ? 1 : 1.4), dy * k);
      return;
    }
    this.drag.x += dx * k;
    this.drag.y += dy * k;
  };
  private readonly onUp = (e: PointerEvent): void => {
    this.touch.delete(e.pointerId);
    this.looking &&= this.touch.size > 0 && e.pointerType !== 'mouse';
  };

  get forward(): Vector3 {
    return new Vector3(0, 0, -1).applyQuaternion(this.q);
  }

  private steers = false;
  // --- every frame ------------------------------------------------------------------------------------

  /** Steer, move and place the system's camera. `sun`: radius of the star in the middle. */
  move(dt: number, camera: PerspectiveCamera, sun: number, share: number, sky: Sky | null): void {
    dt = Math.min(dt, 0.1);
    this.now += dt;
    this.sky = sky;
    const on = (...c: string[]): number => (c.some((k) => this.keys.has(k)) ? 1 : 0);
    const { pad, push, ship } = this;
    const worlds = this.host.worlds();
    this.stay(worlds);
    // --- what is asked for ---
    const turn = clamp(on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft') + push.x * Math.abs(push.x) + pad.x + pad.lookX);
    const nose = clamp(on('ArrowUp', 'KeyJ', 'Space') - on('ArrowDown', 'KeyK') - pad.lookY);
    const roll = on('KeyQ') - on('KeyE');
    const gas = clamp(on('KeyW') - on('KeyS') - (Math.abs(push.y) > 0.15 ? push.y : 0) + pad.y);
    const boost = this.fast || pad.boost || !!on('ShiftLeft', 'ShiftRight');
    this.steers = !!(turn || nose || roll);
    if (this.visiting && (gas > 0.3 || turn || nose || roll || boost)) this.flyOn();
    this.go = clamp(this.go + gas * 0.55 * ship.pull * dt, 0, 1);
    this.boost += ((boost ? 1 : 0) - this.boost) * (1 - Math.exp(-dt * 3));
    if (boost) this.go = Math.max(this.go, Math.min(0.5, this.go + dt));
    const soft = 1 - Math.exp(-dt * 6);
    this.rate.x += (nose * 0.75 * ship.turn - this.rate.x) * soft;
    this.rate.y += (-turn * 0.95 * ship.turn - this.rate.y) * soft;
    this.rate.z += (roll * 2.9 * ship.turn - this.rate.z) * soft;
    const take = 1 - Math.exp(-dt * 9);
    const [dx, dy] = [this.drag.x * take, this.drag.y * take];
    this.drag.x -= dx;
    this.drag.y -= dy;
    const air = levelling(this.gap);
    if (this.jump && gas < -0.5) this.jump = null;
    if (!this.visiting && !this.jump) {
      // at the edge of the air you turn about what is up there, in space about the ship's own axis
      const yaw = this.rate.y * dt + dx;
      const own = new Vector3(0, 1, 0).applyQuaternion(this.q);
      const side = clamp(own.dot(this.up) * 2.5);
      const about = own.clone().multiplyScalar(1 - air * 0.85 * Math.abs(side)).addScaledVector(this.up, air * 0.85 * side).normalize();
      this.q.premultiply(new Quaternion().setFromAxisAngle(about, yaw));
      this.q.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), this.rate.x * dt + dy));
      // a roll stays as you left it; only a tiny rest of one goes away
      this.rolled = Math.atan2(Math.sin(this.rolled + this.rate.z * dt), Math.cos(this.rolled + this.rate.z * dt));
      if (!roll && Math.abs(this.rolled) < 0.1) this.rolled *= Math.exp(-dt * 2.2);
      const down = this.forward.dot(this.up);
      // on the way to a world the view slowly comes level with it
      // (not on the way out, and hardly while you steer: a loop is yours to fly)
      this.quiet = turn || nose || roll || Math.abs(dx) + Math.abs(dy) > 1e-4 ? 0 : this.quiet + dt;
      const calm = (0.25 + 0.75 * smooth(0.3, 1.2, this.quiet)) * (1 - smooth(-0.1, 0.25, down));
      this.even += (evening(leanOf(this.q, this.up), this.gap) * calm - this.even) * (1 - Math.exp(-dt * 2.5));
      this.q.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), this.even * dt));
      const most = this.near?.solid ? steepest(this.gap, this.low) : -1 + 0.38 * (1 - smooth(0.35, 1.6, this.gap)); // over a gas giant you glide along, its edge in sight
      if (down < most) {
        const way = this.forward;
        const side = way.clone().cross(this.up);
        this.q.premultiply(new Quaternion().setFromAxisAngle(side.lengthSq() > 0.001 ? side.normalize() : new Vector3(1, 0, 0).applyQuaternion(this.q), (Math.asin(most) - Math.asin(Math.max(-1, down))) * (1 - Math.exp(-dt * 1.4))));
      }
    }
    const swing = clamp(-(this.rate.y + dx / Math.max(dt, 1e-3) * 0.6) * 0.7, -0.9, 0.9);
    this.lean += (swing - this.lean) * (1 - Math.exp(-dt * 4));
    // --- the way ---
    const meet = this.met && !this.visiting ? 0.1 + 0.9 * smooth(260, 1000, this.met.at.length()) : this.visiting ? 0 : 1;
    const goal = Math.min(FASTEST, this.go * this.top(worlds, sun) * boosted(this.boost, this.gap) * (0.7 + 0.3 * ship.speed)) * meet;
    const was = this.speed;
    this.speed += (goal - this.speed) * (1 - Math.exp(-dt * (goal < this.speed ? 9 : 2.2)));
    // close to a world the ship gathers speed little by little, so that you see it grow small below you
    if (this.near) this.speed = Math.min(this.speed, Math.max(was, this.near.size * 0.0017) * Math.exp(dt * (0.6 * ship.pull * (1 + 0.8 * this.boost) + 1.7 * smooth(1.5, 6, this.gap))));
    const before = this.pos.clone();
    const leaping = this.leaping(dt, worlds, sun);
    if (!leaping) {
      const step = this.forward.multiplyScalar(this.speed * dt);
      const w = this.near;
      const sink = step.dot(this.up);
      // the ground isn't there yet: fly along above it, and look down at it
      if (w?.solid && !w.barred && !this.landReady && sink < 0) step.addScaledVector(this.up, -sink * (1 - waiting(this.gap, this.low)));
      // on the way out it goes up more than along, so that the place you leave doesn't slip away behind you
      const rise = step.dot(this.up);
      if (this.held && (rise < 0 || this.gap > 1.6)) this.rising = false; // in the first picture nothing is known about the world below yet
      if (this.rising && this.held) step.addScaledVector(step.clone().addScaledVector(this.up, -rise), -straightUp(this.gap, this.low));
      // far outside the last planet the ship comes to rest, and you read why
      const out = this.pos.clone().normalize();
      const on = step.dot(out);
      const far = smooth(EDGE - 14, EDGE - 1, this.pos.length());
      if (on > 0 && far > 0) {
        step.addScaledVector(out, -on * far);
        if (far > 0.5 && !this.edged) {
          this.edged = true;
          this.host.hint('This is the edge of the system. Turn round, or press “Back to the map” to go to the stars.');
        }
      } else if (on < 0) this.edged = false;
      this.pos.add(step);
    }
    this.warp += ((leaping ? 1 : 0) - this.warp) * (1 - Math.exp(-dt * (leaping ? 3 : 4.5)));
    if (this.flung.lengthSq() > 1e-8) {
      this.pos.addScaledVector(this.flung, dt);
      this.flung.multiplyScalar(Math.exp(-2.4 * dt));
    }
    if (!leaping) this.solid(worlds, sun);
    this.sense(worlds, before, sun);
    this.local(dt, share);
    this.look(dt, camera);
    this.pick(worlds);
    this.dress(dt, share, gas);
    this.write();
    if (this.inside) this.pilot(dt, turn, nose, share);
  }

  // --- lock on and jump -----------------------------------------------------------------------------------

  /** The world you point at, unless you are right beside it. */
  private pick(worlds: readonly World[]): void {
    if (this.jump) return;
    const f = this.forward;
    let best: World | null = null;
    let least = 1;
    for (const w of worlds) {
      const to = w.at.clone().sub(this.pos);
      const far = to.length();
      if (w.barred || (w === this.near && this.gap < 2.5) || (w.kind === 'small' && far > 2)) continue;
      const off = Math.acos(clamp(to.dot(f) / far)) - Math.asin(Math.min(1, w.size / far));
      // the one you have stays a little longer
      const k = Math.max(0, off) / (w.key === this.lock?.key ? 0.3 : 0.17) + (w.kind === 'planet' ? 0 : 0.15);
      if (k < least && !this.hides(w.at)) [best, least] = [w, k];
    }
    this.lock = this.met ? null : best;
  }
  /** Jump to the world you point at; while you are on the way, stop there. */
  leap(): void {
    if (this.jump) {
      this.jump = null;
      return;
    }
    const w = this.lock;
    if (!w || this.met) return;
    this.jump = { key: w.key, t: 0, from: this.pos.clone(), q: this.q.clone(), ways: [new Vector3(), new Vector3()], to: new Vector3() };
    this.plan(this.jump, w);
  }
  get jumping(): boolean {
    return !!this.jump;
  }
  private starSize = 0.1;
  private plan(j: NonNullable<StarFlight['jump']>, w: World): void {
    // in front of it, a little to the side of its star, so that you see its day
    const toStar = w.at.clone().negate().normalize();
    const left = this.host.left(w.key)?.out;
    // or over the place that you left there, if it is day
    const out = left && left.dot(toStar) > 0 ? left : j.from.clone().sub(w.at).normalize().addScaledVector(toStar, 0.35).normalize();
    j.to.copy(w.at).addScaledVector(out, w.size * (w.solid ? 3.1 : 3.9));
    const others = this.host.worlds().filter((q) => q.key !== w.key && q.key !== this.near?.key && q.kind === 'planet');
    j.ways = wayRound(j.from, j.to, this.near && this.near.key !== w.key && this.gap < 4 ? this.near : null, [{ at: new Vector3(), size: this.starSize }, ...others]);
  }
  /** One step of the jump. False when there is none. */
  private leaping(dt: number, worlds: readonly World[], sun: number): boolean {
    this.starSize = sun;
    const j = this.jump;
    const w = j && worlds.find((q) => q.key === j.key);
    if (!j || !w) {
      this.jump = null;
      return false;
    }
    const held = this.near && this.held?.key === this.near.key && j.t === 0;
    if (held) j.from.copy(this.pos);
    j.t += dt;
    const turn = smooth(0, TURN_S, j.t);
    const k = clamp((j.t - TURN_S * 0.7) / JUMP_S, 0, 1);
    const s = k * k * k * (k * (k * 6 - 15) + 10);
    const [a, [b, c], d] = [j.from, j.ways, j.to];
    const r = 1 - s;
    this.pos.set(0, 0, 0).addScaledVector(a, r * r * r).addScaledVector(b, 3 * r * r * s).addScaledVector(c, 3 * r * s * s).addScaledVector(d, s * s * s);
    const way = b.clone().sub(a).multiplyScalar(r * r).addScaledVector(c.clone().sub(b), 2 * r * s).addScaledVector(d.clone().sub(c), s * s);
    // the nose follows the way, and comes to rest on the world
    way.normalize().lerp(w.at.clone().sub(this.pos).normalize(), smooth(0.7, 1, s)).normalize();
    const own = new Vector3(0, 1, 0).applyQuaternion(this.q);
    this.q.copy(turn < 1 ? j.q.clone().slerp(facing(way, new Vector3(0, 1, 0).applyQuaternion(j.q)), turn) : facing(way, own));
    this.speed = w.size * 0.35;
    this.go = Math.max(this.go, 0.5);
    if (k < 1) return true;
    this.jump = null;
    return false;
  }
  /** How far off a world is for real, km. Near it that is measured in its own size, between planets in the true size of their paths. */
  private way(w: World): number {
    const far = this.pos.distanceTo(w.at);
    const near = (far / w.size - 1) * w.km;
    if (far < w.size * 14 || (w.kind === 'moon' && this.near && w.key.split('/')[0] === this.near.key.split('/')[0])) return near;
    const real = (v: Vector3): Vector3 => v.clone().setLength(Math.max(0.01, trueAu(v.length())));
    return Math.max(near, real(this.pos).distanceTo(real(w.at)) * AU_KM);
  }

  /** Worlds move on their way: whoever is close to one goes with it. */
  private stay(worlds: readonly World[]): void {
    const w = this.held && worlds.find((q) => q.key === this.held!.key);
    if (w && this.gap < 1.5) {
      const d = w.at.clone().sub(this.held!.at);
      this.pos.add(d);
    }
  }

  /** What all the worlds around allow: one that you only pass by hardly slows you down. */
  private top(worlds: readonly World[], sun: number): number {
    const f = this.forward;
    const rel = new Vector3();
    let top = Math.max(0.05, (this.pos.length() - sun * 1.5) * 1.6);
    for (const w of worlds) {
      const far = rel.copy(this.pos).sub(w.at).length();
      const way = rel.dot(f);
      const miss = Math.sqrt(Math.max(0, far * far - way * way)) / w.size;
      top = Math.min(top, shipSpeed(far - w.size, w.size, way / far, miss));
    }
    return top;
  }

  private sense(worlds: readonly World[], before: Vector3, sun: number): void {
    let best: World | null = null;
    let gap = Infinity;
    for (const w of worlds) {
      const g = this.pos.distanceTo(w.at) - w.size;
      // what counts is how big it looks, or a pebble would slow you down
      if (g / w.size < gap) [best, gap] = [w, g / w.size];
    }
    this.near = best;
    this.gap = Math.max(1e-4, best ? gap : this.pos.length() / sun);
    this.held = best && { key: best.key, at: best.at.clone() };
    if (!best) return;
    const was = before.sub(best.at).normalize();
    this.up.copy(this.pos).sub(best.at).normalize();
    // close to the ground the ship follows the curve of the world
    if (!this.visiting) this.q.premultiply(new Quaternion().slerp(new Quaternion().setFromUnitVectors(was, this.up), pullOf(this.gap)));
  }

  /** The star and the worlds are solid. */
  private solid(worlds: readonly World[], sun: number): void {
    const out = new Vector3();
    const keep = (at: Vector3, r: number): boolean => {
      const d = out.copy(this.pos).sub(at).length();
      if (d >= r) return false;
      this.pos.copy(at).addScaledVector(out.divideScalar(Math.max(d, 1e-9)), r);
      return true;
    };
    keep(new Vector3(), sun * 1.5);
    for (const w of worlds) if (w.barred && keep(w.at, w.size * 1.35)) {
      if (this.flung.length() > w.size) continue;
      this.flung.copy(this.pos).sub(w.at).setLength(w.size * 14);
      this.go = this.speed = 0;
      this.host.away();
    } else if (keep(w.at, w.size * (w.solid ? 1 + this.low * (w === this.near ? 0.94 : 1) : 1.3)) && !w.solid && this.refused !== w.key) {
      this.refused = w.key;
      this.host.hint(`${w.name} is made of gas, so there is no ground to go down to.`);
    }
    if (this.pos.length() > EDGE) this.pos.setLength(EDGE);
  }
  private refused = '';
  /** you have just left the ground below */
  private rising = false;
  /** you have been told that this is the edge */
  private edged = false;
  /** how fast a world is throwing you out */
  private readonly flung = new Vector3();

  // --- down into the air ------------------------------------------------------------------------------

  /** The world you are flying down to, and the place (from its middle) where you would meet it; the one right below you counts as well. */
  aim(): { world: World; spot: Vector3; gap: number } | null {
    if (this.visiting) return null;
    const f = this.forward;
    const w = this.near;
    if (w?.solid && !w.barred && this.gap < 1.3) {
      if (f.dot(this.up) > 0.25) return null;
      return { world: w, spot: (f.dot(this.up) < -0.3 && landfall(this.pos.clone().sub(w.at), f, w.size)) || this.up.clone(), gap: this.gap };
    }
    let best: { world: World; spot: Vector3; gap: number } | null = null;
    for (const q of this.host.worlds()) {
      if (!q.solid || q.barred) continue;
      const rel = this.pos.clone().sub(q.at);
      const gap = rel.length() / q.size - 1;
      const spot: Vector3 | null = gap < 40 && (!best || gap * q.size < best.gap * best.world.size) ? landfall(rel, f, q.size) : null;
      if (spot) best = { world: q, spot, gap };
    }
    return best;
  }

  /** How the ship itself lies: the way it flies, and rolled as you left it. */
  private ownQ(): Quaternion {
    return this.q.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), this.rolled));
  }

  // --- what is close by ---------------------------------------------------------------------------------

  /** Your place in the axes of the sky, in Earth radii, as far off as it stands for. */
  private inSky(): Vector3 | null {
    const s = this.sky;
    if (!s) return null;
    const v = this.pos.clone().sub(s.earth.at).divideScalar(s.earth.size).applyQuaternion(s.q.clone().invert());
    return v.setLength(trueWay(v.length()));
  }

  private local(dt: number, share: number): void {
    const near = this.met ? this.met.at.length() : 1e9;
    const pace = this.visiting ? 0 : this.go * clamp(near * 0.33, 42, this.met ? 300 : 210) * (1 + 0.8 * this.boost);
    const step = this.forward.multiplyScalar(pace * dt);
    this.ran.add(step);
    this.pace = pace;
    this.visit = clamp(this.visit + (this.visiting ? dt / 1.8 : -dt / 1.3), 0, 1);
    const m = this.met;
    if (m) {
      m.age += dt;
      if (this.visiting) m.at.lerp(this.berth(m), 1 - Math.exp(-dt * 1.7));
      else {
        m.at.sub(step);
        // it comes from beside your own ship, so that you see it from the start, and ends up close by
        const ahead = this.forward;
        const aside = m.at.clone().addScaledVector(ahead, -m.at.dot(ahead));
        const wide = aside.length();
        if (wide > m.pass) m.at.addScaledVector(aside, -Math.min(wide - m.pass, 0.17 * pace * dt) / wide);
      }
      m.obj.update(dt * (m.model === 'stage' || m.model === 'shard' ? 3 : 0.6));
      const behind = m.at.dot(this.forward) < 0;
      if ((behind && near > 620) || near > 2600) this.drop();
      return;
    }
    // --- is there another one? ---
    const you = this.gap < 30 ? this.inSky() : null;
    if (!this.wanted || !you || you.length() > 7.5 || this.coming || !this.lookout || this.go < 0.05 || this.gap < 0.012) return;
    this.calm -= dt;
    if (this.calm > 0) return;
    const found = this.lookout.look(you, this.sky!.ms, share > 0.6 ? 2000 : 1000);
    if (found === 'none') this.calm = 1.5;
    else if (found) void this.come(found.i, found.km);
  }
  private pace = 0;
  private berth(m: Met): Vector3 {
    return new Vector3(-(m.size * 1.15 + 15), -m.size * 0.15 - 1, -(m.size * 0.55 + 12)).applyQuaternion(this.q);
  }

  /** The kinds of satellite that are met most, built ahead. */
  async readyModels(): Promise<void> {
    for (const m of ['iss', 'starlink', 'hubble', 'stage'] as const) await this.model(m).ready;
  }
  /** Its model, built and sent to the graphics card out of sight. */
  private model(model: CraftModel): { obj: CraftObject; scene: Scene; ready: Promise<void> } {
    let m = this.models.get(model);
    if (m) return m;
    this.host.mirror();
    const obj = new CraftObject({ name: '', craft: { model, nearEarthKm: 400 } } as unknown as SmallBody, true);
    const scene = new Scene();
    scene.add(obj.parts as Object3D);
    this.models.set(model, (m = { obj, scene, ready: this.host.warm(scene) }));
    return m;
  }

  private async come(i: number, km: number): Promise<void> {
    const s = this.sats!;
    this.coming = true;
    const { model, own } = looksLike(s, i);
    const { obj, scene, ready } = this.model(model);
    await ready;
    this.coming = false;
    if (!this.on || this.met || !this.wanted) return;
    const real = CRAFT_M[model];
    const size = Math.max(LEAST_M, real);
    this.lookout!.meet(i);
    const lift = 0.1 + Math.random() * 0.55; // a little above, to the left or to the right
    const a = Math.random() < 0.5 ? lift : Math.PI - lift;
    const pass = size * 1.2 + 20;
    const side = new Vector3(Math.cos(a), Math.sin(a), 0).multiplyScalar(pass + 0.17 * 820).applyQuaternion(this.q);
    // most of them keep one side to the Earth
    const up = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), this.up);
    this.met = { i, model, own, size, grown: size > real, obj, scene, at: this.forward.multiplyScalar(820 + size * 7).add(side), km, age: 0, up, pass };
    obj.group.quaternion.copy(up);
    obj.spin = Math.random() * 6;
  }
  private drop(): void {
    this.met = null;
    this.visiting = false;
    this.visit = 0;
    this.calm = 5;
  }
  /** Is the middle of this world behind another one? */
  hides(at: Vector3): boolean {
    if (!this.on) return false;
    const to = at.clone().sub(this.pos);
    const long = to.length();
    to.divideScalar(long);
    const me = new Vector3();
    return this.host.worlds().some((w) => {
      const along = me.copy(w.at).sub(this.pos).dot(to);
      return along > 0 && along < long - w.size * 0.5 && me.lengthSq() - along * along < w.size * w.size;
    });
  }
  /** Stop beside the satellite that is near. */
  stopBeside(): void {
    if (!this.met) return;
    this.visiting = true;
    this.round.yaw = 0.75;
    this.round.pitch = 0.2;
    this.go = 0;
  }
  flyOn(): void {
    this.visiting = false;
    this.go = Math.max(this.go, 0.5);
  }
  get meeting(): { name: string; far: number; km: number; beside: boolean } | null {
    return this.met && { name: this.sats!.names[this.met.i], far: this.met.at.length(), km: this.met.km, beside: this.visiting && this.visit === 1 };
  }

  // --- the picture ----------------------------------------------------------------------------------------

  private head_(): void {
    this.eye.copy(this.behind());
  }
  private behind(): Vector3 {
    const back = (27 - 3 * (1 - smooth(0.03, 0.5, this.gap)) + 6 * clamp(this.go * (1 + this.boost * 0.4), 0, 1.3)) * this.ship.back;
    return new Vector3(0, 0, back).applyQuaternion(this.head).add(new Vector3(0, 3.6, 0).applyQuaternion(this.head));
  }

  private look(dt: number, camera: PerspectiveCamera): void {
    const { lens } = this;
    const inside = this.inside;
    this.head.slerp(this.q, 1 - Math.exp(-dt * (inside ? 16 : 7)));
    if (inside) this.eye.copy(EYES).applyQuaternion(this.ownQ());
    else this.eye.copy(this.behind());
    const shake = this.heat * (inside ? 0.5 : 1);
    const wob = new Quaternion().set(0.005 * shake * Math.sin(this.now * 61), 0.005 * shake * Math.sin(this.now * 73 + 1), 0.006 * shake * Math.sin(this.now * 57 + 2), 1).normalize();
    lens.quaternion.copy(this.head).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), inside ? this.rolled : 0.3 * Math.sin(this.rolled) - this.lean * 0.18)).multiply(wob);
    if (inside) {
      this.gaze.update(dt, this.looking, this.steers);
      lens.quaternion.multiply(this.gaze.q);
    }
    lens.position.copy(this.eye);
    if (this.visit > 0 && this.met) {
      // round the satellite, with your ship beside it
      const m = this.met;
      if (!this.touch.size) this.round.yaw += dt * 0.05;
      const { yaw, pitch } = this.round;
      const far = (m.size * 2.5 + 13) * clamp(1.15 / camera.aspect, 1, 2);
      const from = new Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(far).applyQuaternion(this.q);
      const mid = m.at.clone().multiplyScalar(0.86);
      const q = new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(from, new Vector3(), new Vector3(0, 1, 0).applyQuaternion(this.q)));
      const k = smooth(0, 1, this.visit);
      lens.position.lerp(mid.add(from), k);
      lens.quaternion.slerp(q, k);
    }
    camera.quaternion.copy(lens.quaternion);
    camera.position.copy(this.pos); // a few metres are nothing out here
    camera.updateMatrixWorld();
  }

  /** How wide the view is, as over the ground. */
  lensFor(w: number, h: number): number {
    // right above the air the lens is as wide as it was at full speed below
    const f = FOV * (1 + 0.2 * (1 - smooth(0.03, 0.5, this.gap)) + 0.16 * this.boost + 0.1 * this.heat + 0.34 * this.warp);
    return w < h ? Math.min(100, f * 1.25) : f;
  }

  private thread(a: Vector3, b: Vector3, c: readonly number[], power: number, wide: number, taper = 0): void {
    if (this.thN >= MOST) return;
    const { from, to, tint, shape } = this.th;
    const i = this.thN++;
    from.setXYZ(i, a.x, a.y, a.z);
    to.setXYZ(i, b.x, b.y, b.z);
    tint.setXYZW(i, c[0], c[1], c[2], power);
    shape.setXY(i, wide, taper);
  }

  private dress(dt: number, share: number, gas: number): void {
    // --- light: the star, and what comes back from the nearest world ---
    const sun = (this.own.uSun.value as Vector3).copy(this.pos).negate().normalize();
    const w = this.near;
    const c = this.host.light();
    const rel = w ? this.pos.clone().sub(w.at) : null;
    const lit = w && rel ? inLight(rel, sun, w.size) : 1;
    (this.own.uSunColor.value as Vector3).set(c.r, c.g, c.b).multiplyScalar(1.5 * lit + 0.01);
    if (w && rel) {
      const d = rel.length();
      this.own.uGlobeCos.value = Math.sqrt(Math.max(0, 1 - (w.size / d) ** 2));
      (this.own.uGlobe.value as Vector3).copy(rel).divideScalar(-d);
      const day = smooth(-0.25, 0.5, this.up.dot(sun));
      (this.own.uGlobeColor.value as Vector3).copy(w.tint).multiply(new Vector3(c.r, c.g, c.b)).multiplyScalar(day * Math.min(1, ((1.9 * w.size) / d) ** 2));
    }
    this.own.uNow.value = this.now;
    // --- the ship ---
    const hull = this.hull(this.ship);
    hull.visible = !this.inside;
    hull.quaternion.copy(this.q).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), this.rolled - this.lean * 0.9)).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), this.rate.x * 0.16));
    const power = clamp(0.12 + 0.5 * this.go + 0.25 * Math.max(0, gas) + 0.45 * Math.max(this.boost, this.warp), 0.1, 1.2) * (1 - 0.85 * smooth(0, 1, this.visit));
    this.power_ = power;
    this.state.setXYZW(0, power, 0, 0, 0.37);
    this.state.needsUpdate = true;
    this.thN = 0;
    if (hull.visible) for (const [x, y, z, r] of this.ship.engines) {
      const a = new Vector3(x, y, z).applyQuaternion(hull.quaternion);
      const long = r * (5 + 15 * power) * (0.94 + 0.06 * Math.sin(this.now * 61 + x));
      this.thread(a, new Vector3(0, 0, long).applyQuaternion(hull.quaternion).add(a), this.ship.fire, 0.55 + 0.5 * power, r * 1.15, 1);
      // and the long trail of light that it has over land
      this.thread(a, new Vector3(0, 0, 30 + 190 * power).applyQuaternion(hull.quaternion).add(a), this.ship.fire, 0.22 * power, r * 1.1, 0.01);
    }
    // --- dust, so that you see how fast you go ---
    const a = new Vector3();
    const rush = Math.max(this.boost, 0.6 * smooth(0.15, 1.2, this.near ? this.speed / this.near.size : 0), this.warp);
    const { warp } = this;
    const vel = this.forward.multiplyScalar(-Math.max(this.pace, 210 * warp) * (1 + this.boost + 4 * rush) * (1 + 5 * warp));
    const glint = [0.62, 0.7 + 0.12 * warp, 0.85 + 0.15 * warp];
    const wrap = (v: number, e: number): number => v - Math.floor((v - e) / BOX + 0.5) * BOX;
    for (let i = 0; i < DUST * (share > 0.5 ? 1 : 0.6); i++) {
      const d = this.dust[i];
      a.set(wrap(d.x - this.ran.x, this.eye.x), wrap(d.y - this.ran.y, this.eye.y), wrap(d.z - this.ran.z, this.eye.z));
      const far = a.distanceTo(this.eye) / (BOX / 2);
      if (far < 0.05 || far > 1) continue;
      this.thread(a, a.clone().addScaledVector(vel, 0.03), glint, (0.3 + 0.3 * rush + 0.9 * warp) * (1 - far) * Math.min(1, far * 5) * Math.min(1, this.pace / 60 + warp), 0.07 + 0.17 * warp);
    }
    if (w) this.airy += ((w.air ? 1 : 0) - this.airy) * (this.fresh ? 1 : 1 - Math.exp(-dt * 1.5));
    this.fresh = false;
    // --- the air glows where the ship hits it ---
    const hot = w?.air && w.solid && this.forward.dot(this.up) < 0 ? (1 - smooth(this.low, this.low * 4, this.gap)) * smooth(0.1, 0.5, this.go) : 0;
    this.heat += (hot - this.heat) * (1 - Math.exp(-dt * 4));
    if (this.heat > 0.02) {
      const q = hull.quaternion;
      for (let i = 0; i < 18; i++) {
        const t = (this.now * (1.6 + (i % 5) * 0.22) + i * 0.618) % 1;
        const ang = i * 2.39996;
        // it streams off the hull, close to it
        const wide = 1.2 + 2.6 * t + (i % 3) * 0.3;
        a.set(Math.cos(ang) * wide * 1.5, Math.sin(ang) * wide * 0.4, -6 + t * 16).applyQuaternion(q);
        const b = new Vector3(Math.cos(ang) * wide * 1.6, Math.sin(ang) * wide * 0.42, -6 + t * 16 + 11).applyQuaternion(q);
        this.thread(a, b, [1, 0.72, 0.5], this.heat * 0.22 * (1 - t) * Math.min(1, t * 6), 0.1 + 0.2 * t, 1);
      }
    }
    this.glow.style.opacity = (this.heat * 0.8).toFixed(3);
    (this.threads.geometry as InstancedBufferGeometry).instanceCount = this.thN;
    for (const t of Object.values(this.th)) {
      t.clearUpdateRanges();
      t.addUpdateRange(0, this.thN * t.itemSize);
      t.needsUpdate = true;
    }
    if (this.met) {
      this.met.obj.setLight(sun, c);
      this.met.obj.shade(0.02 + 0.98 * lit);
    }
  }
  private power_ = 0;
  /** how far the view leans against the world below, rad to the left */
  get tilt(): number {
    return leanOf(this.q, this.up);
  }
  /** 1 near a world with air, 0 near a bare one, where nothing dims the stars; changes slowly */
  private airy = 1;
  private fresh = true;
  /** How bright the stars look: next to a world in sunlight the eye hardly sees them. */
  get starlight(): number {
    return starsSeen(this.airy * this.daylight * (1 - smooth(0.3, 4, this.gap)));
  }
  /** 0 by night, 1 by day, where the ship is */
  get daylight(): number {
    return smooth(-0.12, 0.25, this.up.dot(this.pos.clone().negate().normalize()));
  }
  get power(): number {
    return this.power_ * 0.62 + this.heat * 0.3;
  }
  get nearness(): number {
    return Math.max(this.heat, 0.25 * pullOf(this.gap));
  }

  private pilot(dt: number, x: number, y: number, share: number): void {
    this.climb = Math.max(0, this.climb - dt / 0.45);
    const w = this.near;
    const glow = (this.own.uGlobeColor.value as Vector3).clone().multiplyScalar(0.55);
    const m = this.met;
    const back = this.ownQ().invert();
    const v = m?.at.clone().applyQuaternion(back);
    this.cockpit!.update(dt, this.ship, {
      ship: this.ownQ(), head: this.head.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), this.rolled)), up: this.up, sun: this.own.uSun.value as Vector3, light: this.own.uSunColor.value as Vector3,
      high: SPACE, low: SPACE, ground: glow, x, y, rain: 0, shake: this.heat, fine: share > 0.6, away: this.climb,
    }, {
      speed: this.pace * 30, share: this.go, throttle: this.go, boost: this.boost > 0.5, height: w ? this.gap * w.km * 1000 : undefined,
      blips: v ? [{ x: v.x, y: v.y, z: -v.z, them: false, locked: true }] : [],
      target: m ? { name: this.sats!.names[m.i], far: m.at.length(), hull: 1 } : null,
      wave: w ? w.name : 'Open space',
    });
  }

  /** After the system itself. */
  render(r: WebGLRenderer, camera: PerspectiveCamera, pixels: number): void {
    const { lens, lens2, met: m } = this;
    const [q, p] = [lens.quaternion.clone(), lens.position.clone()];
    ((this.threads.material as ShaderMaterial).uniforms.uPx as IUniform<number>).value = 1 / pixels;
    lens.copy(camera, false);
    lens.quaternion.copy(q);
    lens.position.copy(p);
    lens.near = 0.5;
    lens.far = 1e5;
    lens.updateProjectionMatrix();
    lens.updateMatrixWorld();
    const craft = (): void => {
      if (!m) return;
      // in its own measure, so that its shadows fit
      lens2.copy(lens, false);
      lens2.position.copy(p).sub(m.at).divideScalar(m.size);
      lens2.near = Math.max(0.01, 0.5 / m.size);
      lens2.far = 1e4;
      lens2.updateProjectionMatrix();
      lens2.updateMatrixWorld();
      r.clearDepth();
      r.render(m.scene, lens2);
    };
    const first = !m || m.at.distanceTo(p) > p.length();
    if (first) craft();
    r.clearDepth();
    r.render(this.scene, lens);
    if (!first) craft();
    if (this.inside) this.cockpit!.render(r, lens, this.gaze);
    this.signsOn(camera);
  }

  // --- what is written over it --------------------------------------------------------------------------

  /** What the sidebar says; the slip in the middle has the numbers. */
  private tell(): void {
    const w = this.near && this.gap < 14 ? this.near : null;
    this.put(this.title, w ? `Near ${w.name.replace(/^The /, 'the ')}` : 'Open space');
    this.put(this.line, !w ? 'Fly toward any planet or moon.' : w.solid && !w.barred ? 'Fly down and you come out over its ground.' : '');
    this.satsBtn.hidden = !this.sats || !this.sky || this.pos.distanceTo(this.sky.earth.at) > this.sky.earth.size * 9;
  }
  private put(e: HTMLElement, text: string): void {
    if (e.textContent !== text) e.textContent = text;
    e.hidden = !text;
  }
  private write(): void {
    const m = this.met;
    const s = this.sats;
    const w = this.near;
    this.tell();
    this.ui.toggleAttribute('data-meet', !!m);
    this.stopBtn.hidden = !m && !this.lock;
    if (m && s) {
      const days = (this.sky ? this.sky.ms - s.epoch : 0) / 86_400_000;
      const e = elementsAt(s, m.i, days);
      const r = Math.hypot(...placeOn(e, e[4])) * EARTH_KM;
      const year = Math.floor(s.launch[m.i] / 10000);
      const who = ownerName(s.owner[m.i]);
      const kind = m.model === 'iss' || m.model === 'tiangong' ? 'Space station' : m.model === 'hubble' ? 'Space telescope' : m.model === 'capsule' ? 'Visits a space station' : m.model === 'stage' ? KINDS[7] : KINDS[s.group[m.i]];
      this.put(this.word, s.names[m.i]);
      this.put(this.lines[0], [kind, who?.replace(/^Shared/, 'shared'), year > 1950 ? `since ${year}` : ''].filter(Boolean).join(', '));
      this.put(this.lines[1], `${roughKm(r - 6371)} up, ${Math.sqrt(398600.4418 * (2 / r - 1 / semiMajorKm(e[5]))).toFixed(1)} km a second`);
      this.put(this.lines[2], `Really ${roughKm(m.km)} from here, brought close so you can see it.${m.grown ? ' Drawn larger than it is.' : m.own ? '' : ' The model shows its kind.'}`);
      this.put(this.stopBtn, this.visiting ? 'Fly on' : 'Stop beside it');
      return;
    }
    const l = this.lock;
    if (l) {
      const on = !!this.jump;
      this.put(this.word, on ? `On the way to ${l.name.replace(/^The /, 'the ')}` : l.name);
      if (this.now - this.counted > 0.25 || this.timed !== l.key) {
        this.counted = this.now;
        this.timed = l.key;
        const s = flyingTime(this.pos.distanceTo(l.at), l.size, Math.max(0.05, this.go) * boosted(this.boost, 9) * (0.7 + 0.3 * this.ship.speed));
        this.toGo = `${farKm(this.way(l))}, about ${s < 99 ? `${Math.max(1, Math.round(s))} s` : `${Math.round(s / 60)} min`} away`;
      }
      this.put(this.lines[0], on ? farKm(this.way(l)) : this.toGo);
      this.put(this.lines[1], '');
      this.put(this.lines[2], '');
      this.put(this.stopBtn, on ? 'Stop here' : this.coarse ? 'Jump there' : 'Jump there (F)');
      return;
    }
    if (!w || this.gap > 14) {
      this.put(this.word, 'Open space');
      this.put(this.lines[0], w ? `${w.name} is nearest` : '');
    } else {
      this.put(this.word, w.name);
      this.put(this.lines[0], `${roughKm(this.gap * w.km)} up`);
    }
    this.put(this.lines[1], '');
    this.put(this.lines[2], '');
  }
  private counted = 0;
  private timed = '';
  private toGo = '';

  /** Names beside the worlds you can see, and beside the place that you left. */
  private pointOut(w: number, h: number): void {
    if (this.now - this.room.at > 0.5) {
      const upright = innerWidth <= 720;
      const box = this.panel.parentElement!.getBoundingClientRect();
      const s = this.slip.getBoundingClientRect();
      const open = box.width > 0 && !this.panel.hidden && document.body.dataset.menus !== 'off';
      this.room = { left: open && !upright ? box.right : 0, bottom: open && upright ? h - box.top : 0, at: this.now, slip: [s.left, s.top, s.right, s.bottom], hands: this.coarse ? [this.stick, this.fastBtn].map((e) => e.getBoundingClientRect()).map((r) => [r.left, r.top, r.right, r.bottom]) : [] };
    }
    const { left, bottom } = this.room;
    const high = innerWidth <= 720 ? 54 : 6;
    const near = this.near;
    // only the world you point at says its name; the one right beside you is on the card
    const aim = this.met || this.jump ? null : this.lock;
    const list = aim && !(aim === near && this.gap < 0.8) ? [{ q: aim, far: this.pos.distanceTo(aim.at) }] : [];
    const taken: [number, number, number, number][] = [this.room.slip, ...this.room.hands];
    const v = new Vector3();
    const half = Math.tan((this.lens.fov * Math.PI) / 360);
    const e = this.lens.projectionMatrix.elements; // it also holds how far the picture is moved for the sidebar
    this.worldSigns.forEach((sign, i) => {
      const it = list[i];
      const hide = (): void => void (sign.box.hidden = true);
      if (!it) return hide();
      const { q, far } = it;
      v.copy(q.at).sub(this.pos).applyMatrix4(this.turned);
      const front = v.z < 0;
      const deep = Math.max(1e-6, Math.abs(v.z));
      let [x, y] = [(0.5 + 0.5 * ((e[0] * v.x) / deep - e[8])) * w, (0.5 - 0.5 * ((e[5] * v.y) / deep - e[9])) * h];
      const r = ((q.size / far) / half) * (h / 2);
      const off = !front || x < left + 8 || x > w - 8 || y < high || y > h - bottom - 8;
      if (q === near && r > 45) return hide(); // the card says it
      if (off || this.hides(q.at)) return hide();
      const name = q.name;
      const text = `${name}|${farKm(this.way(q))}`;
      if (sign.said !== text) {
        sign.said = text;
        sign.name.textContent = name;
        sign.far.textContent = text.slice(name.length + 1);
        sign.wide = 0;
      }
      sign.box.hidden = false;
      if (!sign.wide) [sign.wide, sign.tall] = [sign.box.offsetWidth, sign.box.offsetHeight];
      if (r > 7) x += Math.min(r, h) * (r > 40 ? 1.04 : 0.72) + 6; // beside a large disc, not on it
      sign.box.classList.toggle('big', r > 7);
      const bx = clamp(x - 5, left + 4, w - sign.wide - 22);
      const by = clamp(y - 9, high, h - bottom - sign.tall - 4);
      if (taken.some((t) => bx < t[2] + 4 && bx + sign.wide > t[0] - 4 && by < t[3] + 2 && by + sign.tall > t[1] - 2)) return hide();
      const mine: [number, number, number, number] = [bx, by, bx + sign.wide, by + sign.tall];
      taken.push(mine);
      sign.box.style.transform = `translate(${bx.toFixed(1)}px, ${by.toFixed(1)}px)`;
    });
    // --- the place you left, on the globe below ---
    const place = near && this.gap < 9 && !this.met && !this.jump ? this.host.left(near.key) : null;
    const dot = this.leftSign;
    dot.hidden = true;
    if (!near || !place) return;
    v.copy(near.at).addScaledVector(place.out, near.size).sub(this.pos);
    if (v.dot(place.out) > -0.06 * v.length()) return; // round the other side
    v.applyMatrix4(this.turned);
    if (v.z > -1e-6) return;
    const [x, y] = [(0.5 + 0.5 * ((e[0] * v.x) / -v.z - e[8])) * w, (0.5 - 0.5 * ((e[5] * v.y) / -v.z - e[9])) * h];
    if (x < left + 8 || x > w - 60 || y < high || y > h - bottom - 12) return;
    dot.hidden = false;
    if (dot.textContent !== place.name) dot.textContent = place.name;
    dot.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  }
  private readonly leftSign = el('div', 'sat-sign');
  private readonly turned = new Matrix4();

  private signsOn(camera: PerspectiveCamera): void {
    this.turned.makeRotationFromQuaternion(this.lens.quaternion).invert();
    this.pointOut(this.host.canvas.clientWidth, this.host.canvas.clientHeight);
    const [w, h] = [this.host.canvas.clientWidth, this.host.canvas.clientHeight];
    const m = this.met;
    const v = new Vector3();
    // --- the one you meet ---
    this.mark.hidden = !m || this.visit > 0.3;
    if (m && !this.mark.hidden) {
      v.copy(m.at).applyMatrix4(this.lens.matrixWorldInverse);
      const front = v.z < -0.5;
      if (!front) v.z = -Math.max(0.5, Math.abs(v.z));
      const far = -v.z;
      v.applyMatrix4(this.lens.projectionMatrix);
      let [x, y] = [(v.x * 0.5 + 0.5) * w, (0.5 - v.y * 0.5) * h];
      const edge = 34;
      const off = !front || x < edge || x > w - edge || y < edge || y > h - edge;
      const size = (((m.size * 1.15) / far) * h) / 2 / Math.tan((this.lens.fov * Math.PI) / 360);
      if (off) {
        const a = Math.atan2(y - h / 2, x - w / 2);
        [x, y] = [w / 2 + Math.cos(a) * (w / 2 - 40), h / 2 + Math.sin(a) * (h / 2 - 90)];
        this.mark.style.setProperty('--turn', `${a}rad`);
      }
      const r = off ? 9 : clamp(size, 11, Math.min(w, h) * 0.42);
      this.mark.classList.toggle('off', off);
      this.mark.style.width = this.mark.style.height = `${2 * r}px`;
      this.mark.style.transform = `translate(${x - r}px, ${y - r}px)`;
      this.mark.style.opacity = `${Math.min(1, m.age * 2) * (size > Math.min(w, h) * 0.34 ? 0 : 1)}`;
    }
    // --- the famous ones, where they really are ---
    const { sky, sats } = this;
    const you = this.inSky();
    FAMOUS.forEach((id, k) => {
      const sign = this.signs[k];
      const i = sats ? sats.id.indexOf(id) : -1;
      sign.hidden = !this.wanted || i < 0 || !sky || !you || you.length() > 3.2 || !!m;
      if (sign.hidden) return;
      const e = elementsAt(sats!, i, (sky!.ms - sats!.epoch) / 86_400_000);
      v.set(...placeOn(e, e[4]));
      const to = v.clone().sub(you!);
      const km = to.length() * EARTH_KM;
      // behind the Earth?
      const t = clamp(-you!.dot(to) / to.lengthSq(), 0, 1);
      const free = to.multiplyScalar(t).add(you!).length() > 1;
      v.applyQuaternion(sky!.q).multiplyScalar(sky!.earth.size).add(sky!.earth.at).project(camera);
      sign.hidden = !free || v.z > 1 || Math.abs(v.x) > 0.96 || Math.abs(v.y) > 0.9;
      if (sign.hidden) return;
      this.put(sign, `${sats!.names[i]}, ${roughKm(km)}`);
      sign.style.transform = `translate(${(v.x * 0.5 + 0.5) * w}px, ${(0.5 - v.y * 0.5) * h}px)`;
    });
  }
}
