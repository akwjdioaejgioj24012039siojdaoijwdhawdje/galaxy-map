import { Quaternion, Vector3, type PerspectiveCamera } from 'three';

export const MIN_DISTANCE = 0.0001; // pc (~20 AU)
export const MAX_DISTANCE = 1.6e10; // pc: past the farthest quasar

const clampDist = (d: number, least = MIN_DISTANCE): number => Math.min(MAX_DISTANCE, Math.max(least, d));
const easeInOutCubic = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** Focus and orbit distance at progress t (0..1) of a flight. Distance is interpolated in log space and
 *  pulled out mid-flight for long hops so the camera "rises" over the map. */
export function flightAt(
  from: Vector3,
  to: Vector3,
  d0: number,
  d1: number,
  t: number,
  out = new Vector3(),
  least = MIN_DISTANCE,
): { focus: Vector3; distance: number } {
  const e = easeInOutCubic(Math.min(1, Math.max(0, t)));
  out.copy(from).lerp(to, e);
  const l0 = Math.log(clampDist(d0, least));
  const l1 = Math.log(clampDist(d1, least));
  const hop = from.distanceTo(to);
  const lPeak = hop > 0 ? Math.log(clampDist(hop * 0.6, least)) : -Infinity;
  const rise = Math.max(0, lPeak - Math.max(l0, l1)) * Math.sin(Math.PI * e);
  return { focus: out, distance: clampDist(Math.exp(l0 + (l1 - l0) * e + rise), least) };
}

/** How strong the jump looks and sounds at progress t (0..1): it builds up, holds, and drops on arrival. */
export function warpAt(t: number): number {
  const up = Math.min(1, Math.max(0, (t - 0.12) / 0.3));
  const down = Math.min(1, Math.max(0, (0.88 - t) / 0.2));
  return up * up * (3 - 2 * up) * down * down * (3 - 2 * down);
}

/** Rolling the view, radians per second. */
const ROLL_RATE = 1.5;

/** Time to turn toward a newly focused star. */
const TURN_MS = 600;

/** Free flight speeds up while a key is held: it doubles every second, up to this many times `minSpeed`. */
const MAX_BOOST = 24;
/** Near the selected star, flight covers this part of the distance to it per second (more as the key is held),
 *  so the star slides away smoothly instead of vanishing in one frame. */
const NEAR_RATE = 0.6;
/** Flight stops this close (pc) to the selected star. */
const NEAREST = 0.01;

/** Zooming glides: this part of what is left is done per second (as an exponent). */
const ZOOM_RATE = 9;
/** Most that can be left to do (in ordinary steps, natural log of the distance): a hard spin of the wheel doesn't run on for long. */
const MAX_PENDING = 1.1;

/** How many ordinary zoom steps one step is worth in open space. Between a star and its neighbours (below about
 *  1 pc) there is nothing to see, so that gap is crossed quickly. */
export function zoomGain(distance: number): number {
  const t = Math.min(1, Math.max(0, Math.log10(distance / 0.5) / Math.log10(20)));
  return 5 - 3.4 * t;
}

const isTextField = (t: EventTarget | null): boolean => {
  const tag = (t as HTMLElement | null)?.tagName;
  return (tag === 'INPUT' && (t as HTMLInputElement).type !== 'range') || tag === 'TEXTAREA' || (t as HTMLElement | null)?.isContentEditable === true;
};

interface Flight {
  from: Vector3;
  to: Vector3;
  d0: number;
  d1: number;
  start: number;
  ms: number;
  /** turning to a new direction on the way: yaw and pitch from, and change */
  turn: { yaw: number; pitch: number; dYaw: number; dPitch: number } | null;
  /** a way to follow: where the eye is and what it looks at, at 0..1 */
  way?: (t: number, eye: Vector3, look: Vector3) => void;
  /** strength of the jump effect (0: an ordinary flight) */
  warp: number;
  resolve: () => void;
}

/** Orbit around a focus point (drag / wheel), WASD+JK free flight, QE to roll, and eased flyTo. */
export class Controls {
  readonly focus = new Vector3();
  distance = 30;
  yaw = 0;
  pitch = 0.3;
  /** how far the view is tilted to the left */
  roll = 0;

