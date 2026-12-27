import { Box3, Frustum, Matrix4, Vector3, type PerspectiveCamera } from 'three';

/** Directions around you in which the skyline is measured. */
const WAYS = 128;
const RINGS = 40;
const FIRST = 60; // m; nearer hills are not trusted to hide anything
const GROW = 1.18;
const RHO = Float64Array.from({ length: RINGS }, (_, k) => FIRST * GROW ** k);
const FULL = Math.PI * 2;

/** The land's skyline as seen from one place: how high the ground reaches in every direction, up to each of a row of distances.
 *  What lies lower than that, farther out, is behind a hill. */
export class Skyline {
  private readonly up = new Float32Array(WAYS * RINGS);
  private readonly at = new Vector3(NaN, NaN, NaN);
  private version = -1;

  constructor(private readonly bend: number) {}

  /** `low(x, z)`: the ground as it is drawn, or a little below it. */
  update(eye: Vector3, version: number, low: (x: number, z: number, d: number) => number): boolean {
    if (version === this.version && Math.hypot(eye.x - this.at.x, eye.z - this.at.z) < 3 && Math.abs(eye.y - this.at.y) < 0.6) return false;
    this.version = version;
    this.at.copy(eye);
    for (let w = 0; w < WAYS; w++) {
      const [c, s] = [Math.cos((w / WAYS) * FULL), Math.sin((w / WAYS) * FULL)];
      let top = -Infinity;
      for (let k = 0; k < RINGS; k++) {
        const d = RHO[k];
        const h = low(eye.x + c * d, eye.z + s * d, d);
        // a little is taken off: you move before this is measured again, and there is ground between the places looked at
        top = Math.max(top, (h - 1 - 0.006 * d - eye.y) / d - this.bend * d);
        this.up[w * RINGS + k] = top;
      }
    }
    return true;
  }

  /** Is everything up to height `hi` over the square from x0, z0 behind hills? */
  hides(x0: number, z0: number, size: number, hi: number): boolean {
    const { at } = this;
    const [near, far] = reach(at.x, at.z, x0, z0, size);
    if (near < FIRST * 1.2) return false;
    const k = Math.min(RINGS - 1, Math.floor(Math.log((near * 0.94) / FIRST) / Math.log(GROW)));
    if (k < 0) return false;
    const rise = hi + 1 - at.y;
    const top = rise / (rise > 0 ? near : far) - this.bend * near;
    const mid = Math.atan2(z0 + size / 2 - at.z, x0 + size / 2 - at.x);
    let wide = 0;
    for (let i = 0; i < 4; i++) {
      const a = Math.atan2(z0 + (i >> 1) * size - at.z, x0 + (i & 1) * size - at.x) - mid;
      wide = Math.max(wide, Math.abs(a - Math.round(a / FULL) * FULL));
    }
    wide += 3 / near;
    const [from, to] = [Math.floor(((mid - wide) / FULL) * WAYS), Math.ceil(((mid + wide) / FULL) * WAYS)];
    for (let w = from; w <= to; w++) if (this.up[(((w % WAYS) + WAYS) % WAYS) * RINGS + k] < top) return false;
    return true;
  }
}

/** Nearest and farthest a square on the map comes to a place. */
export function reach(x: number, z: number, x0: number, z0: number, size: number): [number, number] {
  const [ax, az] = [Math.abs(x - x0 - size / 2), Math.abs(z - z0 - size / 2)];
  return [Math.hypot(Math.max(0, ax - size / 2), Math.max(0, az - size / 2)), Math.hypot(ax + size / 2, az + size / 2)];
}

/** What a camera on the ground can see, where the far land drops away with the curve of the world. */
export class Sight {
  private readonly frustum = new Frustum();
  private readonly box = new Box3();
  private readonly m = new Matrix4();
  private readonly eye = new Vector3();
  private bend = 0;
  /** toward the middle of the view on the map, and half its width; `all`: straight up or down is in view */
  private mid = 0;
  private half = Math.PI;
  private all = true;

  look(camera: PerspectiveCamera, eye: Vector3, bend: number): this {
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.eye.copy(eye);
    this.bend = bend;
    const t = Math.tan((camera.fov * Math.PI) / 360);
    const way = new Vector3();
    const e = camera.matrixWorld.elements;
    // the up axis in the camera's own frame
    const [ux, uy, uz] = [Math.abs(e[1]), Math.abs(e[5]), Math.abs(e[9])];
    this.all = uz > 0 && ux <= uz * t * camera.aspect && uy <= uz * t;
    this.mid = Math.atan2(-e[10], -e[8]);
    this.half = 0;
    for (let i = 0; i < 4; i++) {
      way.set((i & 1 ? 1 : -1) * t * camera.aspect, (i & 2 ? 1 : -1) * t, -1).transformDirection(camera.matrixWorld);
      const a = Math.atan2(way.z, way.x) - this.mid;
      this.half = Math.max(this.half, Math.abs(a - Math.round(a / FULL) * FULL));
    }
    return this;
  }

  /** The square of land from x0, z0 with everything on it between two heights. */
  square(x0: number, z0: number, size: number, lo: number, hi: number): boolean {
    const [near, far] = reach(this.eye.x, this.eye.z, x0, z0, size);
    this.box.min.set(x0, lo - this.bend * far * far, z0);
    this.box.max.set(x0 + size, hi - this.bend * near * near, z0 + size);
    return this.frustum.intersectsBox(this.box);
  }

  /** Is a round thing at x, z left or right of the view? `slack` (radians) keeps what a small turn would show. */
  aside(x: number, z: number, r: number, slack = 0): boolean {
    if (this.all) return false;
    const [dx, dz] = [x - this.eye.x, z - this.eye.z];
    const d = Math.hypot(dx, dz);
    if (d <= r) return false;
    const a = Math.atan2(dz, dx) - this.mid;
    return Math.abs(a - Math.round(a / FULL) * FULL) > this.half + slack + Math.asin(r / d);
  }

  /** Changes when the view has turned or moved so far that `aside` with this slack should be asked again. */
  turned(old: { mid: number; half: number; x: number; z: number; all: boolean }, slack: number, moved: number): boolean {
    const a = this.mid - old.mid;
    const by = Math.abs(a - Math.round(a / FULL) * FULL) + Math.abs(this.half - old.half);
    if (!(by > slack || Math.hypot(this.eye.x - old.x, this.eye.z - old.z) > moved || this.all !== old.all)) return false;
    Object.assign(old, { mid: this.mid, half: this.half, x: this.eye.x, z: this.eye.z, all: this.all });
    return true;
  }
}
