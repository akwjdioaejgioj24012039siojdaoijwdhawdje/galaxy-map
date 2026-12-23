import { BufferAttribute, BufferGeometry, Group, LineBasicMaterial, LineSegments, Vector3 } from 'three';
import { starAt } from '../core/time';
import type { DecodedStars } from '../data/decode';
import type { HygNameEntry } from '../data/hyg';

/** A few well-known shapes, as lines from star to star (Hipparcos numbers). */
export const SHAPES: { name: string; lines: number[][] }[] = [
  { name: 'Big Dipper', lines: [[67301, 65378, 62956, 59774, 54061, 53910, 58001, 59774]] },
  { name: 'Cassiopeia', lines: [[746, 3179, 4427, 6686, 8886]] },
  { name: 'Leo', lines: [[57632, 54872, 50583, 49583, 49669, 54879, 57632], [54872, 54879], [50583, 50335, 48455, 47908]] },
  { name: 'Orion', lines: [[27989, 26727, 27366, 24436, 25930, 25336, 26207, 27989, 25336], [26727, 26311, 25930]] },
  { name: 'Southern Cross', lines: [[60718, 61084], [62434, 59747]] },
];

/** The shapes are only right as seen from near the Sun (pc). */
const FADE_FROM = 1;
const FADE_TO = 6;

export class Constellations {
  readonly group = new Group();
  private readonly pairs: number[] = [];
  private readonly shapes = new Map<string, number[]>();
  private readonly now: BufferAttribute;
  private readonly bright = new LineBasicMaterial({ color: 0x9db4d8, transparent: true, depthTest: false, depthWrite: false });
  private readonly faint = this.bright.clone();
  private readonly v = new Vector3();
  shown = false;

  constructor(names: ReadonlyMap<number, HygNameEntry>, private readonly stars: DecodedStars) {
    const wanted = new Set(SHAPES.flatMap((s) => s.lines.flat()));
    const index = new Map<number, number>();
    for (const [i, n] of names) {
      const hip = /(?:^|; )HIP (\d+)/.exec(n.altNames) ?? /^HIP (\d+)$/.exec(n.name);
      if (hip && wanted.has(Number(hip[1]))) index.set(Number(hip[1]), i);
    }
    for (const { name, lines } of SHAPES) {
      const all: number[] = [];
      for (const line of lines) {
        for (let k = 1; k < line.length; k++) {
          const a = index.get(line[k - 1]);
          const b = index.get(line[k]);
          if (a !== undefined && b !== undefined) all.push(a, b);
        }
      }
      this.shapes.set(name, [...new Set(all)]);
      this.pairs.push(...all);
    }
    const today = new Float32Array(this.pairs.flatMap((i) => [...stars.pos.subarray(i * 3, i * 3 + 3)]));
    this.now = new BufferAttribute(today.slice(), 3);
    for (const [at, material] of [[new BufferAttribute(today, 3), this.faint], [this.now, this.bright]] as const) {
      const lines = new LineSegments(new BufferGeometry().setAttribute('position', at), material);
      lines.frustumCulled = false;
      this.group.add(lines);
    }
    this.moveStars();
    this.update(null);
  }

  /** Middle of a shape as it is today, seen from the Sun. */
  direction(name: string): Vector3 {
    const d = new Vector3();
    for (const i of this.shapes.get(name) ?? []) d.add(this.v.fromArray(this.stars.pos, i * 3).normalize());
    return d.normalize();
  }

  moveStars(): void {
    this.pairs.forEach((i, k) => {
      starAt(this.stars.pos, this.stars.vel, i, this.v);
      this.now.setXYZ(k, this.v.x, this.v.y, this.v.z);
    });
    this.now.needsUpdate = true;
  }

  /** `eye`: where the camera is; null hides the lines. */
  update(eye: Vector3 | null): void {
    const near = eye && this.shown ? Math.min(1, Math.max(0, (FADE_TO - eye.length()) / (FADE_TO - FADE_FROM))) : 0;
    this.group.visible = near > 0;
    this.bright.opacity = 0.6 * near;
    this.faint.opacity = 0.18 * near;
  }
}
