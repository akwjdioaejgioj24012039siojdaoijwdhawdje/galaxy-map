import { AdditiveBlending, BufferAttribute, BufferGeometry, CylinderGeometry, DoubleSide, Group, Mesh, type IUniform, type ShaderMaterial } from 'three';
import type { RGB } from '../data/ground';
import { PLUME_F, PLUME_V, SHIP_F, SHIP_V } from './surfaceShaders';

/** One slice through a part, across `z` (or across x for wings). */
interface Slice {
  at: number;
  /** middle of the slice in the two other directions */
  mid: [number, number];
  /** half sizes */
  half: [number, number];
  /** 2 an ellipse, higher boxier */
  square?: number;
}

const HULL: RGB = [0.74, 0.73, 0.7];
const DARK: RGB = [0.13, 0.14, 0.16];
const STRIPE: RGB = [0.62, 0.17, 0.1];
const GLASS: RGB = [0.03, 0.05, 0.07];
/** kinds of surface, in the fourth colour value */
const [PAINT, LAMP, GLOSS] = [0, 1, 2];

class Hull {
  private readonly pos: number[] = [];
  private readonly col: number[] = [];
  private readonly idx: number[] = [];

  /** Skin over the slices. `axis` 'z': slices are (x, y); 'x': slices are (z, y). */
  loft(slices: Slice[], axis: 'z' | 'x', colour: (t: number, a: number) => [RGB, number], sides = 20): void {
    const start = this.pos.length / 3;
    slices.forEach((s, j) => {
      const e = 2 / (s.square ?? 2.4);
      for (let i = 0; i <= sides; i++) {
        const a = (i / sides) * Math.PI * 2;
        const [c, n] = [Math.cos(a), Math.sin(a)];
        const u = s.mid[0] + s.half[0] * Math.sign(c) * Math.abs(c) ** e;
        const v = s.mid[1] + s.half[1] * Math.sign(n) * Math.abs(n) ** e;
        this.pos.push(...(axis === 'z' ? [u, v, s.at] : [s.at, v, u]));
        const [rgb, kind] = colour(j / (slices.length - 1), a);
        this.col.push(...rgb, kind);
      }
    });
    const w = sides + 1;
    for (let j = 0; j < slices.length - 1; j++)
      for (let i = 0; i < sides; i++) {
        const a = start + j * w + i;
        this.idx.push(a, a + 1, a + w, a + 1, a + w + 1, a + w);
      }
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('aColor', new BufferAttribute(new Float32Array(this.col), 4));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    return g;
  }
}

function body(): BufferGeometry {
  const h = new Hull();
  const paint = (c: RGB, kind = PAINT) => (): [RGB, number] => [c, kind];
  // fuselage, nose to tail, with a stripe along the shoulder
  h.loft(
    [
      { at: -5.4, mid: [0, -0.12], half: [0.02, 0.02] },
      { at: -5.1, mid: [0, -0.1], half: [0.22, 0.13] },
      { at: -4, mid: [0, -0.05], half: [0.48, 0.3] },
      { at: -2.4, mid: [0, 0.02], half: [0.78, 0.5], square: 2.8 },
      { at: -0.4, mid: [0, 0.1], half: [1, 0.66], square: 3 },
      { at: 1.6, mid: [0, 0.12], half: [1.02, 0.66], square: 3 },
      { at: 3.2, mid: [0, 0.14], half: [0.78, 0.5], square: 3 },
      { at: 3.7, mid: [0, 0.14], half: [0.6, 0.36], square: 3 },
      { at: 3.7, mid: [0, 0.14], half: [0.01, 0.01] },
    ],
    'z',
    (t, a) => {
      const up = Math.sin(a);
      if (t > 0.86) return [DARK, PAINT];
      return up < -0.35 ? [DARK, PAINT] : up > 0.28 && up < 0.62 && t > 0.2 ? [STRIPE, PAINT] : [HULL, PAINT];
    },
    32,
  );
  h.loft(
    [
      { at: -3.5, mid: [0, 0.26], half: [0.02, 0.02] },
      { at: -2.9, mid: [0, 0.38], half: [0.38, 0.2] },
      { at: -1.9, mid: [0, 0.56], half: [0.52, 0.4] },
      { at: -0.8, mid: [0, 0.66], half: [0.5, 0.44] },
      { at: 0.4, mid: [0, 0.66], half: [0.36, 0.26] },
      { at: 1.2, mid: [0, 0.66], half: [0.05, 0.05] },
    ],
    'z', paint(GLASS, GLOSS), 20,
  );
  for (const s of [-1, 1]) {
    // wing: swept back, thin, a little downward
    h.loft(
      [
        { at: s * 0.7, mid: [0.9, 0], half: [2.1, 0.17], square: 2 },
        { at: s * 1.7, mid: [1.35, -0.06], half: [1.65, 0.14], square: 2 },
        { at: s * 3.9, mid: [2.45, -0.36], half: [0.85, 0.07], square: 2 },
        { at: s * 4.3, mid: [2.65, -0.42], half: [0.62, 0.05], square: 2 },
        { at: s * 4.32, mid: [2.65, -0.42], half: [0.01, 0.01], square: 2 },
      ],
      'x', (t) => (t > 0.45 && t < 0.8 ? [STRIPE, PAINT] : [HULL, PAINT]), 18,
    );
    // fin at the wing tip
    h.loft(
      [
        { at: 1.7, mid: [s * 4.2, -0.4], half: [0.03, 0.06] },
        { at: 2.5, mid: [s * 4.25, -0.05], half: [0.07, 0.5] },
        { at: 3.5, mid: [s * 4.32, 0.16], half: [0.06, 0.72] },
        { at: 3.62, mid: [s * 4.33, 0.18], half: [0.01, 0.6] },
      ],
      'z', paint(DARK), 10,
    );
    // engine
    h.loft(
      [
        { at: -0.9, mid: [s * 1.35, 0.12], half: [0.3, 0.26] },
        { at: -0.7, mid: [s * 1.38, 0.12], half: [0.46, 0.44] },
        { at: 1.6, mid: [s * 1.42, 0.14], half: [0.52, 0.5] },
        { at: 3.5, mid: [s * 1.42, 0.14], half: [0.44, 0.42] },
        { at: 4.1, mid: [s * 1.42, 0.14], half: [0.38, 0.36] },
      ],
      'z', (t) => [t < 0.1 || t > 0.8 ? DARK : HULL, PAINT], 20,
    );
    h.loft([{ at: 4.02, mid: [s * 1.42, 0.14], half: [0.37, 0.35] }, { at: 4.0, mid: [s * 1.42, 0.14], half: [0.01, 0.01] }], 'z', paint([0.55, 0.8, 1], LAMP), 20);
    // air intake
    h.loft([{ at: -0.905, mid: [s * 1.35, 0.12], half: [0.3, 0.26] }, { at: -0.9, mid: [s * 1.35, 0.12], half: [0.01, 0.01] }], 'z', paint([0.02, 0.02, 0.02]), 16);
    // light at the wing tip
    h.loft(
      [-0.09, 0, 0.09].map((d) => ({ at: 1.75 + d, mid: [s * 4.2, -0.4] as [number, number], half: (d ? [0.02, 0.02] : [0.09, 0.09]) as [number, number] })),
      'z', paint(s < 0 ? [1, 0.12, 0.08] : [0.15, 1, 0.3], LAMP), 8,
    );
  }
  return h.build();
}

