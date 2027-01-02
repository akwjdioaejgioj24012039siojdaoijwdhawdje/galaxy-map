import { Mesh, Quaternion, Vector3, Vector4, type IUniform, type Scene, type ShaderMaterial } from 'three';
import { SITES } from '../data/spacecraft';
import type { GlobeField } from './globeField';
import { LANDERS, SECRETS, type LanderShape } from './landerShapes';
import { Hull } from './shipHull';
import { SHIP_F, SHIP_V } from './shipShaders';
import { trimSheet } from './trimSheet';

interface Stand { x: number; z: number; shape: LanderShape; mesh: Mesh | null; say?: string }

/** How near you have to be for one to be built, and shown, m. */
const NEAR = 5000;
const SIGHT = 3500;
const Y = new Vector3(0, 1, 0);

/** The machines that people left on the Moon and on Mars, at the places where they came down. */
export class Landers {
  private readonly list: Stand[];
  private readonly skin: ShaderMaterial;
  private readonly up = new Vector3();
  private readonly lean = new Quaternion();

  constructor(private readonly field: GlobeField, private readonly scene: Scene, uniforms: Record<string, IUniform>, material: (v: string, f: string, extra: object) => ShaderMaterial) {
    this.skin = material(SHIP_V, SHIP_F, {
      defines: { DUSTY: '' },
      uniforms: { ...uniforms, uThrust: { value: 0 }, uHeat: { value: 0 }, uFire: { value: new Vector3() }, uLivery: { value: 0 }, uEngines: { value: Array.from({ length: 4 }, () => new Vector4(0, 0, 1e4, 0.1)) }, uSheet: { value: trimSheet() } },
    });
    this.list = SITES[field.map.name].flatMap((s) => {
      const shape = LANDERS[s.name];
      const [x, z] = field.patch.local(s);
      return shape && Math.hypot(x, z) < 400_000 ? [{ x, z, shape, mesh: null }] : [];
    });
    for (const s of SECRETS[field.map.name] ?? []) {
      const [x, z] = field.patch.local(s);
      if (Math.hypot(x, z) < 400_000) this.list.push({ x, z, shape: s.shape, mesh: null, say: s.say });
    }
    field.calm = this.list;
  }

  /** No stones under a machine, and no big ones that hide it. */
  free(x: number, z: number, size: number): boolean {
    const room = size > 0.6 ? 70 : 12;
    return this.list.every((l) => Math.hypot(x - l.x, z - l.z) > room);
  }

  /** Things to walk round. */
  get near(): { x: number; y: number; z: number; r: number }[] {
    return this.list.flatMap((l) => (l.mesh?.visible ? [{ x: l.x, y: l.mesh.position.y, z: l.z, r: l.shape.wide }] : []));
  }

  /** What to tell whoever comes across somebody here, once. */
  word(x: number, z: number): string | null {
    const l = this.list.find((q) => q.say && q.mesh?.visible && Math.hypot(x - q.x, z - q.z) < 45);
    const say = l?.say ?? null;
    if (l) l.say = undefined;
    return say;
  }

  /** True when something new stands there. */
  update(x: number, z: number): boolean {
    let fresh = false;
    for (const l of this.list) {
      const d = Math.hypot(x - l.x, z - l.z);
      if (!l.mesh) {
        if (d > NEAR || fresh) continue;
        const h = new Hull();
        l.shape.draw(h);
        l.mesh = new Mesh(h.build(l.shape.blocks), this.skin);
        this.scene.add(l.mesh);
        fresh = true;
      }
      const m = l.mesh;
      const seen = d < SIGHT;
      if (seen !== m.visible) fresh = true;
      m.visible = seen;
      if (!seen) continue;
      // it stands on the land as it is now: finer heights may have come in
      const f = this.field;
      const w = 4;
      const [a, b, c, e] = [f.height(l.x - w, l.z), f.height(l.x + w, l.z), f.height(l.x, l.z - w), f.height(l.x, l.z + w)];
      this.up.set((a - b) / (2 * w), 1, (c - e) / (2 * w)).normalize();
      this.lean.setFromUnitVectors(Y, this.up);
      const y = (a + b + c + e) / 4 + 0.01;
      if (Math.abs(m.position.y - y) > 0.01) fresh = true;
      m.position.set(l.x, y, l.z);
      m.quaternion.copy(this.lean);
    }
    return fresh;
  }

  dispose(): void {
    for (const l of this.list) l.mesh?.geometry.dispose();
  }
}
