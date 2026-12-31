import { BufferAttribute, BufferGeometry, DataUtils, Float16BufferAttribute, InstancedBufferAttribute, InstancedMesh, type Matrix4, type Material, type Object3D } from 'three';
import type { Sight } from './sight';

/** One of many like it: a rock or a plant. */
export interface Member {
  m: Matrix4;
  x: number;
  z: number;
  /** top of it and how far it reaches to the side, m */
  top: number;
  wide: number;
  tint: number;
}

/** The same shape in fewer bytes: half-precision places, normals and colours of one byte. 16 bytes a corner instead of 40. */
export function compact(g: BufferGeometry): BufferGeometry {
  const pack = (name: string, make: (n: number) => BufferAttribute): void => {
    const from = g.getAttribute(name) as BufferAttribute | undefined;
    if (!from) return;
    const to = make(from.count);
    for (let i = 0; i < from.count; i++)
      for (let c = 0; c < from.itemSize; c++) {
        const v = from.getComponent(i, c);
        if (to.normalized) to.setComponent(i, c, Math.min(1, Math.max(-1, v)));
        else to.array[i * to.itemSize + c] = DataUtils.toHalfFloat(v);
      }
    g.setAttribute(name, to);
  };
  // four numbers for places and normals too: graphics cards read steps of four bytes best
  pack('position', (n) => new Float16BufferAttribute(new Uint16Array(n * 4), 4));
  pack('normal', (n) => new BufferAttribute(new Int8Array(n * 4), 4, true));
  pack('aColor', (n) => new BufferAttribute(new Uint8Array(n * 4), 4, true));
  g.deleteAttribute('uv'); // aLeaf is small already
  return g;
}

/** Where a view turns by more than this (radians) or moves more than this (m), who is in it is worked out again. */
const TURN = 0.09;
const MOVE = 2.5;

/** Many copies of a shape, of which only those in view are drawn: nearby ones as they are, far ones as something simpler. */
export class Herd {
  private readonly close: InstancedMesh;
  private readonly far: InstancedMesh | null;
  private members: Member[] = [];
  private seen = 0;
  private total = 0;
  private stale = true;
  private readonly view = { mid: 9, half: 0, x: 0, z: 0, all: false };

  constructor(
    shape: BufferGeometry, material: Material, readonly max: number,
    /** what stands in for it beyond `from` metres */
    simple: { shape: BufferGeometry; material: Material; from: number } | null,
    parent: Object3D,
  ) {
    const mesh = (g: BufferGeometry, m: Material): InstancedMesh => {
      const o = new InstancedMesh(g, m, max);
      g.setAttribute('aTint', new InstancedBufferAttribute(new Uint8Array(max), 1, true));
      o.frustumCulled = false; // see sort()
      o.count = 0;
      parent.add(o);
      return o;
    };
    this.close = mesh(shape, material);
    this.far = simple && mesh(simple.shape, simple.material);
    this.far?.layers.set(1); // throws no shadow: too far away for that
    this.from = simple?.from ?? Infinity;
  }
  private readonly from: number;

  clear(): void {
    this.members.length = 0;
    this.stale = true;
  }
  add(m: Member): boolean {
    if (this.members.length >= this.max) return false;
    this.members.push(m);
    return true;
  }

  /** Put those in view first, so that drawing can stop after them. `hidden`: is this one behind a hill? */
  sort(sight: Sight, eye: { x: number; z: number }, hidden: ((m: Member) => boolean) | null, again: boolean): void {
    if (!sight.turned(this.view, TURN, MOVE) && !this.stale && !again) return;
    this.stale = false;
    const { close, far, members } = this;
    let [a, b] = [0, 0];
    const put = (o: InstancedMesh, i: number, m: Member): void => {
      o.setMatrixAt(i, m.m);
      (o.geometry.getAttribute('aTint') as InstancedBufferAttribute).setX(i, m.tint);
    };
    let behind = members.length;
    for (const m of members) {
      const d = Math.hypot(m.x - eye.x, m.z - eye.z);
      const out = sight.aside(m.x, m.z, m.wide + MOVE, TURN) || !!hidden?.(m);
      if (d > this.from) {
        if (!out) put(far!, b++, m);
      } else if (out) this.rest[--behind] = m; // may still throw a shadow into view
      else put(close, a++, m);
    }
    this.seen = a;
    for (let i = behind; i < members.length; i++) put(close, a++, this.rest[i]);
    this.total = a;
    close.count = this.seen;
    if (far) far.count = b;
    for (const [o, n] of [[close, a], [far, b]] as [InstancedMesh | null, number][]) {
      if (!o || !n) continue;
      for (const at of [o.instanceMatrix, o.geometry.getAttribute('aTint') as InstancedBufferAttribute]) {
        at.clearUpdateRanges();
        at.addUpdateRange(0, n * at.itemSize);
        at.needsUpdate = true;
      }
    }
  }
  private readonly rest: Member[] = [];

  /** For the picture of shadows, also those behind you count. */
  set shadows(on: boolean) {
    this.close.count = on ? this.total : this.seen;
  }
  set visible(on: boolean) {
    this.close.visible = on;
    if (this.far) this.far.visible = on;
  }

  dispose(): void {
    for (const o of [this.close, this.far]) {
      o?.geometry.dispose();
      o?.dispose();
    }
  }
}
