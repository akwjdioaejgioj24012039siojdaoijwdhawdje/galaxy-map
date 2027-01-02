import { describe, expect, it } from 'vitest';
import { airliner, SHAPES } from './airliner';
import { coarse } from './coarse';

describe('coarse shapes', () => {
  it('keep their size with a small part of the triangles', () => {
    const fine = airliner(SHAPES[1]);
    const far = coarse(fine, SHAPES[1].r * 0.8);
    const count = (g: typeof fine): number => (g.index ? g.index.count : g.attributes.position.count) / 3;
    expect(count(far)).toBeLessThan(count(fine) / 5);
    expect(count(far)).toBeGreaterThan(40);
    let wide = 0;
    for (let i = 0; i < far.index!.count; i++) wide = Math.max(wide, Math.abs(far.attributes.position.getX(far.index!.getX(i))));
    expect(wide).toBeGreaterThan(SHAPES[1].span * 0.45);
  });
});
