import { describe, expect, it } from 'vitest';
import { AdaptiveQuality, QUALITY_LEVELS } from './quality';

const run = (q: AdaptiveQuality, fps: number, seconds: number): number => {
  let changes = 0;
  for (let i = 0; i < fps * seconds; i++) if (q.tick(1 / fps)) changes++;
  return changes;
};

describe('AdaptiveQuality', () => {
  it('climbs to the whole catalogue at 60 fps, or to the limit of the device', () => {
    const q = new AdaptiveQuality();
    expect(run(q, 60, 120)).toBe(3);
    expect(q.level).toBe(0);
    const phone = new AdaptiveQuality(2);
    run(phone, 60, 120);
    expect(phone.level).toBe(2);
  });
  it('stays where it starts at 30 and 45 fps', () => {
    const q = new AdaptiveQuality();
    expect(run(q, 45, 60) + run(q, 30, 60)).toBe(0);
  });
  it('never goes back to a level that was too slow', () => {
    const q = new AdaptiveQuality();
    run(q, 60, 120);
    run(q, 30, 10);
    expect(q.level).toBe(1);
    run(q, 60, 120);
    expect(q.level).toBe(1);
  });
  it('steps down one level at a time to the lowest and stops there', () => {
    const q = new AdaptiveQuality();
    expect(run(q, 10, 12)).toBe(1);
    expect(q.level).toBe(4);
    expect(run(q, 10, 120)).toBe(QUALITY_LEVELS.length - 5);
    expect(q.level).toBe(QUALITY_LEVELS.length - 1);
  });
  it('ignores a single slow spell and hidden-tab gaps', () => {
    const q = new AdaptiveQuality();
    run(q, 45, 10);
    expect(run(q, 10, 2)).toBe(0);
    expect(run(q, 45, 10)).toBe(0);
    for (let i = 0; i < 20; i++) expect(q.tick(30)).toBe(false);
    expect(q.level).toBe(3);
  });
});
