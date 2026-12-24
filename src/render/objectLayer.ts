import { Group, Vector3, type WebGLRenderer, type PerspectiveCamera, type Points, type Ray, type ShaderMaterial } from 'three';
import { OBJECTS, type SkyObject } from '../data/objects';
import { gaussian, mulberry32 } from '../gen/rng';
import { Nebula, NebulaPass, Specks } from './nebula';
import { ConePick } from './pickCone';
import { createStarPoints } from './starMaterial';

const CLUSTER_STARS = 9000;

/** Stars of a globular cluster (invented, in the real cluster's place and size): packed toward the middle, old and
 *  yellowish with some bright red giants. */
export function clusterStars(o: SkyObject, seed: number, n = CLUSTER_STARS): { pos: Float32Array; bpRpQ: Uint8Array; absMagQ: Uint8Array } {
  const r = mulberry32(seed);
  const pos = new Float32Array(n * 3);
  const bpRpQ = new Uint8Array(n);
  const absMagQ = new Uint8Array(n);
  const core = o.radiusPc! * 0.16;
  for (let i = 0; i < n; i++) {
    // Plummer sphere, cut at the cluster's radius
    let rad = Infinity;
    while (rad > o.radiusPc!) rad = core / Math.sqrt((r() || 1e-9) ** (-2 / 3) - 1);
    const y = r() * 2 - 1;
    const a = r() * Math.PI * 2;
    const s = Math.sqrt(1 - y * y);
    pos.set([o.pos[0] + rad * s * Math.cos(a), o.pos[1] + rad * y, o.pos[2] + rad * s * Math.sin(a)], i * 3);
    const m = r() < 0.12 ? -2 + 3 * r() : 1 + 5 * Math.sqrt(r()); // giants, then the rest
    const colour = m < 1 ? 1.5 - 0.25 * m : m < 3.8 ? 0.95 + 0.1 * gaussian(r) : 0.65 + 0.12 * (m - 3.8);
    absMagQ[i] = quantMag(m);
    bpRpQ[i] = quantColour(colour);
  }
  return { pos, bpRpQ, absMagQ };
}

// inverse of absMagFromQ and bpRpFromQ (see src/data/decode.ts)
const quantMag = (m: number): number => Math.round(Math.min(254, Math.max(0, (m + 10) * 10)));
const quantColour = (c: number): number => Math.round(Math.min(254, Math.max(0, ((c + 0.5) / 4.5) * 255)));

/** Nebulae and star clusters in the galaxy, and the marks for every object that can be selected. */
export class ObjectLayer {
  readonly group = new Group();
  private readonly nebulae: Nebula[] = [];
  private readonly pass = new NebulaPass();
  private readonly specks = new Specks();
  /** the nebula the camera is in or near */
  cloud: { at: Vector3; radius: number } | null = null;
  private readonly clusters: { points: Points; at: Vector3; radius: number }[] = [];
  /** ids of the objects whose mark is on screen: only those can be picked */
  shown: ReadonlySet<string> = new Set();

  constructor(pixelRatio: number) {
    this.group.add(this.pass.quad, this.specks.points);
    OBJECTS.forEach((o, i) => {
      if (o.type === 'nebula') {
        const n = new Nebula(o, i);
        this.nebulae.push(n);
        this.group.add(n.mesh);
      } else if (o.type === 'globular') {
        const points = createStarPoints(clusterStars(o, i + 1), { pixelRatio, origin: o.pos, minAlpha: 0.05 });
        this.clusters.push({ points, at: new Vector3(...o.pos), radius: o.radiusPc! });
        this.group.add(points);
      }
    });
  }

  setPixelRatio(pr: number): void {
    for (const c of this.clusters) (c.points.material as ShaderMaterial).uniforms.uPixelRatio.value = pr;
  }

  /** Clouds fill much of the view. True when they took the blame for slow frames. */
  keepUp(dt: number): boolean {
    if (!this.group.visible || !this.pass.quad.visible) return false;
    this.pass.keepUp(dt);
    return true;
  }

  /** Before the scene is drawn. */
  render(r: WebGLRenderer, camera: PerspectiveCamera): void {
    if (this.group.visible) this.pass.render(r, camera);
  }

  /** `whole`: no short cuts, for a picture of the sky. */
  update(camera: PerspectiveCamera, height: number, whole = false): void {
    let inside: Nebula | null = null;
    let least = 2.4;
    for (const n of this.nebulae) {
      n.update(camera, height);
      const away = camera.position.distanceTo(n.mesh.position) / n.radius;
      // the smallest one that you are in
      if (away < least && (!inside || away < 1.6 || n.radius < inside.radius)) [inside, least] = [n, Math.max(1.6, away)];
    }
    this.pass.sort(whole ? [] : this.nebulae);
    if (whole) this.pass.release();
    this.cloud = inside && { at: inside.mesh.position, radius: inside.radius };
    const away = inside ? camera.position.distanceTo(inside.mesh.position) / inside.radius : 9;
    this.specks.update(camera, inside?.mesh.position ?? camera.position, whole ? 0 : (inside?.radius ?? 0), inside?.tint ?? [0, 0, 0], Math.min(1, Math.max(0, (1.5 - away) / 0.5)), height);
    for (const c of this.clusters) {
      const px = (c.radius / Math.max(1e-9, camera.position.distanceTo(c.at))) * height;
      c.points.visible = px > 1.5;
      // thousands of stars on a few pixels would add up to a glaring dot
      (c.points.material as ShaderMaterial).uniforms.uFade.value = Math.min(1, Math.max(0.06, px / 260));
    }
  }

  /** The marked object nearest the pointer in the cone around the ray, or null. */
  pick(ray: Ray, maxAngle: number): SkyObject | null {
    let best: SkyObject | null = null;
    let bestA = Infinity;
    for (const o of OBJECTS) {
      if (!this.shown.has(o.id)) continue;
      const cone = new ConePick(ray, maxAngle);
      if (cone.offer(...o.pos, 0, Infinity) && cone.bestA2 < bestA) {
        best = o;
        bestA = cone.bestA2;
      }
    }
    return best;
  }
}
