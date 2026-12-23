import { describe, expect, it } from 'vitest';
import { AdaptiveQuality, QUALITY_LEVELS } from './quality';

const run = (q: AdaptiveQuality, fps: number, seconds: number): number => {
  let changes = 0;
  for (let i = 0; i < fps * seconds; i++) if (q.tick(1 / fps)) changes++;
  return changes;
};

describe('AdaptiveQuality', () => {
  it('never draws more than 2 million stars, and only that many at 60 fps', () => {
    expect(Math.max(...QUALITY_LEVELS.map((l) => l.maxStars))).toBe(2_000_000);
    const q = new AdaptiveQuality();
    expect(q.current.maxStars).toBe(1_200_000);
    expect(run(q, 60, 120)).toBe(1);
    expect(q.level).toBe(0);
    const phone = new AdaptiveQuality(1);
    expect(run(phone, 60, 120)).toBe(0);
  });
  it('gives stars up at 41 fps, but keeps the picture sharp', () => {
    const q = new AdaptiveQuality();
    run(q, 60, 30);
    run(q, 41, 120);
    expect(q.current).toMatchObject({ maxPixelRatio: 2, maxStars: 700_000 });
  });
  it('never goes back to a level that was too slow', () => {
    const q = new AdaptiveQuality();
    run(q, 60, 120);
    run(q, 48, 10);
    expect(q.level).toBe(1);
    run(q, 60, 120);
    expect(q.level).toBe(1);
  });
  it('steps down one level at a time to the lowest and stops there', () => {
    const q = new AdaptiveQuality();
    expect(run(q, 10, 12)).toBe(1);
    expect(q.level).toBe(2);
    expect(run(q, 10, 120)).toBe(QUALITY_LEVELS.length - 3);
    expect(q.level).toBe(QUALITY_LEVELS.length - 1);
  });
  it('ignores a single slow spell and hidden-tab gaps', () => {
    const q = new AdaptiveQuality();
    run(q, 54, 10);
    expect(run(q, 10, 2)).toBe(0);
    expect(run(q, 54, 10)).toBe(0);
    for (let i = 0; i < 20; i++) expect(q.tick(30)).toBe(false);
    expect(q.level).toBe(1);
  });
});
