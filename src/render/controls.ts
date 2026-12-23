import { Quaternion, Vector3, type PerspectiveCamera } from 'three';

export const MIN_DISTANCE = 0.0001; // pc (~20 AU)
export const MAX_DISTANCE = 200_000; // pc (200 kpc)

const clampDist = (d: number): number => Math.min(MAX_DISTANCE, Math.max(MIN_DISTANCE, d));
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
): { focus: Vector3; distance: number } {
  const e = easeInOutCubic(Math.min(1, Math.max(0, t)));
  out.copy(from).lerp(to, e);
  const l0 = Math.log(clampDist(d0));
  const l1 = Math.log(clampDist(d1));
  const hop = from.distanceTo(to);
  const lPeak = hop > 0 ? Math.log(clampDist(hop * 0.6)) : -Infinity;
  const rise = Math.max(0, lPeak - Math.max(l0, l1)) * Math.sin(Math.PI * e);
  return { focus: out, distance: clampDist(Math.exp(l0 + (l1 - l0) * e + rise)) };
}

/** Time to turn toward a newly focused star. */
const TURN_MS = 600;

/** Free flight speeds up while a key is held: it doubles every second, up to this many times `minSpeed`. */
const MAX_BOOST = 24;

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
  resolve: () => void;
}

/** Orbit around a focus point (drag / wheel), WASD+QE free flight, and eased flyTo. */
export class Controls {
  readonly focus = new Vector3();
  distance = 30;
  yaw = 0;
  pitch = 0.3;

  /** The selected star. Zooming in heads for it: it becomes the point the camera orbits. */
  target: Vector3 | null = null;
  /** turning from an old view direction to the new focus */
  private turn: { from: Quaternion; start: number } | null = null;
  /** false: input is ignored (another view has the canvas) */
  enabled = true;
  /** Slowest free flight, in units per second. Without it, flight close to a focus is as slow as the focus is
   *  near: only the focus moves on screen and the traveller seems to stand still. */
  minSpeed = 0;
  /** true after free flight: dragging looks around from where you are instead of circling the focus */
  private flying = false;
  /** seconds the movement keys have been held */
  private held = 0;
  private readonly keys = new Set<string>();
  private flight: Flight | null = null;
  /** Pointers currently down (id -> last position): one drags the view, two pinch-zoom. */
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private pinchDist = 0;
  private readonly tmp = new Vector3();
  private readonly fwd = new Vector3();
  private readonly right = new Vector3();

  constructor(
    private readonly camera: PerspectiveCamera,
    private readonly dom: HTMLElement,
  ) {
    dom.addEventListener('pointerdown', this.onDown);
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
    this.flying = false;
    this.focus.copy(focus);
    this.distance = clampDist(distance);
    const d = this.tmp.copy(dir).normalize().negate(); // camera offset from focus
    this.pitch = Math.asin(Math.max(-1, Math.min(1, d.y)));
    this.yaw = Math.atan2(d.x, d.z);
    this.clampPitch();
    this.apply();
  }

  flyTo(target: Vector3, distance: number, ms = 2500): Promise<void> {
    this.cancelFlight();
    this.flying = false;
    return new Promise((resolve) => {
      this.flight = {
        from: this.focus.clone(),
        to: target.clone(),
        d0: this.distance,
        d1: clampDist(distance),
        start: performance.now(),
        ms: Math.max(1, ms),
        resolve,
      };
    });
  }

  update(dtSec: number): void {
    const f = this.flight;
    if (f) {
      const t = (performance.now() - f.start) / f.ms;
      const s = flightAt(f.from, f.to, f.d0, f.d1, t, this.focus);
      this.distance = s.distance;
      if (t >= 1) {
        this.flight = null;
        f.resolve();
      }
    } else if (this.keys.size) {
      this.freeFly(dtSec);
    } else {
      this.held = 0;
    }
    this.apply();
  }

  dispose(): void {
    this.dom.removeEventListener('pointerdown', this.onDown);
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    window.removeEventListener('pointercancel', this.onUp);
    this.dom.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
  }

