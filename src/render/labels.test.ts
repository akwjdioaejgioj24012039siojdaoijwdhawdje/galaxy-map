import { describe, expect, it } from 'vitest';
import { rankLabels, type LabelCandidate } from './labels';

const star = (index: number, x: number, absMag: number): LabelCandidate => ({ index, name: `s${index}`, x, y: 0, z: 0, absMag });

describe('rankLabels', () => {
  it('keeps bright or near stars, brightest first', () => {
    const cands = [star(1, 100, 5), star(2, 10, 0), star(3, 500, -6), star(4, 2, 15)];
    // s1: m=10 (dropped), s2: m=0, s3: m≈2.5, s4: near (2 pc) -> kept first
    expect(rankLabels(cands, { x: 0, y: 0, z: 0 }).map((c) => c.index)).toEqual([4, 2, 3]);
  });

  it('always includes candidates marked always, first', () => {
    const sun = { ...star(0, 0, 4.8), always: true };
    const out = rankLabels([star(1, 10, 0), sun], { x: 5000, y: 0, z: 0 });
    expect(out.map((c) => c.index)).toEqual([0]);
  });

  it('caps the count and survives a camera sitting on a star', () => {
    const cands = Array.from({ length: 100 }, (_, i) => star(i, i * 0.01, 0));
    const out = rankLabels(cands, { x: 0, y: 0, z: 0 }, 40);
    expect(out.length).toBe(40);
    expect(out[0].index).toBe(0);
  });
});
