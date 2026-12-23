import { describe, expect, it } from 'vitest';
import { decodeHyg, decodeNode, bpRpFromQ, absMagFromQ } from './decode';

const STEP = 1000 / 2 ** 20; // in a cube of half-size 1000

function nodeBuf(stars: [bigint, bigint, bigint, number, number][]): ArrayBuffer {
  const dv = new DataView(new ArrayBuffer(stars.length * 10));
  stars.forEach(([x, y, z, bq, aq], i) => {
    dv.setBigUint64(i * 10, x | (y << 21n) | (z << 42n), true);
    dv.setUint8(i * 10 + 8, bq);
    dv.setUint8(i * 10 + 9, aq);
  });
  return dv.buffer;
}

describe('decodeHyg', () => {
  it('decodes a star', () => {
    const buf = new ArrayBuffer(16);
    const dv = new DataView(buf);
    [1.5, -2.25, -8178].forEach((v, i) => dv.setFloat32(i * 4, v, true));
    dv.setUint8(12, 51);
    dv.setUint8(13, 255);
    dv.setUint16(14, 3, true);
    const s = decodeHyg(buf);
    expect([...s.pos, ...s.bpRpQ, ...s.absMagQ, ...s.flags]).toEqual([1.5, -2.25, -8178, 51, 255, 3]);
  });
  it('handles an empty buffer and rejects a ragged one', () => {
    expect(decodeHyg(new ArrayBuffer(0)).pos.length).toBe(0);
    expect(() => decodeHyg(new ArrayBuffer(20))).toThrow();
  });
});

describe('decodeNode', () => {
  const max = 2n ** 21n - 1n;
  it('reads three 21-bit positions, colour and brightness from the middle of a pack', () => {
    const s = decodeNode(nodeBuf([[9n, 9n, 9n, 9, 9], [0n, max, 1234567n, 51, 255], [max, 0n, 1n, 255, 0]]), 10, 2, [5000, 0, -3000], 1000);
    const want = [4000 + STEP / 2, 1000 - STEP / 2, -4000 + 1234567.5 * STEP, 6000 - STEP / 2, -1000 + STEP / 2, -4000 + 1.5 * STEP];
    want.forEach((v, i) => expect(s.pos[i]).toBeCloseTo(v, 2));
    expect([...s.bpRpQ, ...s.absMagQ]).toEqual([51, 255, 255, 0]);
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
