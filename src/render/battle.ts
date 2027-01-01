import { AdditiveBlending, BufferAttribute, BufferGeometry, CustomBlending, DoubleSide, DynamicDrawUsage, IcosahedronGeometry, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, Matrix4, Mesh, OneFactor, OneMinusSrcAlphaFactor, PerspectiveCamera, Points, Quaternion, Scene, ShaderMaterial, Vector3, Vector4, type IUniform, type WebGLRenderer } from 'three';
import { ahead, ANVIL_BALLS, Battle, lead, TRAITS, WAVES, type Craft, type Happening, type Stick } from '../core/battle';
import { mulberry32 } from '../gen/rng';
import { el } from '../ui/plain';
import { BURST_F, BURST_V, CRAFT_F, CRAFT_V, ROCK_F, ROCK_V, THREAD_F, THREAD_V } from './battleShaders';
import { Cockpit, keepSeat, savedSeat, type Blip } from './cockpit';
import type { Steer } from './cruise';
import { FOES, friend, type Look } from './foes';
import { keepShip, savedShip, SHIPS, type ShipDesign } from './ships';
import { BITS_F, BITS_V } from './smash';
import { trimSheet } from './trimSheet';

/** A space battle beside a planet, seen and steered. The fight itself is in core/battle.ts; here it gets its ships, light, fire and controls.
 *  It is measured in metres around where it began, and drawn over the system with its own depth. */

export type Noise = 'shot' | 'foe' | 'hit' | 'shield' | 'rocket' | 'burst' | 'boom' | 'alarm';
export interface BattleHost {
  canvas: HTMLCanvasElement;
  leave(): void;
  hint(text: string): void;
  /** `loud` 0..1, `side` -1 left .. 1 right */
  noise(what: Noise, loud: number, side: number): void;
}
/** Where it is fought, in lengths of the system: place, which way you look at first, and the planet. */
export interface Field { at: Vector3; look: Quaternion; globe: Vector3; size: number; sun: Vector3; light: Vector3; glow: Vector3; metre: number }

const MOST = { craft: 26, thread: 900, burst: 40, bits: 2600 };
const DUST = 260;
const BOX = 420; // m, the cube around you that holds the dust
const KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyF', 'KeyV', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'ShiftLeft', 'ShiftRight']);
const WHO: Record<string, string> = { dart: 'Dart', talon: 'Talon', ace: 'Red Talon', anvil: 'The warship Anvil' };
/** the pilot's eyes, and the light that space itself gives */
const EYES = new Vector3(0, 1.1, -3);
const SPACE = new Vector3(0.012, 0.014, 0.02);
const clamp = (v: number, a = -1, b = 1): number => Math.max(a, Math.min(b, v));
const glowing = { transparent: true, depthWrite: false, side: DoubleSide } as const;

/** From where the mouse or thumb is, -1..1, to how hard to turn: calm in the middle. */
export const ease = (v: number): number => {
  const k = Math.max(0, Math.abs(v) - 0.05) / 0.95;
  return Math.sign(v) * Math.min(1, k) ** 1.5;
};
/** "1:05" */
export const clock = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
/** "3 Darts and 2 Talons" */
export function roll(n: number, level: number): string {
  const all = Object.entries(WAVES[n]).map(([k, many]) => {
    const m = many + (k === 'dart' || k === 'talon' ? level : 0);
    return k === 'anvil' ? WHO[k] : m === 1 ? `1 ${WHO[k]}` : `${m} ${WHO[k]}s`;
  });
  return all.length > 1 ? `${all.slice(0, -1).join(', ')} and ${all[all.length - 1].replace('The', 'the')}` : all[0];
}

interface Crowd { mesh: InstancedMesh; state: InstancedBufferAttribute; look: Look; n: number }

export class BattleView {
  on = false;
  fight: Battle | null = null;
  readonly pad: Steer = { x: 0, y: 0, lookX: 0, lookY: 0, fire: false, boost: false };
  readonly scene = new Scene();
  private readonly lens = new PerspectiveCamera();
  private field!: Field;
  private ship: ShipDesign = savedShip();
  private level = 0;
  private seed = 1;
  private now = 0;
  private ending = 0;
  private shake = 0;
  private last = { shield: 1, hull: 100 };
  private readonly eye = new Vector3();
  private readonly head = new Quaternion();
  private readonly own: Record<string, IUniform> = {
    uNow: { value: 0 }, uSheet: { value: null }, uSun: { value: new Vector3(0, 1, 0) }, uSunColor: { value: new Vector3(1, 1, 1) },
    uGlobe: { value: new Vector3(0, -1, 0) }, uGlobeColor: { value: new Vector3() }, uGlobeCos: { value: 0.9 },
  };
  private readonly crowds = new Map<string, Crowd>();
  private readonly rocks: InstancedMesh[] = [];
  private readonly turns: Quaternion[] = [];
  private readonly threads: Mesh;
  private readonly th: { from: InstancedBufferAttribute; to: InstancedBufferAttribute; tint: InstancedBufferAttribute; shape: InstancedBufferAttribute };
  private thN = 0;
  private readonly bursts: Mesh;
  private readonly boom = Array.from({ length: MOST.burst }, () => ({ at: new Vector3(), size: 1, age: 9, long: 1, kind: 0, seed: 0, power: 1, on: null as Craft | null }));
  private readonly place: InstancedBufferAttribute;
  private readonly kind: InstancedBufferAttribute;
  private readonly bits: Points;
  private bitAt = 0;
  /** ships that are going down in a row of explosions */
  private readonly dying: { craft: Craft; left: number; next: number }[] = [];
  private readonly dust: Vector3[] = [];

