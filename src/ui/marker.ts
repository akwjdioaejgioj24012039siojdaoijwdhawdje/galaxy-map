import { Vector3, type PerspectiveCamera } from 'three';

/** Where a marker goes, in pixels. `edge`: the target is out of view and the marker sits on the border,
 *  with `angle` (rad, 0 = right, clockwise) pointing toward it. */
export interface MarkerPlace {
  x: number;
  y: number;
  edge: boolean;
  angle: number;
}

/** Places a target given in camera space (x right, y up, -z ahead). `tanX`/`tanY`: half field of view. */
export function placeMarker(
  v: { x: number; y: number; z: number },
  tanX: number,
  tanY: number,
  width: number,
  height: number,
  margin = 36,
): MarkerPlace {
  if (v.z < 0) {
    const nx = v.x / (-v.z * tanX);
    const ny = v.y / (-v.z * tanY);
    if (Math.abs(nx) <= 1 && Math.abs(ny) <= 1) {
      return { x: ((nx + 1) / 2) * width, y: ((1 - ny) / 2) * height, edge: false, angle: 0 };
    }
  }
  let dx = v.x;
  let dy = 0 - v.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) dy = 1; // straight behind: point down
  else {
    dx /= len;
    dy /= len;
  }
  const hw = width / 2 - margin;
  const hh = height / 2 - margin;
  const k = Math.min(dx ? hw / Math.abs(dx) : Infinity, dy ? hh / Math.abs(dy) : Infinity);
  return { x: width / 2 + dx * k, y: height / 2 + dy * k, edge: true, angle: Math.atan2(dy, dx) };
}

/** A ring with a name that follows a star on screen. With `edges` it stays visible as an arrow on the
 *  border while the star is out of view. */
export class StarMarker {
  private target: Vector3 | null = null;
  private readonly el = document.createElement('div');
  private readonly name = document.createElement('span');
  private readonly v = new Vector3();

  /** px at the left covered by the sidebar: the arrow on the border stays clear of it */
  inset = 0;
  /** size (pc) of a target that is more than a point: from close by, the ring goes around it */
  radius = 0;

  constructor(
    root: HTMLElement,
    cls: string,
    private readonly edges: boolean,
  ) {
    this.el.className = `marker ${cls}`;
    this.el.hidden = true;
    const ring = document.createElement('i');
    this.name.className = 'marker-name';
    this.el.append(ring, this.name);
    root.append(this.el);
  }

  /** Follow `pos` (scene, pc), or hide with null. */
  set(pos: Vector3 | null, name = ''): void {
    const ok = pos !== null && [pos.x, pos.y, pos.z].every(Number.isFinite);
    this.target = ok ? pos.clone() : null;
    this.name.textContent = name;
    if (!ok) this.el.hidden = true;
    else {
      // restart the "caught it" animation
      this.el.classList.remove('landed');
      void this.el.offsetWidth;
      this.el.classList.add('landed');
    }
  }

  /** The star itself has moved. */
  move(pos: Vector3 | null): void {
    if (pos && this.target) this.target.copy(pos);
  }

  update(camera: PerspectiveCamera, width: number, height: number): void {
    if (!this.target) return;
    const tanY = Math.tan((camera.fov * Math.PI) / 360);
    const p = placeMarker(this.v.copy(this.target).applyMatrix4(camera.matrixWorldInverse), tanY * camera.aspect, tanY, width, height);
    const r = p.edge ? 0 : ((this.radius / camera.position.distanceTo(this.target)) * height) / 2 / tanY;
    const wide = r > 20;
    // around you: nothing left to point at
    this.el.hidden = (p.edge && !this.edges) || r > height * 0.46;
    this.el.classList.toggle('wide', wide);
    if (wide) this.el.style.setProperty('--r', `${r.toFixed(1)}px`);
    this.el.classList.toggle('edge', p.edge);
    this.el.classList.toggle('flip', p.x + 30 + this.name.offsetWidth > width);
    if (p.edge) p.x = Math.max(p.x, this.inset + 14);
    this.el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
    this.el.style.setProperty('--turn', `${p.angle.toFixed(3)}rad`);
  }
}