  /** The selected star. Zooming in heads for it: it becomes the point the camera orbits. After free flight that
   *  only happens while the star is in view, so that a scroll never swings the camera round. */
  target: Vector3 | null = null;
  /** turning from an old view direction to the new focus */
  private turn: { from: Quaternion; start: number } | null = null;
  /** false: input is ignored (another view has the canvas) */
  enabled = true;
  /** Set for open space (the galaxy); 0 in the small scenes. Slowest free flight, in units per second. Without it, flight close to a focus is as slow as the focus is
   *  near: only the focus moves on screen and the traveller seems to stand still. */
  minSpeed = 0;
  /** 0..1 while jumping to another star */
  warp = 0;
  /** 0..1: how hard the engine is working in free flight */
  drive = 0;
  /** true after free flight: dragging looks around from where you are instead of circling the focus */
  private flying = false;
  /** seconds the movement keys have been held */
  private held = 0;
  private spin = 0;
  /** circles slowly by itself while nothing else moves it, radians per second */
  drift = 0;
  /** the nebula you are in or near: flight is slower there, and goes right through it */
  cloud: { at: Vector3; radius: number } | null = null;
  /** the keys circle the focus and go nearer or farther, instead of flying about */
  circling = false;
  /** a game controller: -1..1 each */
  readonly pad = { x: 0, y: 0, up: 0, roll: 0, lookX: 0, lookY: 0, zoom: 0, boost: false };
  /** told of every zoom by wheel, fingers or controller: the factor (< 1: closer) and where on screen */
  onZoom: ((factor: number, x: number, y: number) => void) | null = null;
  /** what is still to be zoomed, in ordinary steps, as the natural log of the distance; below 0: closer */
  pending = 0;
  /** where on screen the last zoom was */
  private readonly zoomAt = { x: 0, y: 0 };
  /** zooming in stops here for now, e.g. while what comes next is being made ready */
  floor = 0;
  /** the closest it can come at all */
  least = MIN_DISTANCE;
  /** in the small scenes: how many ordinary zoom steps one step is worth at this distance */
  gain: ((distance: number) => number) | null = null;
  /** when the view was last turned by hand */
  turnedAt = -Infinity;
  private readonly keys = new Set<string>();
  private flight: Flight | null = null;
  /** Pointers currently down (id -> last position): one drags the view, two pinch-zoom. */
  private readonly pointers = new Map<number, { x: number; y: number }>();
  /** fingers that rest on a button or panel: together with one on the view they still pinch */
  private readonly strays = new Map<number, { x: number; y: number }>();
  private pinchDist = 0;
  private readonly tmp = new Vector3();
  private readonly fwd = new Vector3();
  private readonly right = new Vector3();
  private readonly up = new Vector3();

  constructor(
    private readonly camera: PerspectiveCamera,
    private readonly dom: HTMLElement,
  ) {
    dom.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointerdown', this.onStray, true);
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('pointercancel', this.onUp);
    dom.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    this.apply();
  }

  /** Points the camera from `distance` away so that it looks along `dir` (world space) at `focus`. */
  setView(focus: Vector3, distance: number, dir: Vector3): void {
    this.cancelFlight();
    this.turn = null;
    this.pending = 0;
    this.roll = 0;
    this.flying = false;
    this.focus.copy(focus);
    this.distance = clampDist(distance, this.least);
    const d = this.tmp.copy(dir).normalize().negate(); // camera offset from focus
    this.pitch = Math.asin(Math.max(-1, Math.min(1, d.y)));
    this.yaw = Math.atan2(d.x, d.z);
    this.clampPitch();
    this.apply();
  }

  /** Carry on from another camera's controls: the same direction, the zoom that is under way, the fingers that are down. */
  takeOver(o: Controls, focus: Vector3, distance: number): void {
    this.cancelFlight();
    this.turn = null;
    this.flying = false;
    this.focus.copy(focus);
    this.distance = clampDist(distance, this.least);
    Object.assign(this, { yaw: o.yaw, pitch: o.pitch, roll: o.roll, pending: o.pending, turnedAt: o.turnedAt, pinchDist: o.pinchDist });
    Object.assign(this.zoomAt, o.zoomAt);
    this.pointers.clear();
    for (const [id, p] of o.pointers) this.pointers.set(id, { ...p });
    o.pointers.clear();
    o.pending = 0;
    this.apply();
  }

