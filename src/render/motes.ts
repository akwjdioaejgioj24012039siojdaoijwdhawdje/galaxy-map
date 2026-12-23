import { BufferAttribute, BufferGeometry, CustomBlending, OneFactor, Points, Vector3, type IUniform, type ShaderMaterial } from 'three';
import { mulberry32 } from '../gen/rng';
import { MOTES_F, MOTES_V } from './surfaceShaders';

export type MoteKind = 'dust' | 'life' | 'embers' | 'ice';
/** size (m), sideways and upward drift (m/s), wander (m), how many */
const LOOK: Record<MoteKind, { size: number; drift: [number, number]; wander: number; count: number }> = {
  dust: { size: 0.012, drift: [0.5, 0.02], wander: 0.3, count: 700 },
  life: { size: 0.026, drift: [0.25, 0.03], wander: 0.8, count: 900 },
  embers: { size: 0.035, drift: [0.9, 1.5], wander: 0.7, count: 1500 },
  ice: { size: 0.016, drift: [0.35, -0.16], wander: 0.3, count: 1100 },
};
const BOX = new Vector3(26, 13, 26);

/** What drifts in the air here, or null where there is no air. */
export function motesFor(world: { air: number; lava: boolean; life: number; icy: number }): MoteKind | null {
  if (world.lava) return 'embers';
  if (world.air < 0.12) return null;
  return world.life > 0.3 ? 'life' : world.icy > 0.5 ? 'ice' : 'dust';
}

/** Small things adrift around you. A box of them goes with you, and what leaves on one side comes back on the other. */
export class Motes {
  readonly points: Points;
  private readonly pixels: IUniform<number> = { value: 600 };
  private readonly count: number;

  constructor(kind: MoteKind, seed: number, uniforms: Record<string, IUniform>, material: (v: string, f: string, extra: object) => ShaderMaterial) {
    const look = LOOK[kind];
    this.count = look.count;
    const rand = mulberry32(seed ^ 0x51ed27);
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(look.count * 3), 3));
    g.setAttribute('aSeed', new BufferAttribute(Float32Array.from({ length: look.count * 4 }, rand), 4));
    this.points = new Points(g, material(MOTES_V, MOTES_F, {
      transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneFactor,
      uniforms: {
        ...uniforms, uBox: { value: BOX }, uDrift: { value: new Vector3(...look.drift, 0) }, uWander: { value: look.wander }, uSizeM: { value: look.size }, uPixels: this.pixels,
        uMode: { value: ['dust', 'life', 'embers', 'ice'].indexOf(kind) }, uTint: { value: kind === 'life' ? new Vector3(1, 0.95, 0.7) : new Vector3(1, 0.9, 0.78) },
      },
    }));
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    this.points.layers.set(1);
  }

  /** `pixels`: height of the picture over the height of the view at 1 m; `share` 0..1: how many of them. */
  update(pixels: number, share: number): void {
    this.pixels.value = pixels;
    this.points.geometry.setDrawRange(0, Math.round(this.count * share));
  }

  dispose(): void {
    this.points.geometry.dispose();
  }
}