  // --- controls and what is written on the screen ---
  private readonly keys = new Set<string>();
  private readonly mouse = { x: 0, y: 0, here: false };
  private readonly push = { x: 0, y: 0 };
  private held = { fire: false, rocket: false, fast: false };
  private coarse = false;
  private told = false;
  private readonly ui = el('div', 'cruise battle');
  private readonly glass = document.createElement('canvas');
  private readonly pen = this.glass.getContext('2d')!;
  private readonly word = el('b');
  private readonly rest = el('p');
  private readonly foeBar = el('i');
  private readonly status = el('div', 'cruise-target');
  private readonly bars = { shield: el('i'), hull: el('i') };
  private readonly load = el('span', 'rockets');
  private readonly stick = el('div', 'hud stick');
  private readonly fireBtn = el('button', 'cruise-fire', 'Fire');
  private readonly rocketBtn = el('button', 'cruise-fast rocket', 'Rocket');
  private readonly fastBtn = el('button', 'cruise-fast boost', 'Boost');
  private readonly shipBtn = el('button');
  private readonly seatBtn = el('button');
  /** you look out from the pilot's seat */
  private seat = false;
  private cockpit: Cockpit | null = null;
  /** 1 just sitting down .. 0 in the seat */
  private climb = 0;
  private readonly card = el('div', 'battle-end');

