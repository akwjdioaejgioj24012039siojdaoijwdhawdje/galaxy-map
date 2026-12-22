import { describe, expect, it } from 'vitest';
import { AdaptiveQuality, QUALITY_LEVELS } from './quality';

const run = (q: AdaptiveQuality, fps: number, seconds: number): number => {
  let changes = 0;
  for (let i = 0; i < fps * seconds; i++) if (q.tick(1 / fps)) changes++;
  return changes;
};

describe('AdaptiveQuality', () => {
  it('stays at full quality at 60 and 30 fps', () => {
    const q = new AdaptiveQuality();
    expect(run(q, 60, 60) + run(q, 30, 60)).toBe(0);
  });
  it('steps down one level at a time to the lowest and stops there', () => {
    const q = new AdaptiveQuality();
    expect(run(q, 10, 12)).toBe(1);
    expect(q.level).toBe(1);
    expect(run(q, 10, 120)).toBe(QUALITY_LEVELS.length - 2);
    expect(q.level).toBe(QUALITY_LEVELS.length - 1);
  });
  it('ignores a single slow spell and hidden-tab gaps', () => {
    const q = new AdaptiveQuality();
    run(q, 60, 10);
    expect(run(q, 10, 2)).toBe(0);
    expect(run(q, 60, 10)).toBe(0);
    for (let i = 0; i < 20; i++) expect(q.tick(30)).toBe(false);
    expect(q.level).toBe(0);
  });
});
