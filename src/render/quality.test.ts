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

const LAST = QUALITY_LEVELS.length - 1;

describe('AdaptiveQuality', () => {
  it('starts light, and draws the finest picture only at 60 fps', () => {
    expect(Math.max(...QUALITY_LEVELS.map((l) => l.maxStars))).toBe(100_000);
    const q = new AdaptiveQuality();
    expect(q.level).toBe(2);
    expect(run(q, 60, 60)).toBe(2);
    expect(q.level).toBe(0);
    const weak = new AdaptiveQuality(1);
    run(weak, 60, 120);
    expect(weak.level).toBe(1);
  });
  it('does not settle for 50 fps', () => {
    const q = new AdaptiveQuality();
    run(q, (level) => (level < 3 ? 50 : 60), 120);
    expect(q.level).toBe(3);
  });
  it('gives the finer picture back when a coarser one is no faster', () => {
    const q = new AdaptiveQuality();
    run(q, 46, 300);
    expect(q.level).toBe(2);
    expect(run(q, 46, 120)).toBe(0);
  });
  it('tries a level that was too slow again, but less and less often', () => {
    const q = new AdaptiveQuality();
    run(q, (level) => (level === 0 ? 50 : 60), 300);
    expect(q.level).toBe(1);
    expect(run(q, (level) => (level === 0 ? 50 : 60), 600)).toBeLessThanOrEqual(8);
  });
  it('is at the lightest level within seconds on a machine that can hardly keep up', () => {
    const q = new AdaptiveQuality();
    run(q, 8, 9);
    expect(q.level).toBe(LAST);
    expect(run(q, 8, 60)).toBe(0);
  });
  it('recovers after a slow spell, such as a city being built', () => {
    const q = new AdaptiveQuality();
    run(q, 15, 20);
    expect(q.level).toBe(LAST);
    run(q, 60, 600);
    expect(q.level).toBe(0);
  });
  it('does not stay blurry after a city, also when a window now and then is a little slower', () => {
    const q = new AdaptiveQuality();
    run(q, 15, 20);
    expect(q.level).toBe(LAST);
    for (let i = 0; i < 8; i++) {
      run(q, 59, 5);
      run(q, 56.5, 1.2);
    }
    expect(q.level).toBeLessThanOrEqual(2);
  });
  it('ignores single stops, such as a shader being made ready, and hidden tabs', () => {
    const q = new AdaptiveQuality();
    run(q, 57, 10);
    for (let i = 0; i < 10; i++) {
      expect(q.tick(1.4)).toBe(false);
      expect(run(q, 57, 2)).toBe(0);
    }
    for (let i = 0; i < 20; i++) expect(q.tick(30)).toBe(false);
    expect(q.level).toBe(2);
  });
});

describe('dots per point', () => {
  const low = QUALITY_LEVELS[QUALITY_LEVELS.length - 1];
  it('stay high enough on a small screen, and low on a large one', () => {
    expect(pixelRatio(low, 924, 284, 3)).toBeGreaterThan(1);
    expect(pixelRatio(QUALITY_LEVELS[1], 924, 284, 3)).toBeGreaterThan(2.5);
    expect(pixelRatio(QUALITY_LEVELS[1], 1536, 730, 1.25)).toBe(1.25);
    expect(pixelRatio(low, 1920, 1000, 2)).toBe(0.5);
    // a large window on a sharp screen: never more dots than the level allows
    expect(pixelRatio(QUALITY_LEVELS[2], 1920, 1000, 2) ** 2 * 1920 * 1000).toBeLessThan(2_200_000);
    expect(pixelRatio(low, 924, 284, 1)).toBe(1);
  });
});
