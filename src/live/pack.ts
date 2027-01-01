import type { Ring } from '../data/places';
import { Bricks, raise } from '../render/cityMesh';
import type { Kit, townOf } from './houses';
import type { Look } from './lands';

/** Houses of a quarter of a tile. Metres from the middle of the tile; heights from the ground under each. */
export interface Chunk {
  /** for each shape of the kit its number, and 4 numbers each for place, size, wall and roof */
  kits: { shape: number; n: number; place: Float32Array; size: Float32Array; wall: Uint8Array; roof: Uint8Array }[];
  /** shapes of their own: corners, and for each house its first corner, x, z, half its width */
  own: { pos: Float32Array; wall: Float32Array; face: Int8Array; paint: Uint8Array; idx: Uint32Array; spans: Float32Array } | null;
}
export interface Pack {
  chunks: Chunk[];
  /** to land on and bump into: x, z, half width, half depth, turn, foot, top, where its outline starts in `rings` or -1 */
  boxes: Float32Array;
  /** outlines: how many rings, then for each how many numbers and its corners */
  rings: Float32Array;
}

/** Houses as numbers for the graphics card, in `split` times `split` pieces. city/src/lib.rs does the same, faster. */
export function packed(town: ReturnType<typeof townOf>, size: number, look: Look, split: number, more: readonly Kit[]): Pack {
  const { own } = town;
  const kits = [...town.kits, ...more];
  const part = (v: number): number => Math.min(split - 1, Math.max(0, Math.floor((v / size + 0.5) * split)));
  const quarter = (x: number, z: number): number => part(x) + split * part(z);
  const chunks: Chunk[] = [];
  const boxes = new Float32Array((kits.length + own.length) * 8);
  const outlines: number[] = [];
  let nth = 0;
  for (let q = 0; q < split * split; q++) {
    const chunk: Chunk = { kits: [], own: null };
    for (let shape = 0; shape < 7; shape++) {
      const list = kits.filter((k) => k.shape === shape && quarter(k.x, k.z) === q);
      if (!list.length) continue;
      const n = list.length;
      const c = { shape, n, place: new Float32Array(n * 4), size: new Float32Array(n * 4), wall: new Uint8Array(n * 4), roof: new Uint8Array(n * 4) };
      list.forEach((k, i) => {
        c.place.set([k.x, 0, k.z, k.turn], i * 4);
        c.size.set([k.w, k.h, k.d, k.top], i * 4);
        c.wall.set([k.wall[0] * 0.88, k.wall[1] * 0.88, k.wall[2] * 0.88, k.seed * 255], i * 4);
        c.roof.set([k.roof[0], k.roof[1], k.roof[2], k.kind], i * 4);
        boxes.set([k.x, k.z, k.w / 2, k.d / 2, k.turn, 0, k.h + (shape < 3 ? k.top * 0.5 : 0), -1], nth++ * 8);
      });
      chunk.kits.push(c);
    }
    const b = new Bricks();
    const spans: number[] = [];
    for (const { solid, roof } of own) {
      const r: Ring = solid.rings[0];
      let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
      for (let i = 0; i < r.length; i += 2) [x0, x1, z0, z1] = [Math.min(x0, r[i]), Math.max(x1, r[i]), Math.min(z0, r[i + 1]), Math.max(z1, r[i + 1])];
      const [x, z] = [(x0 + x1) / 2, (z0 + z1) / 2];
      if (quarter(x, z) !== q) continue;
      spans.push(b.corners, x, z, Math.min(x1 - x0, z1 - z0) / 2);
      raise(b, solid, 0, solid.low ? 0 : -3, [roof, roof], () => roof, look.style);
      boxes.set([x, z, (x1 - x0) / 2, (z1 - z0) / 2, 0, solid.low, solid.top, outlines.length], nth++ * 8);
      outlines.push(solid.rings.length);
      for (const ring of solid.rings) outlines.push(ring.length, ...ring);
    }
    if (b.size) chunk.own = { ...b.arrays(), spans: Float32Array.from(spans) };
    chunks.push(chunk);
  }
  return { chunks, boxes, rings: Float32Array.from(outlines) };
}