  constructor(private readonly host: BattleHost) {
    const r = mulberry32(8);
    for (let i = 0; i < DUST; i++) this.dust.push(new Vector3(r(), r(), r()).multiplyScalar(BOX));
    // --- threads ---
    const line = new InstancedBufferGeometry();
    line.setAttribute('position', new BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3));
    line.setIndex([0, 1, 2, 0, 2, 3]);
    const each = (n: number, size: number): InstancedBufferAttribute => new InstancedBufferAttribute(new Float32Array(n * size), size).setUsage(DynamicDrawUsage);
    this.th = { from: each(MOST.thread, 3), to: each(MOST.thread, 3), tint: each(MOST.thread, 4), shape: each(MOST.thread, 2) };
    line.setAttribute('aFrom', this.th.from).setAttribute('aTo', this.th.to).setAttribute('aTint', this.th.tint).setAttribute('aShape', this.th.shape);
    this.threads = new Mesh(line, new ShaderMaterial({ vertexShader: THREAD_V, fragmentShader: THREAD_F, uniforms: { uPx: { value: 0.001 } }, ...glowing, blending: AdditiveBlending }));
    this.threads.renderOrder = 6;
    // --- bursts ---
    const quad = new InstancedBufferGeometry();
    quad.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    quad.setIndex([0, 1, 2, 0, 2, 3]);
    this.place = each(MOST.burst, 4);
    this.kind = each(MOST.burst, 4);
    quad.setAttribute('aPlace', this.place).setAttribute('aBurst', this.kind);
    quad.instanceCount = MOST.burst;
    const over = { blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor } as const;
    this.bursts = new Mesh(quad, new ShaderMaterial({ vertexShader: BURST_V, fragmentShader: BURST_F, ...glowing, ...over }));
    this.bursts.renderOrder = 7;
    // --- sparks and scrap ---
    const g = new BufferGeometry();
    for (const [name, size] of [['position', 3], ['aVel', 3], ['aLife', 4]] as const) g.setAttribute(name, new BufferAttribute(new Float32Array(MOST.bits * size).fill(size === 4 ? -99 : 0), size).setUsage(DynamicDrawUsage));
    this.bits = new Points(g, new ShaderMaterial({ vertexShader: BITS_V, fragmentShader: BITS_F, uniforms: { uNow: this.own.uNow, uScale: { value: 800 } }, transparent: true, depthWrite: false, ...over }));
    this.bits.renderOrder = 5;
    for (const m of [this.threads, this.bursts, this.bits]) m.frustumCulled = false;
    this.scene.add(this.threads, this.bursts, this.bits);
    this.build();
  }

  private build(): void {
    const top = el('div', 'cruise-top');
    const leave = el('button', 'back', 'Leave the battle');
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
    top.append(leave, this.shipBtn, this.seatBtn);
    const bar = el('span');
    bar.append(this.foeBar);
    this.status.append(this.word, this.rest, bar);
    const health = el('div', 'battle-health');
    for (const k of ['shield', 'hull'] as const) {
      const row = el('div', k);
      const line = el('span');
      line.append(this.bars[k]);
      row.append(el('em', '', k === 'shield' ? 'Shield' : 'Hull'), line);
      health.append(row);
    }
    health.append(this.load);
    this.stick.append(el('i'));
    this.card.hidden = true;
    this.glass.className = 'battle-glass';
    this.ui.append(this.glass, this.status, top, health, this.fireBtn, this.rocketBtn, this.fastBtn, this.stick, this.card);
    this.ui.hidden = true;
    document.body.append(this.ui);
    const hold = (b: HTMLElement, key: 'fire' | 'rocket' | 'fast'): void => {
      b.addEventListener('pointerdown', (e) => {
        b.setPointerCapture(e.pointerId);
        this.held[key] = true;
        e.preventDefault();
      });
      for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(t, () => (this.held[key] = false));
      b.addEventListener('contextmenu', (e) => e.preventDefault());
    };
    hold(this.fireBtn, 'fire');
    hold(this.rocketBtn, 'rocket');
    hold(this.fastBtn, 'fast');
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

  /** Into the pilot's seat, or out behind the ship. */
  private sit(on: boolean): void {
    this.seat = on;
    this.climb = on ? 1 : 0;
    keepSeat(on);
    this.seatBtn.textContent = on ? 'Outside view' : 'Cockpit view';
    if (on) void (this.cockpit ??= new Cockpit()).prepare(this.ship);
  }
  /** Is the cockpit in the picture now? */
  private get inside(): boolean {
    return this.seat && !!this.cockpit?.ready && !!this.fight && this.fight.over !== 'lost';
  }

  private change(d: ShipDesign): void {
    this.ship = d;
    keepShip(d);
    if (this.seat) void this.cockpit?.prepare(d);
    this.fight?.change(d);
    this.shipBtn.textContent = `Ship: ${d.name}`;
    this.shipBtn.title = `${d.about} Press to change.`;
  }

  // --- the crowds of ships and rocks ---------------------------------------------------------------

  private crowd(key: string, look: Look): Crowd {
    let c = this.crowds.get(key);
    if (c) return c;
    const g = look.geometry().clone();
    const state = new InstancedBufferAttribute(new Float32Array(MOST.craft * 4), 4).setUsage(DynamicDrawUsage);
    g.setAttribute('aState', state);
    const m = new ShaderMaterial({
      vertexShader: CRAFT_V, fragmentShader: CRAFT_F,
      uniforms: { ...this.own, uBig: { value: key === 'anvil' ? 15 : 1 }, uFire: { value: new Vector3(...look.fire) }, uEngines: { value: Array.from({ length: 4 }, (_, i) => new Vector4(...look.engines[i % look.engines.length])) } },
    });
    const mesh = new InstancedMesh(g, m, MOST.craft);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.count = 0;
    this.scene.add(mesh);
    c = { mesh, state, look, n: 0 };
    this.crowds.set(key, c);
    return c;
  }
  private crowdOf(c: Craft): Crowd {
    if (c.kind === 'you') return this.crowd(this.ship.id, friend(this.ship));
    if (c.kind === 'wing') return this.wings();
    const k = c.kind === 'ace' ? 'talon' : c.kind;
    return this.crowd(k, FOES[k]);
  }
  private wings(): Crowd {
    const d = SHIPS[this.ship === SHIPS[1] ? 0 : 1];
    return this.crowd(d.id, friend(d));
  }

  private strew(fight: Battle): void {
    if (!this.rocks.length) {
      for (let i = 0; i < 4; i++) {
        const r = mulberry32(60 + i);
        const g = new IcosahedronGeometry(1, 14);
        const p = g.getAttribute('position');
        const v = new Vector3();
        // a lump: pulled out of shape, with flat sides where pieces broke off
        const cuts = Array.from({ length: 9 }, () => ({ n: new Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(), d: 0.62 + 0.3 * r() }));
        const pull = new Vector3(0.75 + 0.5 * r(), 0.65 + 0.4 * r(), 0.8 + 0.5 * r());
        for (let k = 0; k < p.count; k++) {
          v.fromBufferAttribute(p, k);
          for (const c of cuts) {
            const over = v.dot(c.n) - c.d;
            if (over > 0) v.addScaledVector(c.n, -over * 0.88);
          }
          v.multiply(pull).multiplyScalar(1 + 0.05 * Math.sin(v.x * 7 + i) * Math.sin(v.y * 6 + 2) * Math.sin(v.z * 8));
          p.setXYZ(k, v.x, v.y, v.z);
        }
        const smooth = mergeNormals(g);
        const m = new InstancedMesh(smooth, new ShaderMaterial({ vertexShader: ROCK_V, fragmentShader: ROCK_F, uniforms: this.own }), 40);
        smooth.setAttribute('aSeed', new InstancedBufferAttribute(new Float32Array(Array.from({ length: 40 }, () => r())), 1));
        m.instanceMatrix.setUsage(DynamicDrawUsage);
        m.frustumCulled = false;
        this.rocks.push(m);
        this.scene.add(m);
      }
    }
    this.turns.length = 0;
    const r = mulberry32(4);
    for (let i = 0; i < fight.rocks.length; i++) this.turns.push(new Quaternion(r() - 0.5, r() - 0.5, r() - 0.5, r() - 0.5).normalize());
  }

  // --- start and stop ------------------------------------------------------------------------------

  /** Everything that will be needed, so that nothing stutters when it first appears. */
  ready(): Scene {
    this.own.uSheet.value ??= trimSheet();
    for (const [k, l] of Object.entries(FOES)) this.crowd(k, l);
    this.crowd(this.ship.id, friend(this.ship));
    this.wings();
    this.fight = new Battle(1);
    this.strew(this.fight);
    return this.scene;
  }

  start(field: Field): void {
    this.field = field;
    this.ship = savedShip();
    this.coarse = matchMedia('(pointer: coarse)').matches;
    this.on = true;
    this.ui.hidden = false;
    document.body.dataset.cruise = '';
    document.body.dataset.battle = '';
    this.stick.hidden = this.fireBtn.hidden = this.fastBtn.hidden = this.rocketBtn.hidden = !this.coarse;
    const back = field.look.clone().invert();
    (this.own.uSun.value as Vector3).copy(field.sun).applyQuaternion(back);
    (this.own.uSunColor.value as Vector3).copy(field.light).multiplyScalar(1.5);
    const to = field.globe.clone().sub(field.at);
    this.own.uGlobeCos.value = Math.sqrt(Math.max(0, 1 - (field.size / to.length()) ** 2));
    (this.own.uGlobe.value as Vector3).copy(to).normalize().applyQuaternion(back);
    (this.own.uGlobeColor.value as Vector3).copy(field.glow);
    this.begin(0);
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onAway);
    window.addEventListener('focus', this.onBack);
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    this.host.canvas.addEventListener('pointerdown', this.onDown);
    this.host.canvas.addEventListener('contextmenu', this.noMenu);
  }

  private begin(level: number): void {
    this.level = level;
    this.fight = new Battle(this.seed++ * 97 + level, level, this.ship);
    this.idle = false;
    if (!this.told) this.fight.pause = 7; // time to read how it works
    this.strew(this.fight);
    this.change(this.ship);
    this.sit(savedSeat());
    this.cockpit?.mend();
    this.dying.length = 0;
    for (const b of this.boom) b.age = 9;
    (this.bits.geometry.getAttribute('aLife') as BufferAttribute).array.fill(-99);
    this.ending = 0;
    this.card.hidden = true;
    this.shake = 0;
    this.last = { shield: 1, hull: TRAITS.you.hull };
    this.head.copy(this.fight.you.q);
    this.eye.set(0, 4, 60);
    this.onBlur();
    if (!this.told) this.host.hint(this.coarse ? 'Steer with the stick and hold Fire. Aim at the small circle: that is where your shots meet them.' : 'Steer with the mouse, hold the button to fire, right button or F for a rocket. Shift boosts, S brakes, Q and E roll. Aim at the small circle: that is where your shots meet them.');
    this.told = true;
  }

  stop(): void {
    if (!this.on) return;
    this.on = false;
    this.ui.hidden = true;
    delete document.body.dataset.cruise;
    delete document.body.dataset.battle;
    this.onBlur();
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onAway);
    window.removeEventListener('focus', this.onBack);
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    this.host.canvas.removeEventListener('pointerdown', this.onDown);
    this.host.canvas.removeEventListener('contextmenu', this.noMenu);
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey || !KEYS.has(e.code)) return;
    this.idle = false;
    if (e.code === 'KeyV') {
      if (!e.repeat) this.sit(!this.seat);
      return;
    }
    if (!this.card.hidden && e.code === 'Space') return; // it presses the button that has the focus
    if (e.target instanceof HTMLButtonElement) e.target.blur();
    this.keys.add(e.code);
    e.preventDefault();
  };
  private readonly onKeyUp = (e: KeyboardEvent): void => void this.keys.delete(e.code);
  private readonly onBlur = (): void => {
    this.keys.clear();
    this.pressed = false;
    this.held = { fire: false, rocket: false, fast: false };
  };
  /** You are in another window: the fight waits for you. */
  private idle = false;
  private readonly onAway = (): void => {
    this.onBlur();
    this.idle = true;
  };
  private readonly onBack = (): void => void (this.idle = false);
  private readonly onMove = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') return;
    this.buttons(e);
    const r = 0.44 * Math.min(innerWidth, innerHeight);
    Object.assign(this.mouse, { x: clamp((e.clientX - innerWidth / 2) / r), y: clamp((e.clientY - innerHeight / 2) / r), here: true });
  };
  private readonly onDown = (e: PointerEvent): void => {
    this.idle = false;
    if (e.pointerType === 'touch') return;
    this.pressed = true;
    this.buttons(e);
  };
  private pressed = false;
  /** Which mouse buttons are down. The second of two only shows in a move, so this is read every time. */
  private buttons(e: PointerEvent): void {
    if (this.pressed) Object.assign(this.held, { fire: !!(e.buttons & 1), rocket: !!(e.buttons & 2) });
    if (!e.buttons) this.pressed = false;
  }
  private readonly onUp = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') return;
    this.buttons(e);
  };
  private readonly noMenu = (e: Event): void => e.preventDefault();

  private steering(): Stick {
    const on = (...c: string[]): number => (c.some((q) => this.keys.has(q)) ? 1 : 0);
    const { pad, push, held, mouse } = this;
    const hand = this.coarse && !mouse.here ? { x: 0, y: 0 } : mouse;
    return {
      x: clamp(ease(hand.x) + ease(push.x) + on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft') + pad.x + pad.lookX),
      y: clamp(-ease(hand.y) - ease(push.y) + on('ArrowUp') - on('ArrowDown') + pad.y - pad.lookY),
      roll: on('KeyE') - on('KeyQ'),
      gas: on('ShiftLeft', 'ShiftRight') || held.fast || pad.boost ? 1 : on('KeyW') ? 0.45 : on('KeyS') ? -1 : 0,
      fire: held.fire || pad.fire || !!on('Space'),
      rocket: held.rocket || !!on('KeyF'),
    };
  }

  // --- every frame -----------------------------------------------------------------------------------

  /** Move everything and place the system's camera. */
  move(dt: number, camera: PerspectiveCamera, share: number): void {
    const f = this.fight!;
    dt = this.idle ? 0 : Math.min(dt, 0.1);
    this.now += dt;
    this.own.uNow.value = this.now;
    const stick = this.steering();
    const steps = Math.ceil(dt / 0.025);
    for (let i = 0; i < steps; i++) {
      f.step(dt / steps, stick, this.coarse ? 0.14 : 0.08);
      f.wall(dt / steps);
    }
    for (const e of f.news) this.tell(e, share);
    f.news.length = 0;
    for (let i = this.dying.length - 1; i >= 0; i--) this.sink(this.dying[i], dt, i);
    // --- the camera: behind you, a little late ---
    const you = f.you;
    const inside = this.inside;
    this.head.slerp(you.q, 1 - Math.exp(-dt * (inside ? 15 : 6)));
    // on a tall screen it stays further back, or the ship would fill it
    const back = Math.max(1, Math.min(2.1, 1.15 / camera.aspect)) * this.ship.back * (1 + 0.16 * clamp((you.speed - f.top) / f.top, -0.5, 1.3));
    if (inside) this.eye.copy(EYES).applyQuaternion(you.q).add(you.pos);
    else if (f.over !== 'lost') {
      const want = new Vector3(0, 4.3, 17.5 * back).applyQuaternion(this.head).add(you.pos);
      // it comes in from further away at the start
      this.eye.lerp(want, 1 - Math.exp(-dt * (f.now < 1.5 ? 4 : 30)));
      if (this.eye.distanceTo(want) > 60) this.eye.copy(want);
    } else this.eye.addScaledVector(ahead(this.head), 14 * dt);
    this.shake *= Math.exp(-dt * 4.5);
    const s = this.shake * (inside ? 0.6 : 1);
    const wob = new Quaternion().set(0.012 * s * Math.sin(this.now * 71), 0.012 * s * Math.sin(this.now * 83 + 1), 0.015 * s * Math.sin(this.now * 67 + 2), 1).normalize();
    const { field, lens } = this;
    lens.quaternion.copy(this.head).multiply(wob);
    lens.position.copy(this.eye);
    camera.quaternion.copy(field.look).multiply(lens.quaternion);
    camera.position.copy(this.eye).multiplyScalar(field.metre).applyQuaternion(field.look).add(field.at);
    camera.updateMatrixWorld();
    this.dress(dt, stick);
    this.write(dt, stick);
    if (inside) this.pilot(dt, stick, share);
  }

  /** What the cockpit shows and how it is lit. */
  private pilot(dt: number, stick: Stick, share: number): void {
    const f = this.fight!;
    const { you } = f;
    this.climb = Math.max(0, this.climb - dt / 0.45);
    const back = you.q.clone().invert();
    const v = new Vector3();
    const blips = f.crafts.filter((c) => c !== you).map((c): Blip => {
      v.copy(c.pos).sub(you.pos).applyQuaternion(back);
      return { x: v.x, y: v.y, z: -v.z, them: c.team === 'them', big: c.kind === 'anvil', locked: c === f.locked };
    });
    const t = f.locked;
    const glow = (this.own.uGlobeColor.value as Vector3).clone();
    this.cockpit!.update(dt, this.ship, {
      ship: you.q, head: this.head, up: (this.own.uGlobe.value as Vector3).clone().negate(),
      sun: this.own.uSun.value as Vector3, light: this.own.uSunColor.value as Vector3,
      high: SPACE, low: SPACE, ground: glow.multiplyScalar(0.55), x: stick.x, y: stick.y, rain: 0, shake: this.shake, fine: share > 0.6, away: this.climb,
    }, {
      speed: you.speed, share: you.speed / f.top, throttle: clamp(0.5 + 0.5 * stick.gas, 0, 1), boost: stick.gas > 0.9, blips, shield: f.shield, hull: you.hull / TRAITS.you.hull, rockets: f.rockets,
      target: t && { name: WHO[t.kind].replace('The warship ', ''), far: t.pos.distanceTo(you.pos), hull: t.hull / (TRAITS[t.kind].hull * (1 + 0.25 * this.level)) },
      wave: f.wave < 0 ? 'Get ready' : `Wave ${f.wave + 1}`,
    });
  }

  /** After the system itself. */
  render(r: WebGLRenderer, camera: PerspectiveCamera): void {
    const { lens } = this;
    const [q, p] = [lens.quaternion.clone(), lens.position.clone()];
    lens.copy(camera, false);
    lens.quaternion.copy(q);
    lens.position.copy(p);
    lens.near = 0.5;
    lens.far = 1e5;
    lens.updateProjectionMatrix();
    lens.updateMatrixWorld();
    r.clearDepth();
    r.render(this.scene, lens);
    if (this.inside) this.cockpit!.render(r, lens);
    this.sketch(lens);
  }

  get power(): number {
    const f = this.fight;
    return f && f.over !== 'lost' ? clamp(0.1 + 0.3 * (f.you.speed / f.top), 0, 1) : 0;
  }

  // --- what happens ------------------------------------------------------------------------------------

  private hear(what: Noise, at: Vector3, far = 500): void {
    const to = at.clone().sub(this.eye);
    const loud = 1 / (1 + (to.length() / far) ** 2);
    if (loud > 0.04) this.host.noise(what, loud, clamp(to.normalize().dot(new Vector3(1, 0, 0).applyQuaternion(this.head))));
  }
  private burst(at: Vector3, size: number, kind: 0 | 1 | 2, long: number, power = 1, on: Craft | null = null): void {
    const b = this.boom.reduce((a, c) => (c.age / c.long > a.age / a.long ? c : a));
    b.at.copy(at);
    Object.assign(b, { size, kind, long, power, age: 0, seed: Math.random(), on });
  }
  private scrap(at: Vector3, out: Vector3, n: number, fast: number, size: number, hot: number): void {
    const g = this.bits.geometry;
    const [p, v, l] = ['position', 'aVel', 'aLife'].map((k) => g.getAttribute(k) as BufferAttribute);
    const w = new Vector3();
    for (let i = 0; i < n; i++) {
      const k = this.bitAt;
      this.bitAt = (this.bitAt + 1) % MOST.bits;
      w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(fast * (0.15 + Math.random() ** 2)).add(out);
      p.setXYZ(k, at.x, at.y, at.z);
      v.setXYZ(k, w.x, w.y, w.z);
      l.setXYZW(k, this.now, 0.5 + 1.8 * Math.random(), size * (0.25 + Math.random() ** 3 * 1.5), hot * (0.6 + 0.8 * Math.random()));
    }
    for (const a of [p, v, l]) a.needsUpdate = true;
  }

  private tell(e: Happening, share: number): void {
    const f = this.fight!;
    const many = 0.35 + 0.65 * share;
    if (e.type === 'shot') {
      if (e.rocket) this.host.noise('rocket', 0.8, 0);
      else if (e.by === f.you) this.host.noise('shot', 0.5, e.by.burst ? 0.25 : -0.25);
      else this.hear('foe', e.at, 220);
    } else if (e.type === 'spark') {
      const you = e.on === f.you;
      if (e.rocket) {
        this.burst(e.at, 26, 0, 1.1);
        this.burst(e.at, 42, 1, 0.7, 0.8);
        this.scrap(e.at, new Vector3(), 50 * many, 90, 1.1, 1.3);
        this.hear('burst', e.at);
      } else if (!you || f.shield <= 0) {
        this.burst(e.at, e.on?.kind === 'anvil' ? 7 : 4.5, 0, 0.35, 0.8);
        this.scrap(e.at, e.on ? f.velocity(e.on) : new Vector3(), 9 * many, 55, 0.6, 1.3);
      }
      if (you) {
        this.shake = Math.min(3, this.shake + 1.1);
        if (this.inside) this.cockpit!.hit(f.shield > 0, f.you.hull / TRAITS.you.hull);
        else if (f.shield > 0) this.burst(f.you.pos, 8, 2, 0.45, 0.75, f.you);
        this.host.noise(f.shield > 0 ? 'shield' : 'hit', 0.9, 0);
      } else if (!e.rocket) this.hear('hit', e.at, 260);
    } else if (e.type === 'gone') {
      const c = e.craft;
      if (c.kind === 'anvil') {
        this.dying.push({ craft: c, left: 5.2, next: 0 });
        return;
      }
      const vel = f.velocity(c).multiplyScalar(0.4);
      this.burst(c.pos, 34, 0, 1.7);
      this.burst(c.pos, 60, 1, 0.9, 0.9);
      this.scrap(c.pos, vel, 150 * many, 75, 1.9, 1.5);
      this.hear('burst', c.pos, 900);
      this.shake = Math.min(3, this.shake + 2.5 / (1 + c.pos.distanceTo(this.eye) / 120));
    } else if (e.type === 'wave') {
      this.host.hint(`${e.n ? `Wave ${e.n + 1}: ` : 'Here they come: '}${roll(e.n, this.level)}.`);
      this.host.noise('alarm', 0.5, 0);
    } else this.ending = e.type === 'won' ? 5.6 : 2;
  }

  /** The warship breaks up from end to end, and then all at once. */
  private sink(d: { craft: Craft; left: number; next: number }, dt: number, i: number): void {
    const { craft: c } = d;
    d.left -= dt;
    d.next -= dt;
    c.pos.addScaledVector(ahead(c.q), 8 * dt).y -= 5 * dt;
    c.q.multiply(new Quaternion().setFromAxisAngle(new Vector3(0.3, 0, 1).normalize(), 0.035 * dt));
    if (d.next <= 0) {
      d.next = 0.07 + 0.2 * Math.random() * Math.min(1, d.left / 3);
      const [x, y, z, r] = ANVIL_BALLS[Math.floor(Math.random() * ANVIL_BALLS.length)];
      const at = new Vector3(x, y, z).add(new Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(r * 0.8)).applyQuaternion(c.q).add(c.pos);
      this.burst(at, 24 + 34 * Math.random(), 0, 1.3);
      this.scrap(at, new Vector3(), 24, 60, 2.4, 1.5);
      this.hear('burst', at, 700);
    }
    if (d.left > 0) return;
    this.dying.splice(i, 1);
    for (const z of [-130, -40, 50, 140]) this.burst(new Vector3(0, 0, z).applyQuaternion(c.q).add(c.pos), 150 + 50 * Math.random(), 0, 3.4, 1.5);
    this.burst(c.pos, 520, 1, 2.6, 1.2);
    this.burst(c.pos, 330, 1, 1.8, 1);
    for (const z of [-120, 0, 120]) this.scrap(new Vector3(0, 0, z).applyQuaternion(c.q).add(c.pos), new Vector3(), 330, 190, 7, 1.7);
    this.shake = 3;
    this.host.noise('boom', 1, 0);
  }

  // --- what it looks like ------------------------------------------------------------------------------

  private thread(a: Vector3, b: Vector3, c: readonly number[], power: number, wide: number, taper = 0): void {
    if (this.thN >= MOST.thread) return;
    const { from, to, tint, shape } = this.th;
    const i = this.thN++;
    from.setXYZ(i, a.x, a.y, a.z);
    to.setXYZ(i, b.x, b.y, b.z);
    tint.setXYZW(i, c[0], c[1], c[2], power);
    shape.setXY(i, wide, taper);
  }

  private dress(dt: number, stick: Stick): void {
    const f = this.fight!;
    for (const c of this.crowds.values()) c.n = 0;
    this.thN = 0;
    const m = new Matrix4();
    const q = new Quaternion();
    const s = new Vector3();
    const show = (c: Craft, going: boolean): void => {
      if (c === f.you && this.inside) return;
      const crowd = this.crowdOf(c);
      if (crowd.n >= MOST.craft) return;
      const k = crowd.look.scale;
      const big = c.kind === 'anvil';
      q.copy(c.q);
      if (!big) q.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -c.lean * 0.85));
      if (c === f.you) q.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), stick.y * 0.12));
      const i = crowd.n++;
      crowd.mesh.setMatrixAt(i, m.compose(c.pos, q, s.setScalar(k)));
      const gas = going ? 0 : big ? 0.8 : clamp((c.speed / TRAITS[c.kind].speed) * 0.62, 0.1, 1.2);
      crowd.state.setXYZW(i, gas, Math.max(0, 1 - (f.now - c.hit) / 0.12) * (big ? 0.06 : 0.8), c.kind === 'ace' ? 1 : 0, c.seed);
      if (gas <= 0) return;
      for (const [x, y, z, r] of crowd.look.engines) {
        const a = new Vector3(x, y, z).multiplyScalar(k).applyQuaternion(q).add(c.pos);
        const long = r * k * (big ? 7 : 5 + 15 * gas) * (0.94 + 0.06 * Math.sin(this.now * 61 + i));
        this.thread(a, new Vector3(0, 0, long).applyQuaternion(q).add(a), crowd.look.fire, 0.55 + 0.5 * gas, r * k * 1.15, 1);
      }
    };
    for (const c of f.crafts) show(c, false);
    for (const d of this.dying) show(d.craft, true);
    for (const c of this.crowds.values()) {
      c.mesh.count = c.n;
      c.mesh.visible = c.n > 0;
      c.mesh.instanceMatrix.needsUpdate = c.state.needsUpdate = true;
    }
    // --- shots ---
    const mine = this.ship.fire;
    const tail = new Vector3();
    for (const b of f.bolts) {
      if (!b.on) continue;
      const dir = tail.copy(b.vel).normalize();
      if (b.rocket) {
        this.thread(b.pos, b.pos.clone().addScaledVector(dir, -16), [1, 0.75, 0.4], 1.2, 0.75, 1);
        this.scrap(b.pos, dir.clone().multiplyScalar(-30), Math.ceil(dt * 90), 8, 0.9, 0.8);
      } else this.thread(b.pos, b.pos.clone().addScaledVector(dir, -32), b.team === 'them' ? [1, 0.16, 0.05] : b.by === f.you.id ? mine.map((v) => 0.15 + v) : [0.3, 0.85, 1], 1.5, 0.42);
    }
    // --- dust, so that you see how fast you go ---
    const vel = f.over === 'lost' ? tail.set(0, 0, 0) : f.velocity(f.you, tail);
    const a = new Vector3();
    const wrap = (v: number, e: number): number => v - Math.floor((v - e) / BOX + 0.5) * BOX;
    for (const d of this.dust) {
      a.set(wrap(d.x, this.eye.x), wrap(d.y, this.eye.y), wrap(d.z, this.eye.z));
      const far = a.distanceTo(this.eye) / (BOX / 2);
      if (far < 0.05 || far > 1) continue;
      this.thread(a, a.clone().addScaledVector(vel, 0.022), [0.62, 0.7, 0.85], 0.34 * (1 - far) * Math.min(1, far * 5), 0.07);
    }
    (this.threads.geometry as InstancedBufferGeometry).instanceCount = this.thN;
    for (const t of Object.values(this.th)) {
      t.clearUpdateRanges();
      t.addUpdateRange(0, this.thN * t.itemSize);
      t.needsUpdate = true;
    }
    // --- bursts ---
    this.boom.forEach((b, i) => {
      b.age += dt;
      const t = b.age / b.long;
      if (b.on) b.at.copy(b.on.pos);
      this.place.setXYZW(i, b.at.x, b.at.y, b.at.z, b.size);
      this.kind.setXYZW(i, Math.min(1, t), b.kind, b.seed, t < 1 ? b.power : 0);
    });
    this.place.needsUpdate = this.kind.needsUpdate = true;
    // --- rocks ---
    const n = this.rocks.map(() => 0);
    f.rocks.forEach((r, i) => {
      const spin = r.turn.length();
      this.turns[i].premultiply(q.setFromAxisAngle(s.copy(r.turn).divideScalar(Math.max(spin, 1e-6)), spin * dt));
      const k = i % this.rocks.length;
      this.rocks[k].setMatrixAt(n[k]++, m.compose(r.pos, this.turns[i], s.setScalar(r.size)));
    });
    this.rocks.forEach((r, k) => {
      r.count = n[k];
      r.instanceMatrix.needsUpdate = true;
    });
  }

  private put(e: HTMLElement, text: string): void {
    if (e.textContent !== text) e.textContent = text;
  }
  private write(dt: number, stick: Stick): void {
    const f = this.fight!;
    const big = f.crafts.find((c) => c.kind === 'anvil');
    this.put(this.word, this.idle ? 'Waiting for you' : f.wave < 0 ? 'Get ready' : f.over === 'won' ? 'They are beaten' : `Wave ${f.wave + 1} of ${WAVES.length}`);
    this.put(this.rest, this.idle ? 'Press anywhere to go on' : f.wave < 0 ? 'They are on their way' : f.over ? '' : f.left ? `${f.left} ${f.left === 1 ? 'enemy' : 'enemies'} left` : 'All clear. More are coming');
    (this.foeBar.parentElement as HTMLElement).hidden = !big;
    if (big) this.foeBar.style.transform = `scaleX(${(big.hull / (TRAITS.anvil.hull * (1 + 0.25 * this.level))).toFixed(3)})`;
    this.bars.shield.style.transform = `scaleX(${f.shield.toFixed(3)})`;
    this.bars.hull.style.transform = `scaleX(${(f.you.hull / TRAITS.you.hull).toFixed(3)})`;
    this.ui.toggleAttribute('data-low', f.you.hull < 35);
    this.put(this.load, `${f.rockets} ${f.rockets === 1 ? 'rocket' : 'rockets'}`);
    this.put(this.rocketBtn, f.rockets ? `Rocket ${f.rockets}` : 'No rockets');
    void stick;
    if (this.ending > 0) {
      this.ending -= dt;
      if (this.ending <= 0) this.finish();
    }
  }

  private finish(): void {
    const f = this.fight!;
    const won = f.over === 'won';
    const again = el('button', 'primary', won ? 'Fight again, harder' : 'Try again');
    again.addEventListener('click', () => this.begin(won ? this.level + 1 : this.level));
    const out = el('button', '', 'Leave the battle');
    out.addEventListener('click', () => this.host.leave());
    const row = el('div', 'actions');
    row.append(again, out);
    const shot = `${f.kills} ${f.kills === 1 ? 'ship' : 'ships'}`;
    this.card.replaceChildren(
      el('h2', '', won ? 'You won the battle' : 'Your ship was shot down'),
      el('p', '', won ? `You shot down ${shot} yourself in ${clock(f.now)}, with ${Math.ceil(f.you.hull)}% of your hull left.` : `You shot down ${shot} and got to wave ${f.wave + 1} of ${WAVES.length}.`),
      row,
    );
    this.card.hidden = false;
    again.focus({ preventScroll: true });
    this.onBlur();
  }

  /** The marks over the picture: who is where, and where to aim. */
  private sketch(lens: PerspectiveCamera): void {
    const f = this.fight!;
    const [w, h] = [innerWidth, innerHeight];
    const k = Math.min(2, devicePixelRatio || 1);
    const { pen, glass } = this;
    if (glass.width !== Math.round(w * k) || glass.height !== Math.round(h * k)) Object.assign(glass, { width: Math.round(w * k), height: Math.round(h * k) });
    pen.setTransform(k, 0, 0, k, 0, 0);
    pen.clearRect(0, 0, w, h);
    if (f.over) return;
    const v = new Vector3();
    const on = (p: Vector3): { x: number; y: number; front: boolean } => {
      v.copy(p).applyMatrix4(lens.matrixWorldInverse);
      const front = v.z < -0.5;
      if (!front) v.z = -Math.max(0.5, Math.abs(v.z));
      v.applyMatrix4(lens.projectionMatrix);
      return { x: (v.x * 0.5 + 0.5) * w, y: (0.5 - v.y * 0.5) * h, front };
    };
    const perM = h / 2 / Math.tan((lens.fov * Math.PI) / 360);
    pen.lineCap = 'round';
    pen.font = '12px "Atkinson Hyperlegible Next", sans-serif';
    pen.textAlign = 'center';
    for (const c of f.crafts) {
      if (c === f.you) continue;
      const p = on(c.pos);
      const far = c.pos.distanceTo(this.eye);
      const them = c.team === 'them';
      const colour = them ? '255, 138, 104' : '140, 215, 255';
      const m = 26;
      if (!p.front || p.x < m || p.x > w - m || p.y < m || p.y > h - m) {
        if (!them) continue;
        // an arrow at the edge of an oval
        const a = Math.atan2(p.y - h / 2, p.x - w / 2);
        const [ax, ay] = [w / 2 + Math.cos(a) * (w / 2 - 46), h / 2 + Math.sin(a) * (h / 2 - 40)];
        pen.save();
        pen.translate(ax, ay);
        pen.rotate(a);
        pen.fillStyle = `rgba(${colour}, ${far < 500 ? 0.95 : 0.55})`;
        pen.beginPath();
        pen.moveTo(9, 0);
        pen.lineTo(-5, -7);
        pen.lineTo(-2, 0);
        pen.lineTo(-5, 7);
        pen.fill();
        pen.restore();
        continue;
      }
      if (!them) {
        pen.fillStyle = `rgba(${colour}, 0.7)`;
        pen.beginPath();
        pen.moveTo(p.x, p.y - 15);
        pen.lineTo(p.x - 4, p.y - 21);
        pen.lineTo(p.x + 4, p.y - 21);
        pen.fill();
        continue;
      }
      const mine = c === f.locked;
      const r = c.kind === 'anvil' ? 0 : Math.max(11, Math.min(70, (perM * TRAITS[c.kind].size * 0.95) / far));
      pen.strokeStyle = `rgba(${colour}, ${mine ? 0.95 : 0.5})`;
      pen.lineWidth = mine ? 2 : 1.3;
      if (r) {
        // four corners
        pen.beginPath();
        for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          pen.moveTo(p.x + sx * r, p.y + sy * r * 0.55);
          pen.lineTo(p.x + sx * r, p.y + sy * r);
          pen.lineTo(p.x + sx * r * 0.55, p.y + sy * r);
        }
        pen.stroke();
      }
      if (!mine) continue;
      pen.fillStyle = 'rgba(255, 214, 200, 0.95)';
      pen.fillText(`${WHO[c.kind].replace('The warship ', '')}, ${far < 1000 ? `${Math.round(far / 10) * 10} m` : `${(far / 1000).toFixed(1)} km`}`, p.x, p.y + (r || 30) + 16);
      if (r) {
        pen.fillStyle = 'rgba(255, 138, 104, 0.9)';
        pen.fillRect(p.x - 16, p.y + r + 21, 32 * clamp(c.hull / (TRAITS[c.kind].hull * (1 + 0.25 * this.level)), 0, 1), 2.5);
      }
      if (far > 1300 || c.kind === 'anvil') continue;
      // where your shots would meet it
      const a = on(lead(f.you.pos, c.pos, f.velocity(c).sub(f.velocity(f.you))));
      if (!a.front) continue;
      pen.strokeStyle = 'rgba(255, 240, 230, 0.95)';
      pen.lineWidth = 1.8;
      pen.beginPath();
      pen.arc(a.x, a.y, 6, 0, 7);
      pen.stroke();
      pen.globalAlpha = 0.35;
      pen.beginPath();
      pen.moveTo(p.x, p.y);
      pen.lineTo(a.x, a.y);
      pen.stroke();
      pen.globalAlpha = 1;
    }
    // where you point
    const c = on(f.you.pos.clone().addScaledVector(ahead(f.you.q), 900));
    pen.strokeStyle = 'rgba(241, 239, 234, 0.9)';
    pen.lineWidth = 1.8;
    for (const s of [0, Math.PI]) {
      pen.beginPath();
      pen.arc(c.x, c.y, 15, s - 0.7, s + 0.7);
      pen.stroke();
    }
    pen.fillStyle = 'rgba(241, 239, 234, 0.95)';
    pen.beginPath();
    pen.arc(c.x, c.y, 1.8, 0, 7);
    pen.fill();
    if (this.mouse.here && !this.coarse) {
      const r = 0.44 * Math.min(w, h);
      pen.fillStyle = 'rgba(241, 239, 234, 0.55)';
      pen.beginPath();
      pen.arc(w / 2 + this.mouse.x * r, h / 2 + this.mouse.y * r, 3.5, 0, 7);
      pen.fill();
    }
  }

  /** How big a metre and a pixel are, once the size of the picture is known. */
  fit(pixels: number): void {
    ((this.threads.material as ShaderMaterial).uniforms.uPx as IUniform<number>).value = 1 / pixels;
    ((this.bits.material as ShaderMaterial).uniforms.uScale as IUniform<number>).value = pixels;
  }
}

/** Corners that lie in the same place share one normal: a rock without edges between its triangles. */
function mergeNormals(g: BufferGeometry): BufferGeometry {
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  const [p, n] = [g.getAttribute('position'), g.getAttribute('normal')];
  const sum = new Map<string, Vector3>();
  const key = (i: number): string => `${Math.round(p.getX(i) * 2000)},${Math.round(p.getY(i) * 2000)},${Math.round(p.getZ(i) * 2000)}`;
  for (let i = 0; i < p.count; i++) {
    const k = key(i);
    const v = sum.get(k) ?? new Vector3();
    sum.set(k, v.add(new Vector3(n.getX(i), n.getY(i), n.getZ(i))));
  }
  for (let i = 0; i < p.count; i++) {
    const v = sum.get(key(i))!.clone().normalize();
    (n as BufferAttribute).setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}
