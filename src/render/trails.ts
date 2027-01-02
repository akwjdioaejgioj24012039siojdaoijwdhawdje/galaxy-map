import { CustomBlending, DoubleSide, DynamicDrawUsage, BufferAttribute, BufferGeometry, Group, Mesh, OneFactor, OneMinusSrcAlphaFactor, Points, Vector2, Vector3, type Color, type IUniform, type Object3D, type ShaderMaterial } from 'three';
import type { ShipDesign } from './ships';
import { BLAST_F, BLAST_V, TRAIL_F, TRAIL_V } from './shipShaders';

type Make = (v: string, f: string, extra: object) => ShaderMaterial;

/** Points kept for each ribbon, and the time between them. */
const N = 72;
const EVERY = 1 / 40;
export const TRAIL_LIFE = (N - 2) * EVERY;

/** The way one point of the ship took through the last moments, as a ribbon. */
export class Ribbon {
  readonly mesh: Mesh;
  private readonly at = new Float32Array(N * 3);
  private readonly born = new Float32Array(N);
  private readonly light = new Float32Array(N);
  private readonly mist = new Float32Array(N);
  private count = 0;
  private since = 0;
  private readonly pos: BufferAttribute;
  private readonly dir: BufferAttribute;
  private readonly look: BufferAttribute;

