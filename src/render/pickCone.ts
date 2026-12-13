import type { Ray } from 'three';

/** Picks one star inside a cone around a ray, only among stars the star shader draws visibly:
 *  apparent magnitude (seen from the ray origin, the camera) <= the layer's magLimit — the same
 *  m = M + 5 log10(d / 10 pc) and limit as in starMaterial. Prefers the brightest apparent magnitude,
 *  then the smallest angle off the ray. */
export class ConePick {
  readonly ox: number;
  readonly oy: number;
  readonly oz: number;
  readonly dx: number;
  readonly dy: number;
  readonly dz: number;
  /** tan^2 of the cone half-angle */
  readonly tan2: number;
  private readonly tan: number;
  /** apparent magnitude and tan^2(angle) of the best star so far */
  bestMag = Infinity;
  bestA2 = Infinity;

  constructor(ray: Ray, maxAngle: number) {
    this.ox = ray.origin.x;
    this.oy = ray.origin.y;
    this.oz = ray.origin.z;
    this.dx = ray.direction.x;
    this.dy = ray.direction.y;
    this.dz = ray.direction.z;
    this.tan = Math.tan(maxAngle);
    this.tan2 = this.tan * this.tan;
  }

  get found(): boolean {
    return this.bestMag < Infinity;
  }

  /** False when no point of the sphere can be inside the cone (skip that node/chunk). */
  mayHit(cx: number, cy: number, cz: number, radius: number): boolean {
    const x = cx - this.ox;
    const y = cy - this.oy;
    const z = cz - this.oz;
    const along = x * this.dx + y * this.dy + z * this.dz;
    if (along + radius <= 0) return false;
    const perp = Math.sqrt(Math.max(0, x * x + y * y + z * z - along * along));
    return perp - radius < (along + radius) * this.tan;
  }

  /** Consider a star at (x,y,z) of absolute magnitude absMag; true if it became the best pick. */
  offer(x: number, y: number, z: number, absMag: number, magLimit: number): boolean {
    const px = x - this.ox;
    const py = y - this.oy;
    const pz = z - this.oz;
    const along = px * this.dx + py * this.dy + pz * this.dz;
    if (!(along > 0)) return false;
    const d2 = px * px + py * py + pz * pz;
    const a2 = Math.max(0, d2 - along * along) / (along * along);
    if (!(a2 < this.tan2)) return false;
    const m = absMag + 2.5 * Math.log10(Math.max(d2, 1e-24)) - 5; // = M + 5 log10(d / 10)
    if (!(m <= magLimit)) return false;
    if (m < this.bestMag || (m === this.bestMag && a2 < this.bestA2)) {
      this.bestMag = m;
      this.bestA2 = a2;
      return true;
    }
    return false;
  }
}
