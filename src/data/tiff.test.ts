import { describe, expect, it } from 'vitest';
import { encodeTiff, fromLight, screenProfile, toLight } from './tiff';

describe('raw pictures', () => {
  it('have a directory that a reader can follow to every pixel', async () => {
    const [w, h] = [5, 130]; // three strips
    const rgb = Uint16Array.from({ length: w * h * 3 }, (_, i) => (i * 7919) % 65536);
    const file = await encodeTiff(rgb, w, h);
    const v = new DataView(await file.arrayBuffer());
    const dir = v.getUint32(4, true);
    const tag = new Map<number, number>();
    let last = 0;
    for (let i = 0; i < v.getUint16(dir, true); i++) {
      const p = dir + 2 + i * 12;
      const id = v.getUint16(p, true);
      expect(id).toBeGreaterThan(last); // must be sorted
      last = id;
      tag.set(id, v.getUint16(p + 2, true) === 3 && v.getUint32(p + 4, true) === 1 ? v.getUint16(p + 8, true) : v.getUint32(p + 8, true));
    }
    expect([tag.get(256), tag.get(257)]).toEqual([w, h]);
    const out: number[] = [];
    for (let s = 0; s < 3; s++) {
      const [at, size] = [273, 279].map((t) => v.getUint32(tag.get(t)! + s * 4, true));
      const plain = new Uint16Array(await new Response(file.slice(at, at + size).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
      for (let i = 0; i < plain.length; i++) if (i % (w * 3) >= 3) plain[i] += plain[i - 3];
      out.push(...plain);
    }
    expect(out).toEqual([...rgb]);
  });

  it('carry a profile of the size it says', () => {
    const p = screenProfile();
    expect(new DataView(p.buffer).getUint32(0)).toBe(p.length);
  });

  it('count light, also above white', () => {
    expect(toLight(1)).toBeCloseTo(1);
    expect(toLight(0.5)).toBeCloseTo(0.214, 3);
    expect(fromLight(toLight(0.3))).toBeCloseTo(0.3);
    expect(toLight(2)).toBeGreaterThan(4);
  });
});
