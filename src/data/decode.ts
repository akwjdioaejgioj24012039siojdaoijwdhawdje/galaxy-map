import type { Velocities } from '../core/time';

export interface DecodedStars {
  pos: Float32Array;
  bpRpQ: Uint8Array;
  absMagQ: Uint8Array;
  flags?: Uint16Array;
  /** how they move, once that has been loaded */
  vel?: Velocities;
}

export const Q_UNKNOWN = 255;

const HYG_BYTES = 16;
/** Bytes of one star in the octree packs. */
export const NODE_STAR_BYTES = 10;
/** Bytes of its velocity, in packs of their own: i8 X, Y, Z (see core/time.ts). */
export const NODE_MOTION_BYTES = 3;

/** The bright-star catalogue, little-endian: f32 X, Y, Z | u8 bp_rp_q | u8 absmag_q | u16 flags. */
export function decodeHyg(buf: ArrayBuffer): DecodedStars & { flags: Uint16Array } {
  if (buf.byteLength % HYG_BYTES !== 0) {
    throw new Error(`star buffer length ${buf.byteLength} is not a multiple of ${HYG_BYTES}`);
  }
  const n = buf.byteLength / HYG_BYTES;
  const dv = new DataView(buf);
  const pos = new Float32Array(n * 3);
  const bpRpQ = new Uint8Array(n);
  const absMagQ = new Uint8Array(n);
  const flags = new Uint16Array(n);
  for (let i = 0, o = 0; i < n; i++, o += HYG_BYTES) {
    pos[i * 3] = dv.getFloat32(o, true);
    pos[i * 3 + 1] = dv.getFloat32(o + 4, true);
    pos[i * 3 + 2] = dv.getFloat32(o + 8, true);
    bpRpQ[i] = dv.getUint8(o + 12);
    absMagQ[i] = dv.getUint8(o + 13);
    flags[i] = dv.getUint16(o + 14, true);
  }
  return { pos, bpRpQ, absMagQ, flags };
}

const STEPS = 2 ** 21;

/** `n` stars of an octree node, a cube round `c` of half-size `h`. A star is a little-endian u64 holding X, Y, Z in
 *  steps of a 2^21st of the cube, 21 bits each, lowest first, then u8 bp_rp_q and u8 absmag_q. */
export function decodeNode(buf: ArrayBuffer, offset: number, n: number, c: readonly [number, number, number], h: number): DecodedStars {
  const dv = new DataView(buf, offset, n * NODE_STAR_BYTES);
  const pos = new Float32Array(n * 3);
  const bpRpQ = new Uint8Array(n);
  const absMagQ = new Uint8Array(n);
  const step = (2 * h) / STEPS;
  const [x0, y0, z0] = c.map((v) => v - h + step / 2);
  for (let i = 0, o = 0; i < n; i++, o += NODE_STAR_BYTES) {
    const lo = dv.getUint32(o, true);
    const hi = dv.getUint32(o + 4, true);
    pos[i * 3] = x0 + (lo & 0x1fffff) * step;
    pos[i * 3 + 1] = y0 + ((lo >>> 21) | ((hi & 0x3ff) << 11)) * step;
    pos[i * 3 + 2] = z0 + ((hi >>> 10) & 0x1fffff) * step;
    bpRpQ[i] = dv.getUint8(o + 8);
    absMagQ[i] = dv.getUint8(o + 9);
  }
  return { pos, bpRpQ, absMagQ };
}

/** bp_rp = q/255*4.5 - 0.5; 255 = unknown. */
export function bpRpFromQ(q: number): number | null {
  return q === Q_UNKNOWN ? null : (q / 255) * 4.5 - 0.5;
}

/** M = q/10 - 10; 255 = unknown. */
export function absMagFromQ(q: number): number | null {
  return q === Q_UNKNOWN ? null : q / 10 - 10;
}
