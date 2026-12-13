import { describe, expect, it } from 'vitest';
import { decodeStars, bpRpFromQ, absMagFromQ } from './decode';

function makeBuf(stride: 16 | 24): ArrayBuffer {
  const buf = new ArrayBuffer(stride * 2);
  const dv = new DataView(buf);
  // star 0
  dv.setFloat32(0, 1.5, true);
  dv.setFloat32(4, -2.25, true);
  dv.setFloat32(8, 3, true);
  dv.setUint8(12, 51);
  dv.setUint8(13, 148);
  // star 1
  const o = stride;
  dv.setFloat32(o, 100, true);
  dv.setFloat32(o + 4, 0, true);
  dv.setFloat32(o + 8, -8178, true);
  dv.setUint8(o + 12, 255);
  dv.setUint8(o + 13, 255);
  if (stride === 16) {
    dv.setUint16(14, 0b01, true);
    dv.setUint16(o + 14, 0b11, true);
  } else {
    dv.setUint32(16, 0xdeadbeef, true);
    dv.setUint32(20, 0x12345678, true);
    dv.setUint32(o + 16, 7, true);
    dv.setUint32(o + 20, 0, true);
  }
  return buf;
}

describe('decodeStars', () => {
  it('decodes a 2-star 16-byte buffer', () => {
    const s = decodeStars(makeBuf(16), 16);
    expect(Array.from(s.pos)).toEqual([1.5, -2.25, 3, 100, 0, -8178]);
    expect(Array.from(s.bpRpQ)).toEqual([51, 255]);
    expect(Array.from(s.absMagQ)).toEqual([148, 255]);
    expect(Array.from(s.flags!)).toEqual([1, 3]);
    expect(s.ids).toBeUndefined();
  });

  it('decodes a 2-star 24-byte buffer with 64-bit ids', () => {
    const s = decodeStars(makeBuf(24), 24);
    expect(Array.from(s.pos)).toEqual([1.5, -2.25, 3, 100, 0, -8178]);
    expect(Array.from(s.bpRpQ)).toEqual([51, 255]);
    expect(Array.from(s.absMagQ)).toEqual([148, 255]);
    expect(s.flags).toBeUndefined();
    expect(s.ids![0]).toBe((0x12345678n << 32n) | 0xdeadbeefn);
    expect(s.ids![1]).toBe(7n);
  });

  it('handles an empty buffer and rejects a ragged one', () => {
    expect(decodeStars(new ArrayBuffer(0), 16).pos.length).toBe(0);
    expect(() => decodeStars(new ArrayBuffer(20), 16)).toThrow();
  });
});

describe('quantisation helpers', () => {
  it('maps 255 to null and q to the documented ranges', () => {
    expect(bpRpFromQ(255)).toBeNull();
    expect(absMagFromQ(255)).toBeNull();
    expect(bpRpFromQ(0)).toBeCloseTo(-0.5);
    expect(bpRpFromQ(51)).toBeCloseTo(0.4);
    expect(absMagFromQ(148)).toBeCloseTo(4.8);
  });
});
