import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { lowOrbit, SPACECRAFT } from '../data/spacecraft';
import { AIM, blocks, hollow, plating } from './battleStation';

describe('the Death Star', () => {
  it('has a hole in the plating just where the hollow goes', () => {
    const g = plating();
    const p = g.getAttribute('position');
    const at = new Vector3();
    const edge = Math.cos(0.36);
    for (const i of g.index!.array) expect(at.fromBufferAttribute(p, i).normalize().dot(AIM)).toBeLessThan(edge + 1e-3);
    expect(hollow().getAttribute('position').count).toBeGreaterThan(500);
  });
  it('is light enough to draw', () => {
    expect((plating().index!.count + blocks().index!.count) / 3).toBeLessThan(150_000);
  });
  it('says that it is invented, and can be seen next to the Earth', () => {
    const d = SPACECRAFT.find((c) => c.name === 'Death Star')!.craft;
    expect(d.invented).toBe(true);
    expect(lowOrbit(d)).toBe(false);
  });
});