  constructor(material?: ShaderMaterial) {
    const g = new BufferGeometry();
    const attribute = (name: string, size: number): BufferAttribute => {
      const a = new BufferAttribute(new Float32Array(N * 2 * size), size);
      a.setUsage(DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    };
    this.pos = attribute('position', 3);
    this.dir = attribute('aDir', 3);
    this.look = attribute('aTrail', 4);
    const idx: number[] = [];
    for (let i = 0; i < N - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    g.setIndex(idx);
    this.mesh = new Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.mesh.layers.set(1);
  }

  clear(): void {
    this.count = 0;
    this.mesh.visible = false;
  }

  /** Move on to `p` at `time`, leaving `light` and `mist` (0..1) there. */
  add(p: Vector3, time: number, dt: number, light: number, mist: number): void {
    // the first point is always where the ship is now; a new one is dropped every so often
    this.since += dt;
    if (this.count === 0 || this.since >= EVERY) {
      this.since = 0;
      this.at.copyWithin(3, 0, (N - 1) * 3);
      for (const a of [this.born, this.light, this.mist]) a.copyWithin(1, 0, N - 1);
      this.count = Math.min(N, this.count + 1);
    }
    this.at.set([p.x, p.y, p.z], 0);
    this.born[0] = time;
    this.light[0] = light;
    this.mist[0] = mist;
    this.write(time);
  }

  private write(time: number): void {
    const { at, count } = this;
    let any = 0;
    for (let i = 0; i < count; i++) {
      const [a, b] = [Math.max(0, i - 1) * 3, Math.min(count - 1, i + 1) * 3];
      const d = [at[a] - at[b], at[a + 1] - at[b + 1], at[a + 2] - at[b + 2]];
      const l = Math.hypot(...d) || 1;
      const age = Math.min(1, (time - this.born[i]) / TRAIL_LIFE);
      any = Math.max(any, (this.light[i] + this.mist[i]) * (1 - age));
      for (const s of [0, 1]) {
        const v = i * 2 + s;
        this.pos.setXYZ(v, at[i * 3], at[i * 3 + 1], at[i * 3 + 2]);
        this.dir.setXYZ(v, d[0] / l, d[1] / l, d[2] / l);
        this.look.setXYZW(v, s * 2 - 1, age, this.light[i], this.mist[i]);
      }
    }
    this.pos.needsUpdate = this.dir.needsUpdate = this.look.needsUpdate = true;
    this.mesh.geometry.setDrawRange(0, Math.max(0, count - 1) * 6);
    this.mesh.visible = count > 1 && any > 0.01;
  }
}

const PUFFS = 90;
/** Dust or spray under a low ship. */
class Blast {
  readonly points: Points;
  private readonly vel = new Float32Array(PUFFS * 3);
  private readonly pos: BufferAttribute;
  private readonly look: BufferAttribute;
  private next = 0;
  private due = 0;

  constructor(material: ShaderMaterial) {
    const g = new BufferGeometry();
    this.pos = new BufferAttribute(new Float32Array(PUFFS * 3), 3).setUsage(DynamicDrawUsage);
    this.look = new BufferAttribute(new Float32Array(PUFFS * 4).fill(1), 4).setUsage(DynamicDrawUsage);
    g.setAttribute('position', this.pos);
    g.setAttribute('aPuff', this.look);
    this.points = new Points(g, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 4;
    this.points.layers.set(1);
  }

  /** `power` 0..1: how hard the engines blow on the ground at `x, y, z`. */
  update(dt: number, power: number, x: number, y: number, z: number, vx: number, vz: number): void {
    this.due = power > 0.02 ? this.due + dt * 45 * power : 0;
    for (; this.due >= 1; this.due--) {
      const i = this.next;
      this.next = (i + 1) % PUFFS;
      const a = Math.random() * Math.PI * 2;
      const out = 5 + 11 * Math.random();
      this.pos.setXYZ(i, x + Math.cos(a) * 2, y + 0.3, z + Math.sin(a) * 2);
      this.vel.set([Math.cos(a) * out + vx * 0.25, 0.8 + 2.2 * Math.random(), Math.sin(a) * out + vz * 0.25], i * 3);
      this.look.setXYZW(i, 0, 3 + 3.5 * Math.random(), 0.25 + 0.4 * power, Math.random());
    }
    let any = false;
    const drag = Math.exp(-dt * 1.3);
    for (let i = 0; i < PUFFS; i++) {
      const age = this.look.getX(i);
      if (age >= 1) continue;
      any = true;
      this.look.setX(i, age + dt / 2.4);
      const v = i * 3;
      this.vel[v] *= drag;
      this.vel[v + 2] *= drag;
      this.pos.setXYZ(i, this.pos.getX(i) + this.vel[v] * dt, this.pos.getY(i) + this.vel[v + 1] * dt, this.pos.getZ(i) + this.vel[v + 2] * dt);
    }
    this.points.visible = any;
    if (any) this.pos.needsUpdate = this.look.needsUpdate = true;
  }
}

/** Everything the ship leaves behind: light from the engines, mist from the wing tips, dust off the ground. */
export class Trails {
  readonly group = new Group();
  private readonly engines: Ribbon[];
  private readonly tips: Ribbon[];
  private readonly blast: Blast;
  private readonly last = new Vector3(NaN, NaN, NaN);
  private readonly p = new Vector3();
  private readonly pixels: IUniform<number> = { value: 600 };
  private readonly dust: IUniform<Color>;
  private readonly floor: IUniform<number> = { value: 0 };
  private time = 0;

  private design: ShipDesign | null = null;
  private readonly fire = new Vector3();
  private readonly width = new Vector2(0.37, 0.95);

  constructor(uniforms: Record<string, IUniform>, make: Make, dust: Color) {
    const ribbon = (tint: Vector3, width: Vector2): ShaderMaterial =>
      make(TRAIL_V, TRAIL_F, {
        uniforms: { ...uniforms, uTint: { value: tint }, uWidth: { value: width } },
        transparent: true, depthWrite: false, side: DoubleSide, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
      });
    const hot = ribbon(this.fire, this.width);
    const tip = ribbon(new Vector3(0.8, 0.9, 1), new Vector2(0.05, 0.5));
    this.engines = Array.from({ length: 4 }, () => new Ribbon(hot));
    this.tips = Array.from({ length: 4 }, () => new Ribbon(tip));
    this.dust = { value: dust };
    this.blast = new Blast(make(BLAST_V, BLAST_F, { uniforms: { ...uniforms, uDust: this.dust, uPixels: this.pixels, uGround: this.floor }, transparent: true, depthWrite: false }));
    this.group.add(...this.engines.map((r) => r.mesh), ...this.tips.map((r) => r.mesh), this.blast.points);
    this.clear();
  }

  clear(): void {
    for (const r of [...this.engines, ...this.tips]) r.clear();
  }

  /** `strain` 0..1: how hard the wings work. `air` 0..1: how thick the air is. `low`: engines' push on the ground, 0..1. */
  update(dt: number, ship: Object3D, design: ShipDesign, s: { thrust: number; strain: number; air: number; low: number; ground: number; pixels: number; dust: Color }): void {
    if (design !== this.design) {
      this.design = design;
      this.fire.set(...design.fire);
      this.width.set(design.engines[0][3], design.engines[0][3] * 2.5);
      this.clear();
    }
    this.pixels.value = s.pixels;
    this.floor.value = s.ground;
    if (!(dt > 0)) return;
    this.time += dt;
    ship.updateMatrixWorld();
    const at = ship.position;
    const step = this.last.distanceTo(at);
    // it was put somewhere else
    if (!(step < 200 + dt * 60000)) this.clear();
    const [vx, vz] = step < 200 ? [(at.x - this.last.x) / dt, (at.z - this.last.z) / dt] : [0, 0];
    this.last.copy(at);
    design.engines.forEach(([x, y, z], i) => this.engines[i].add(this.p.set(x, y, z + 0.1).applyMatrix4(ship.matrixWorld), this.time, dt, s.thrust, s.thrust * s.air * 0.4));
    design.tips.forEach(([x, y, z], i) => this.tips[i].add(this.p.set(x, y, z).applyMatrix4(ship.matrixWorld), this.time, dt, 0.12 * s.thrust, s.strain * Math.min(1, s.air * 1.6)));
    this.dust.value = s.dust;
    this.blast.update(dt, s.low, at.x, s.ground, at.z, vx, vz);
  }

  dispose(): void {
    this.group.traverse((o) => (o as Mesh).geometry?.dispose());
  }
}
