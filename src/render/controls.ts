import { Vector3, type PerspectiveCamera } from 'three';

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

  private readonly keys = new Set<string>();
  private flight: Flight | null = null;
  private dragging = false;
  private lastX = 0;
  private lastY = 0;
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
    dom.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    this.apply();
  }

  /** Points the camera from `distance` away so that it looks along `dir` (world space) at `focus`. */
  setView(focus: Vector3, distance: number, dir: Vector3): void {
    this.cancelFlight();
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
    }
    this.apply();
  }

  dispose(): void {
    this.dom.removeEventListener('pointerdown', this.onDown);
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    this.dom.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
  }

  private freeFly(dt: number): void {
    const speed = this.distance * 1.5 * (this.keys.has('shift') ? 5 : 1) * Math.min(dt, 0.1);
    this.camera.getWorldDirection(this.fwd);
    this.right.crossVectors(this.fwd, this.camera.up).normalize();
    const move = this.tmp.set(0, 0, 0);
    if (this.keys.has('w')) move.add(this.fwd);
    if (this.keys.has('s')) move.sub(this.fwd);
    if (this.keys.has('d')) move.add(this.right);
    if (this.keys.has('a')) move.sub(this.right);
    if (this.keys.has('e')) move.add(this.camera.up);
    if (this.keys.has('q')) move.sub(this.camera.up);
    if (move.lengthSq() > 0) this.focus.addScaledVector(move.normalize(), speed);
  }

  private apply(): void {
    const cp = Math.cos(this.pitch);
    this.camera.position
      .set(cp * Math.sin(this.yaw), Math.sin(this.pitch), cp * Math.cos(this.yaw))
      .multiplyScalar(this.distance)
      .add(this.focus);
    this.camera.lookAt(this.focus);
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
    if (e.button !== 0) return;
    this.dragging = true;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
  };

  private readonly onMove = (e: PointerEvent): void => {
    if (!this.dragging) return;
    this.yaw -= (e.clientX - this.lastX) * 0.005;
    this.pitch += (e.clientY - this.lastY) * 0.005;
    this.clampPitch();
    this.lastX = e.clientX;
    this.lastY = e.clientY;
  };

  private readonly onUp = (): void => {
    this.dragging = false;
  };

  private readonly onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.cancelFlight();
    const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
    this.distance = clampDist(this.distance * Math.exp(Math.max(-1, Math.min(1, dy * 0.0015))));
  };

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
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