  /** Move the view along with something. */
  shift(by: Vector3): void {
    this.focus.add(by);
    this.flight?.from.add(by);
    this.flight?.to.add(by);
    this.apply();
  }

  /** From how the view stands now to looking in direction `dir`. */
  private turnTo(dir: Vector3): Flight['turn'] {
    const d = this.tmp.copy(dir).normalize().negate();
    const dYaw = Math.atan2(d.x, d.z) - this.yaw;
    return { yaw: this.yaw, pitch: this.pitch, dYaw: Math.atan2(Math.sin(dYaw), Math.cos(dYaw)), dPitch: Math.asin(Math.max(-1, Math.min(1, d.y))) - this.pitch };
  }

  /** `dir`: direction to be looking in on arrival (default: as now). */
  flyTo(target: Vector3, distance: number, ms = 2500, dir?: Vector3): Promise<void> {
    this.cancelFlight();
    this.flying = false;
    const turn = dir ? this.turnTo(dir) : null;
    return new Promise((resolve) => {
      this.flight = {
        from: this.focus.clone(),
        to: target.clone(),
        d0: this.distance,
        d1: clampDist(distance, this.least),
        start: performance.now(),
        ms: Math.max(1, ms),
        turn,
        warp: 0,
        resolve,
      };
    });
  }

  /** Along a way of its own, e.g. through a nebula. Resolves to false when it was stopped. */
  follow(way: NonNullable<Flight['way']>, ms: number): Promise<boolean> {
    this.cancelFlight();
    this.turn = null;
    this.flying = false;
    return new Promise((resolve) => {
      const flight: Flight = {
        from: this.focus.clone(), to: this.focus.clone(), d0: 1, d1: 1, start: performance.now(), ms, turn: null, warp: 0, way, resolve: () => resolve(this.arrived === flight),
      };
      this.flight = flight;
    });
  }
  private arrived: Flight | null = null;

  /** A jump: turns to face `target`, then goes there in a straight line, stopping `distance` short of it. */
  /** `dir` as in flyTo. */
  warpTo(target: Vector3, distance: number, dir?: Vector3): Promise<void> {
    const off = this.camera.position.clone().sub(target);
    const far = off.length();
    if (!(far > distance * 4)) return this.flyTo(target, distance, 2500, dir);
    this.cancelFlight();
    this.flying = false;
    this.held = 0;
    this.turn = { from: this.camera.quaternion.clone(), start: performance.now() };
    this.focus.copy(target);
    this.distance = clampDist(far);
    this.pitch = Math.asin(Math.max(-1, Math.min(1, off.y / far)));
    this.yaw = Math.atan2(off.x, off.z);
    this.clampPitch();
    // from a light year or so up to right across the galaxy
    const size = Math.min(1, Math.max(0, Math.log10(far / 0.3) / 4.5));
    return new Promise((resolve) => {
      this.flight = {
        from: target.clone(), to: target.clone(), d0: this.distance, d1: clampDist(distance),
        start: performance.now(), ms: 2600 + 1400 * size, turn: dir ? this.turnTo(dir) : null, warp: 0.55 + 0.45 * size, resolve,
      };
    });
  }

  update(dtSec: number): void {
    const f = this.flight;
    this.usePad(dtSec);
    this.glide(dtSec);
    const roll = this.axis('q', 'e', this.pad.roll);
    this.spin += (roll * ROLL_RATE - this.spin) * (1 - Math.exp(-dtSec * 6));
    this.roll = Math.atan2(Math.sin(this.roll + this.spin * dtSec), Math.cos(this.roll + this.spin * dtSec));
    if (f && !roll) this.roll *= Math.exp(-dtSec * 2.5); // arrive upright
    if (f) {
      const t = (performance.now() - f.start) / f.ms;
      if (f.way) this.goAlong(f.way, Math.min(1, Math.max(0, t)));
      else this.distance = flightAt(f.from, f.to, f.d0, f.d1, t, this.focus, this.least).distance;
      this.warp = f.warp * warpAt(t);
      if (f.turn) {
        const e = easeInOutCubic(Math.min(1, Math.max(0, t)));
        this.yaw = f.turn.yaw + f.turn.dYaw * e;
        this.pitch = f.turn.pitch + f.turn.dPitch * e;
        this.clampPitch();
      }
      if (t >= 1) {
        this.flight = null;
        this.warp = 0;
        this.arrived = f;
        f.resolve();
      }
    } else if (this.keys.size || this.pad.x || this.pad.y || this.pad.up) {
      this.freeFly(dtSec);
    } else {
      this.held = 0;
      if (this.drift && !this.pointers.size) this.yaw += this.drift * Math.min(dtSec, 0.1);
    }
    const working = this.held > 0 ? Math.min(1, 0.35 + 0.1 * this.held + (this.boosting ? 0.3 : 0)) : 0;
    this.drive += (working - this.drive) * (1 - Math.exp(-dtSec * 4));
    this.apply();
  }

