import { describe, expect, it } from 'vitest';
import { AdaptiveQuality, QUALITY_LEVELS, pixelRatio } from './quality';

/** `fps` may depend on the level the machine is drawing at. */
const run = (q: AdaptiveQuality, fps: number | ((level: number) => number), seconds: number): number => {
  let changes = 0;
  for (let t = 0; t < seconds; ) {
    const dt = 1 / (typeof fps === 'number' ? fps : fps(q.level));
    t += dt;
    if (q.tick(dt)) changes++;
  }
  return changes;
};

describe('AdaptiveQuality', () => {
  it('draws at most 100,000 real stars, and the finest picture only at 60 fps', () => {
    expect(Math.max(...QUALITY_LEVELS.map((l) => l.maxStars))).toBe(100_000);
    const q = new AdaptiveQuality();
    expect(q.level).toBe(1);
    expect(run(q, 60, 120)).toBe(1);
    expect(q.level).toBe(0);
    const phone = new AdaptiveQuality(1);
    expect(run(phone, 60, 120)).toBe(0);
  });
  it('does not settle for 50 fps', () => {
    const q = new AdaptiveQuality();
    run(q, (level) => (level < 2 ? 50 : 60), 120);
    expect(q.level).toBe(2);
  });
  it('gives the finer picture back when a coarser one is no faster', () => {
    const q = new AdaptiveQuality();
    run(q, 50, 300);
    expect(q.level).toBe(1);
    expect(run(q, 50, 120)).toBe(0);
  });
  it('tries a level that was too slow again, but less and less often', () => {
    const q = new AdaptiveQuality();
    run(q, (level) => (level === 0 ? 50 : 60), 300);
    expect(q.level).toBe(1);
    expect(run(q, (level) => (level === 0 ? 50 : 60), 600)).toBeLessThanOrEqual(6);
  });
  it('recovers after a slow spell, such as a city being built', () => {
    const q = new AdaptiveQuality();
    run(q, (level) => 25 + 8 * level, 40);
    expect(q.level).toBeGreaterThan(1);
    run(q, 60, 300);
    expect(q.level).toBe(0);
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
    run(q, 57, 10);
    expect(run(q, 10, 2)).toBe(0);
    expect(run(q, 57, 10)).toBe(0);
    for (let i = 0; i < 20; i++) expect(q.tick(30)).toBe(false);
    expect(q.level).toBe(1);
  });
});

describe('dots per point', () => {
  const low = QUALITY_LEVELS[QUALITY_LEVELS.length - 1];
  it('stay high enough on a small screen, and low on a large one', () => {
    expect(pixelRatio(low, 924, 284, 3)).toBeGreaterThan(1.2);
    expect(pixelRatio(QUALITY_LEVELS[1], 924, 284, 3)).toBeGreaterThan(2.5);
    expect(pixelRatio(QUALITY_LEVELS[1], 1536, 730, 1.25)).toBe(1.25);
    expect(pixelRatio(low, 1920, 1000, 2)).toBe(0.75);
    expect(pixelRatio(low, 924, 284, 1)).toBe(1);
  });
});