function legs(): BufferGeometry {
  const h = new Hull();
  const grey = (): [RGB, number] => [DARK, PAINT];
  for (const [x, z] of [[0, -3], [-1.4, 1.9], [1.4, 1.9]]) {
    h.loft([{ at: z - 0.09, mid: [x, -0.85], half: [0.07, 0.7], square: 6 }, { at: z + 0.09, mid: [x, -0.85], half: [0.07, 0.7], square: 6 }], 'z', grey, 12);
    h.loft([{ at: z - 0.42, mid: [x, -1.57], half: [0.04, 0.03] }, { at: z - 0.38, mid: [x, -1.57], half: [0.24, 0.06], square: 5 }, { at: z + 0.38, mid: [x, -1.57], half: [0.24, 0.06], square: 5 }, { at: z + 0.42, mid: [x, -1.57], half: [0.04, 0.03] }], 'z', grey, 12);
  }
  return h.build();
}

/** The ship to look at. Invented, of course. */
export class ShipModel {
  readonly group = new Group();
  private readonly legs: Mesh;
  private readonly plumes: Mesh[] = [];
  private readonly thrust: IUniform<number> = { value: 0 };
  private readonly heat: IUniform<number> = { value: 0 };

  constructor(uniforms: Record<string, IUniform>, material: (v: string, f: string, extra: object) => ShaderMaterial) {
    const skin = material(SHIP_V, SHIP_F, { uniforms: { ...uniforms, uThrust: this.thrust, uHeat: this.heat } });
    this.legs = new Mesh(legs(), skin);
    this.group.add(new Mesh(body(), skin), this.legs);
    const flame = material(PLUME_V, PLUME_F, { uniforms: { uThrust: this.thrust, uTime: uniforms.uTime }, transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending });
    const cone = new CylinderGeometry(0.33, 0.05, 1, 18, 12, true).rotateX(-Math.PI / 2).translate(0, 0, 0.5);
    for (const s of [-1, 1]) {
      const p = new Mesh(cone, flame);
      p.position.set(s * 1.42, 0.14, 4.02);
      p.layers.set(1); // light throws no shadow
      p.renderOrder = 6;
      this.plumes.push(p);
      this.group.add(p);
    }
    this.group.rotation.order = 'YXZ';
    this.group.traverse((o) => (o.frustumCulled = false));
  }

  /** `thrust` and `heat` 0..1, `gear` 0 up .. 1 down. */
  update(thrust: number, heat: number, gear: number): void {
    this.thrust.value = thrust;
    this.heat.value = heat;
    this.legs.position.y = 1.35 * (1 - gear);
    this.legs.visible = gear > 0.02;
    for (const p of this.plumes) {
      p.visible = thrust > 0.02;
      p.scale.set(1, 1, 0.6 + 5 * thrust);
    }
  }

  dispose(): void {
    this.group.traverse((o) => (o as Mesh).geometry?.dispose());
  }
}