  dispose(): void {
    this.dom.removeEventListener('pointerdown', this.onDown);
    window.removeEventListener('pointerdown', this.onStray, true);
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    window.removeEventListener('pointercancel', this.onUp);
    this.dom.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
  }

  private goAlong(way: NonNullable<Flight['way']>, t: number): void {
    const eye = this.right;
    way(t, eye, this.focus);
    const off = eye.sub(this.focus);
    this.distance = clampDist(off.length());
    this.pitch = Math.asin(Math.max(-1, Math.min(1, off.y / this.distance)));
    this.yaw = Math.atan2(off.x, off.z);
    this.clampPitch();
  }

  /** flying ahead with the keys or a stick */
  get heading(): boolean {
    return this.held > 0;
  }

  /** on the way somewhere by itself */
  get travelling(): boolean {
    return !!this.flight;
  }

  private get boosting(): boolean {
    return this.keys.has('shift') || this.pad.boost;
  }

  private axis(plus: string, minus: string, pad: number): number {
    return Math.max(-1, Math.min(1, (this.keys.has(plus) ? 1 : 0) - (this.keys.has(minus) ? 1 : 0) + pad));
  }

  /** Looking round and zooming with a controller. */
  private usePad(dt: number): void {
    const { x, y, up, lookX, lookY, zoom } = this.pad;
    if (!this.enabled) return;
    if ((x || y || up || zoom) && this.flight) this.cancelFlight();
    if ((lookX || lookY) && !this.flight?.warp) this.look(lookX * dt * 1.9, lookY * dt * 1.5);
    if (zoom) {
      this.zoom(Math.exp(-zoom * dt * 1.6), innerWidth / 2, innerHeight / 2);
    }
  }

  /** Swing the view, by radians on screen. */
  private look(dx: number, dy: number): void {
    this.turnedAt = performance.now();
    const [c, s] = [Math.cos(this.roll), Math.sin(this.roll)];
    this.yaw -= dx * c + dy * s;
    this.pitch += dy * c - dx * s;
    this.clampPitch();
    if (this.flying) this.pivotOnCamera();
  }

  private freeFly(dt: number): void {
    if (this.circling) {
      const k = Math.min(dt, 0.1) * (this.boosting ? 2.5 : 1);
      this.distance = clampDist(this.distance * Math.exp(-0.7 * k * this.axis('w', 's', this.pad.y)));
      this.yaw += 0.6 * k * this.axis('d', 'a', this.pad.x);
      this.pitch += 0.6 * k * this.axis('j', 'k', this.pad.up);
      this.clampPitch();
      return;
    }
    this.camera.getWorldDirection(this.fwd);
    this.right.crossVectors(this.fwd, this.up.copy(this.camera.up).applyAxisAngle(this.fwd, -this.roll)).normalize();
    const move = this.tmp.set(0, 0, 0);
    const [ahead, aside, rise] = [this.axis('w', 's', this.pad.y), this.axis('d', 'a', this.pad.x), this.axis('j', 'k', this.pad.up)];
    move.addScaledVector(this.fwd, ahead).addScaledVector(this.right, aside).addScaledVector(this.up, rise);
    // in open space, up or down alone means a climb or dive at 45 degrees
    if (this.minSpeed > 0 && rise && !ahead && !aside) move.addScaledVector(this.fwd, Math.abs(rise));
    if (move.lengthSq() === 0) {
      this.held = 0; // only Shift, or opposite keys
      return;
    }
    const step = Math.min(dt, 0.1);
    const cruise = this.minSpeed * Math.min(MAX_BOOST, 2 ** this.held);
    let speed = Math.max(this.distance * 1.5, cruise);
    let reach = Infinity;
    const share = Math.min(1, move.length()); // a stick pushed only part of the way
    move.normalize();
    const c = this.cloud;
    if (c) {
      // slow enough to see it go by
      const away = this.camera.position.distanceTo(c.at) / c.radius;
      speed = Math.min(speed, c.radius * (0.16 + 0.5 * Math.max(0, away - 1)) * Math.min(3, 1 + 0.4 * this.held));
    }
    if (this.target && this.minSpeed > 0 && !(c && this.target.distanceTo(c.at) < 1e-6 * c.radius)) {
      const toStar = this.fwd.copy(this.target).sub(this.camera.position);
      const near = Math.max(NEAREST, toStar.length());
      speed = Math.min(speed, near * NEAR_RATE * Math.min(6, 1 + this.held));
      const toward = move.dot(toStar.normalize());
      if (toward > 0) {
        reach = near / 2; // never through the star
        if (this.camera.position.distanceTo(this.target) <= NEAREST) move.addScaledVector(toStar, -toward);
      }
    }
    if (this.boosting) speed *= 5;
    speed *= share;
    this.held += step;
    this.flying = this.minSpeed > 0;
    this.focus.addScaledVector(move, Math.min(reach, speed * step));
  }

