import { Matrix4, Quaternion, Vector3, type PerspectiveCamera } from 'three';
import { earthTurn, sunAt } from '../data/satellites';
import { el } from '../ui/plain';
import type { PlanetObject } from './planetMaterial';

/** Slider 0 to 100 → times faster than life. */
export const orbitSpeed = (v: number): number => 10 ** (v / 25);
export const orbitSpeedText = (x: number): string => (x < 1.05 ? 'Real time' : x < 60 ? `${Math.round(x)} times faster` : x < 3600 ? `${Math.round(x / 60)} min / s` : `${Number((x / 3600).toPrecision(2))} hours / s`);

/** How the sky's axes lie in a view where the Sun stands toward `toStar`. `sun`: toward it in the sky's axes. */
export function sunFrame(toStar: Vector3, sun: Vector3, out: Quaternion): Quaternion {
  const basis = (d: Vector3): Matrix4 => {
    const side = new Vector3().crossVectors(new Vector3(0, 1, 0), d).normalize();
    return new Matrix4().makeBasis(d.clone().normalize(), side, new Vector3().crossVectors(d, side).normalize());
  };
  return out.setFromRotationMatrix(basis(toStar).multiply(basis(sun).transpose()));
}

/** The time over the Earth, and the Earth turned as it is at that time. What circles it and what flies over it go by the same one. */
export class EarthClock {
  ms = Date.now();
  speed = 1;
  /** how the sky's axes lie in the view */
  readonly frameQ = new Quaternion();
  /** toward the Sun, in the sky's axes */
  readonly sun = new Vector3();
  private readonly line = el('p', 'orbit-clock');
  private readonly slider = document.createElement('input');
  private readonly speedOut = el('span', 'speed');

  constructor(private readonly earth: PlanetObject, private readonly toStar: Vector3) {
    this.slider.type = 'range';
    this.slider.min = '0';
    this.slider.max = '100';
    this.slider.addEventListener('input', () => this.setSpeed(Number(this.slider.value)));
    this.setSpeed(44);
    this.turn();
  }

  setSpeed(v: number): void {
    this.slider.value = String(v);
    this.speed = orbitSpeed(v);
    this.speedOut.textContent = orbitSpeedText(this.speed);
  }

  /** Hold the Earth as it stands at this moment, turned as a whole so that the Sun stays where the view has it. */
  private turn(): void {
    this.sun.set(...sunAt(this.ms));
    sunFrame(this.toStar, this.sun, this.frameQ);
    this.earth.hold(this.frameQ, earthTurn(this.ms));
  }

  step(dt: number): void {
    this.ms += dt * 1000 * this.speed;
    this.turn();
    this.line.textContent = new Date(this.ms).toLocaleString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  /** What time it is, and how fast it goes. */
  controls(): HTMLElement[] {
    const time = el('label', 'time');
    time.append(el('span', '', 'Speed'), this.slider, this.speedOut);
    const now = el('button', '', 'Right now');
    now.addEventListener('click', () => {
      this.ms = Date.now();
      this.setSpeed(0);
    });
    const actions = el('div', 'actions');
    actions.append(now);
    return [this.line, time, actions];
  }
}

/** Is the way from the eye to this point free of the globe (radius 1, in the middle)? */
export function beforeGlobe(v: Vector3, eye: Vector3): boolean {
  const d = v.clone().sub(eye);
  const t = -eye.dot(d) / d.lengthSq();
  return !(t > 0 && t < 1 && d.multiplyScalar(t).add(eye).lengthSq() < 1);
}

/** Put a name, and a ring if there is one, at a place on the globe; null hides them. */
export function markAt(v: Vector3 | null, camera: PerspectiveCamera, size: { x: number; y: number }, text: string, label: HTMLElement, ring: HTMLElement | null): void {
  let seen = !!v && beforeGlobe(v, camera.position);
  if (seen) seen = v!.project(camera).z < 1;
  label.hidden = !seen;
  if (ring) ring.hidden = !seen;
  if (!seen) return;
  const [x, y] = [(v!.x * 0.5 + 0.5) * size.x, (-v!.y * 0.5 + 0.5) * size.y];
  if (label.textContent !== text) label.textContent = text;
  label.style.transform = `translate(${x + 13}px, ${y - 10}px)`;
  label.dataset.x = `${x}`;
  label.dataset.y = `${y}`;
  if (!ring) return;
  ring.style.width = ring.style.height = '18px';
  ring.style.transform = `translate(${x - 9}px, ${y - 9}px)`;
}
