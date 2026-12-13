/** Binary star record decoding (little-endian), shared by HYG (stride 16) and octree tiles (stride 24).
 *  Layout: f32 X,Y,Z | u8 bp_rp_q | u8 absmag_q | u16 flags (16) or pad (24) | [u32 id_lo | u32 id_hi] (24 only). */
export interface DecodedStars {
  pos: Float32Array;
  bpRpQ: Uint8Array;
  absMagQ: Uint8Array;
  flags?: Uint16Array;
  ids?: BigUint64Array;
}

export const Q_UNKNOWN = 255;

export function decodeStars(buf: ArrayBuffer, stride: 16 | 24): DecodedStars {
  if (buf.byteLength % stride !== 0) {
    throw new Error(`star buffer length ${buf.byteLength} is not a multiple of ${stride}`);
  }
  const n = buf.byteLength / stride;
  const dv = new DataView(buf);
  const pos = new Float32Array(n * 3);
  const bpRpQ = new Uint8Array(n);
  const absMagQ = new Uint8Array(n);
  const flags = stride === 16 ? new Uint16Array(n) : undefined;
  const ids = stride === 24 ? new BigUint64Array(n) : undefined;
  for (let i = 0, o = 0; i < n; i++, o += stride) {
    pos[i * 3] = dv.getFloat32(o, true);
    pos[i * 3 + 1] = dv.getFloat32(o + 4, true);
    pos[i * 3 + 2] = dv.getFloat32(o + 8, true);
    bpRpQ[i] = dv.getUint8(o + 12);
    absMagQ[i] = dv.getUint8(o + 13);
    if (flags) flags[i] = dv.getUint16(o + 14, true);
    if (ids) ids[i] = (BigInt(dv.getUint32(o + 20, true)) << 32n) | BigInt(dv.getUint32(o + 16, true));
  }
  return { pos, bpRpQ, absMagQ, flags, ids };
}

/** bp_rp = q/255*4.5 - 0.5; 255 = unknown. */
export function bpRpFromQ(q: number): number | null {
  return q === Q_UNKNOWN ? null : (q / 255) * 4.5 - 0.5;
}

/** M = q/10 - 10; 255 = unknown. */
export function absMagFromQ(q: number): number | null {
  return q === Q_UNKNOWN ? null : q / 10 - 10;
}