  /** Moves the focus so that the new view direction starts at the camera's current place. */
  private pivotOnCamera(): void {
    const cp = Math.cos(this.pitch);
    this.focus
      .set(cp * Math.sin(this.yaw), Math.sin(this.pitch), cp * Math.cos(this.yaw))
      .multiplyScalar(-this.distance)
      .add(this.camera.position);
  }

  private apply(): void {
    const cp = Math.cos(this.pitch);
    this.camera.position
      .set(cp * Math.sin(this.yaw), Math.sin(this.pitch), cp * Math.cos(this.yaw))
      .multiplyScalar(this.distance)
      .add(this.focus);
    this.camera.lookAt(this.focus);
    if (this.roll) this.camera.rotateZ(this.roll);
    if (this.turn) {
      const t = (performance.now() - this.turn.start) / TURN_MS;
      if (t >= 1) this.turn = null;
      else this.camera.quaternion.slerpQuaternions(this.turn.from, this.camera.quaternion.clone(), easeInOutCubic(Math.max(0, t)));
    }
  }

  /** Ask for a zoom; the next frames carry it out, so that it glides. */
  private zoom(factor: number, x: number, y: number): void {
    const by = Math.log(factor);
    if (!Number.isFinite(by)) return;
    if (by * this.pending < 0) this.pending = 0; // turning back starts at once
    this.pending = Math.max(-MAX_PENDING, Math.min(MAX_PENDING, this.pending + by));
    Object.assign(this.zoomAt, { x, y });
  }

  /** This frame's part of the zoom. */
  private glide(dt: number): void {
    if (!this.pending) return;
    // a frame that took long doesn't leap
    const part = Math.abs(this.pending) < 0.004 ? 1 : 1 - Math.exp(-Math.min(dt, 0.05) * ZOOM_RATE);
    const by = this.pending * part;
    this.pending -= by;
    const factor = Math.exp(by * (this.minSpeed > 0 ? zoomGain(this.distance) : (this.gain?.(this.distance) ?? 1)));
    this.zoomBy(factor);
    this.onZoom?.(factor, this.zoomAt.x, this.zoomAt.y);
  }

  /** Scale the orbit distance; zooming in with a star selected first makes that star the focus. The camera
   *  stays where it is and turns toward the star. */
  private zoomBy(factor: number): void {
    const t = this.target;
    if (factor < 1 && this.flying && !(t && this.inView(t))) {
      // nothing to head for: move forward, faster than the (possibly tiny) orbit distance allows
      this.camera.getWorldDirection(this.fwd);
      this.focus.addScaledVector(this.fwd, Math.max(this.distance, this.minSpeed) * (1 - factor));
      return;
    }
    if (factor < 1 && t && !t.equals(this.focus)) {
      const off = this.tmp.copy(this.camera.position).sub(t);
      const d = off.length();
      if (d > 0) {
        this.turn = { from: this.camera.quaternion.clone(), start: performance.now() };
        this.focus.copy(t);
        this.flying = false;
        this.distance = clampDist(d, this.least);
        this.pitch = Math.asin(Math.max(-1, Math.min(1, off.y / d)));
        this.yaw = Math.atan2(off.x, off.z);
        this.clampPitch();
      }
    }
    const next = clampDist(this.distance * factor, this.least);
    this.distance = factor < 1 ? Math.max(Math.min(this.floor, this.distance), next) : next;
  }