  private freeFly(dt: number): void {
    this.camera.getWorldDirection(this.fwd);
    this.right.crossVectors(this.fwd, this.camera.up).normalize();
    const move = this.tmp.set(0, 0, 0);
    if (this.keys.has('w')) move.add(this.fwd);
    if (this.keys.has('s')) move.sub(this.fwd);
    if (this.keys.has('d')) move.add(this.right);
    if (this.keys.has('a')) move.sub(this.right);
    if (this.keys.has('e')) move.add(this.camera.up);
    if (this.keys.has('q')) move.sub(this.camera.up);
    if (move.lengthSq() === 0) {
      this.held = 0; // only Shift, or opposite keys
      return;
    }
    const step = Math.min(dt, 0.1);
    const cruise = this.minSpeed * Math.min(MAX_BOOST, 2 ** this.held);
    const speed = Math.max(this.distance * 1.5, cruise) * (this.keys.has('shift') ? 5 : 1);
    this.held += step;
    this.flying = true;
    // flying away from the selected star: later zooms must not pull the view back to it
    if (this.target?.equals(this.focus)) this.target = null;
    this.focus.addScaledVector(move.normalize(), speed * step);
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
    if (this.turn) {
      const t = (performance.now() - this.turn.start) / TURN_MS;
      if (t >= 1) this.turn = null;
      else this.camera.quaternion.slerpQuaternions(this.turn.from, this.camera.quaternion.clone(), easeInOutCubic(Math.max(0, t)));
    }
  }

  /** Scale the orbit distance; zooming in with a star selected first makes that star the focus. The camera
   *  stays where it is and turns toward the star. */
  private zoom(factor: number): void {
    const t = this.target;
    if (factor < 1 && t && !t.equals(this.focus)) {
      const off = this.tmp.copy(this.camera.position).sub(t);
      const d = off.length();
      if (d > 0) {
        this.turn = { from: this.camera.quaternion.clone(), start: performance.now() };
        this.focus.copy(t);
        this.flying = false;
        this.distance = clampDist(d);
        this.pitch = Math.asin(Math.max(-1, Math.min(1, off.y / d)));
        this.yaw = Math.atan2(off.x, off.z);
        this.clampPitch();
      }
    }
    this.distance = clampDist(this.distance * factor);
  }

  private clampPitch(): void {
    const lim = Math.PI / 2 - 0.01;
    this.pitch = Math.max(-lim, Math.min(lim, this.pitch));
  }

  /** Stop any flyTo in progress (its promise resolves) and keep the camera where it is. */
  cancelFlight(): void {
    if (this.flight) {
      this.flight.resolve();
      this.flight = null;
    }
  }

  private readonly onDown = (e: PointerEvent): void => {
    if (!this.enabled || e.button !== 0 || this.pointers.size >= 2) return;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 2) {
      this.pinchDist = this.pointerSpread();
      this.cancelFlight();
    }
  };

  private readonly onMove = (e: PointerEvent): void => {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    if (this.pointers.size === 1) {
      this.yaw -= (e.clientX - p.x) * 0.005;
      this.pitch += (e.clientY - p.y) * 0.005;
      this.clampPitch();
      if (this.flying) this.pivotOnCamera();
    }
    p.x = e.clientX;
    p.y = e.clientY;
    if (this.pointers.size === 2) {
      // pinch: finger spread scales the orbit distance (spread x2 -> half as far)
      const d = this.pointerSpread();
      if (this.pinchDist > 0 && d > 0) this.zoom(this.pinchDist / d);
      this.pinchDist = d;
    }
  };

  private readonly onUp = (e: PointerEvent): void => {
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
    this.zoom(Math.exp(Math.max(-1, Math.min(1, dy * 0.0015))));
  };

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (!this.enabled || isTextField(e.target)) return;
    // Ctrl/Cmd/Alt + key are browser or OS shortcuts (Ctrl+W, Cmd+S, ...), not flight
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if ('wasdqe'.includes(k) && k.length === 1) {
      this.cancelFlight();
      this.keys.add(k);
    }
    if (e.key === 'Shift') this.keys.add('shift');
  };

  private readonly onBlur = (): void => this.keys.clear();

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.key === 'Shift' ? 'shift' : e.key.toLowerCase());
  };
}
