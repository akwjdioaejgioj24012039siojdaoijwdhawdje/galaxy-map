import { AdditiveBlending, CustomBlending, CylinderGeometry, DoubleSide, FrontSide, Group, Mesh, OneFactor, OneMinusSrcAlphaFactor, Vector3, Vector4, type BufferGeometry, type IUniform, type ShaderMaterial } from 'three';
import { Hull } from './shipHull';
import { GLASS_F, PLUME_F, PLUME_V, SHIP_F, SHIP_V } from './shipShaders';
import { legs, type ShipDesign } from './ships';
import { trimSheet } from './trimSheet';

interface Built { parts: Mesh[]; legs: Mesh; plumes: Mesh[] }

/** The ship to look at. Invented, of course. */
export class ShipModel {
  readonly group = new Group();
  private readonly thrust: IUniform<number> = { value: 0 };
  private readonly heat: IUniform<number> = { value: 0 };
  private readonly engines = { value: Array.from({ length: 4 }, () => new Vector4()) };
  private readonly fire = { value: new Vector3() };
  private readonly livery = { value: 1 };
  private readonly skin: ShaderMaterial;
  private readonly glass: ShaderMaterial;
  private readonly flame: ShaderMaterial;
  /** those that were flown, so that changing back takes no time */
  private readonly built = new Map<string, Built>();
  private now!: Built;
  design!: ShipDesign;

  constructor(uniforms: Record<string, IUniform>, material: (v: string, f: string, extra: object) => ShaderMaterial, design: ShipDesign) {
    const own = { uThrust: this.thrust, uHeat: this.heat, uEngines: this.engines, uFire: this.fire, uLivery: this.livery };
    this.skin = material(SHIP_V, SHIP_F, { uniforms: { ...uniforms, ...own, uSheet: { value: trimSheet() } } });
    this.glass = material(SHIP_V, GLASS_F, {
      uniforms: { ...uniforms, ...own },
      transparent: true, depthWrite: false, side: FrontSide, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
    });
    this.flame = material(PLUME_V, PLUME_F, { uniforms: { ...own, uTime: uniforms.uTime }, transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending });
    this.group.rotation.order = 'YXZ';
    this.fly(design);
  }

  /** Change to another ship. */
  fly(d: ShipDesign): void {
    if (d === this.design) return;
    this.design = d;
    for (const b of this.built.values()) for (const m of [...b.parts, b.legs, ...b.plumes]) this.group.remove(m);
    let b = this.built.get(d.id);
    if (!b) this.built.set(d.id, (b = this.make(d)));
    this.now = b;
    this.group.add(...b.parts, b.legs, ...b.plumes);
    this.engines.value.forEach((v, i) => v.set(...d.engines[i % d.engines.length]));
    this.fire.value.set(...d.fire);
    this.livery.value = d.livery ? 1 : 0;
  }

  private make(d: ShipDesign): Built {
    const geometry = (draw: (h: Hull) => void): BufferGeometry => {
      const h = new Hull();
      draw(h);
      return h.build(d.blocks);
    };
    const parts = [new Mesh(geometry(d.body), this.skin)];
    if (d.canopy) {
      const glass = new Mesh(geometry(d.canopy), this.glass);
      glass.layers.set(1); // lets the light in
      glass.renderOrder = 3;
      parts.push(glass);
    }
    const plumes = d.engines.map(([x, y, z, r]) => {
      const p = new Mesh(new CylinderGeometry(r * 0.9, 0.04, 1, 20, 14, true).rotateX(-Math.PI / 2).translate(0, 0, 0.5), this.flame);
      p.position.set(x, y, z - 0.25);
      p.layers.set(1); // light throws no shadow
      p.renderOrder = 6;
      return p;
    });
    const b = { parts, legs: new Mesh(legs(d), this.skin), plumes };
    for (const m of [...parts, b.legs, ...plumes]) m.frustumCulled = false;
    return b;
  }

  /** `thrust` and `heat` 0..1, `gear` 0 up .. 1 down. */
  update(thrust: number, heat: number, gear: number): void {
    this.thrust.value = thrust;
    this.heat.value = heat;
    this.now.legs.position.y = 1.15 * (1 - gear);
    this.now.legs.visible = gear > 0.02;
    this.now.plumes.forEach((p, i) => {
      p.visible = thrust > 0.02;
      p.scale.set(1, 1, (0.8 + 7 * thrust) * (this.design.engines[i][3] / 0.37));
    });
  }

  dispose(): void {
    for (const b of this.built.values()) for (const m of [...b.parts, b.legs, ...b.plumes]) m.geometry.dispose();
  }
}