  /** From the focus to the camera. */
  offset(out: Vector3): Vector3 {
    return out.copy(this.camera.position).sub(this.focus);
  }

  /** Is this point on screen? */
  private inView(p: Vector3): boolean {
    this.camera.updateMatrixWorld();
    const v = this.tmp.copy(p).applyMatrix4(this.camera.matrixWorldInverse);
    if (v.z >= 0) return false;
    v.applyMatrix4(this.camera.projectionMatrix);
    return Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1;
  }

  private clampPitch(): void {
    const lim = Math.PI / 2 - 0.01;
    this.pitch = Math.max(-lim, Math.min(lim, this.pitch));
  }

  /** Stop any flyTo in progress (its promise resolves) and keep the camera where it is. */
  cancelFlight(): void {
    if (this.flight) {
      const { warp, resolve } = this.flight;
      this.flight = null;
      this.warp = 0;
      if (warp && this.minSpeed > 0) {
        // stopped on the way: carry on from here, instead of circling a star that is still far off
        this.distance = Math.min(this.distance, 1);
        this.pivotOnCamera();
        this.flying = true;
      }
      resolve();
    }
  }

  private readonly onDown = (e: PointerEvent): void => {
    if (!this.enabled || e.button !== 0 || this.pointers.size >= 2) return;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const [stray] = this.strays;
    if (stray && this.pointers.size === 1) {
      this.strays.delete(stray[0]);
      this.pointers.set(...stray);
    }
    if (this.pointers.size === 2) {
      this.pinchDist = this.pointerSpread();
      this.cancelFlight();
    }
  };

  private readonly onStray = (e: PointerEvent): void => {
    if (e.pointerType !== 'touch' || e.target === this.dom) return;
    if (this.pointers.size === 1) this.onDown(e);
    else this.strays.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };

  private readonly onMove = (e: PointerEvent): void => {
    const s = this.strays.get(e.pointerId);
    if (s) Object.assign(s, { x: e.clientX, y: e.clientY });
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    if (this.pointers.size === 1 && !this.flight?.warp) {
      this.look((e.clientX - p.x) * 0.005, (e.clientY - p.y) * 0.005);
    }
    p.x = e.clientX;
    p.y = e.clientY;
    if (this.pointers.size === 2) {
      // pinch: finger spread scales the orbit distance (spread x2 -> half as far)
      const d = this.pointerSpread();
      if (this.pinchDist > 0 && d > 0) {
        const [a, b] = [...this.pointers.values()];
        this.zoom(this.pinchDist / d, (a.x + b.x) / 2, (a.y + b.y) / 2);
      }
      this.pinchDist = d;
    }
  };

  private readonly onUp = (e: PointerEvent): void => {
    this.strays.delete(e.pointerId);
    this.pointers.delete(e.pointerId);
    this.pinchDist = 0;
  };

  private pointerSpread(): number {
    const [a, b] = [...this.pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  private readonly onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    if (!this.enabled) return;
    this.cancelFlight();
    const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
    // two fingers on a touchpad arrive as small steps with Ctrl held
    const by = e.ctrlKey ? Math.max(-0.3, Math.min(0.3, dy * 0.01)) : Math.max(-1, Math.min(1, dy * 0.0016));
    this.zoom(Math.exp(by), e.clientX, e.clientY);
  };

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (!this.enabled || isTextField(e.target)) return;
    // Ctrl/Cmd/Alt + key are browser or OS shortcuts (Ctrl+W, Cmd+S, ...), not flight
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if ('wasdqejk'.includes(k) && k.length === 1) {
      if (!'qe'.includes(k)) this.cancelFlight();
      this.keys.add(k);
    }
    if (e.key === 'Shift') this.keys.add('shift');
  };

  private readonly onBlur = (): void => this.keys.clear();

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.key === 'Shift' ? 'shift' : e.key.toLowerCase());
  };
}
