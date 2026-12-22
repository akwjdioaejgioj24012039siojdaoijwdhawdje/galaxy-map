import { describe, expect, it } from 'vitest';
import { GLOW_POINT_COUNT, glowDrawn, sampleGlow, sampleGlowChunked } from './galaxyGlow';

describe('glow sampling', () => {
  it('chunked sampling (spread over many tasks) gives exactly the synchronous result', async () => {
    const sync = sampleGlow(7);
    let tasks = 0;
    const chunked = await sampleGlowChunked(7, {
      sliceMs: 2,
      yieldTask: (fn) => {
        tasks++;
        setTimeout(fn, 0);
      },
    });
    expect(tasks).toBeGreaterThan(5);
    expect(chunked.glow.pos.length).toBe(GLOW_POINT_COUNT * 3);
    expect(sync.glow.pos.length).toBe(GLOW_POINT_COUNT * 3);
    expect(chunked.glow.pos).toEqual(sync.glow.pos);
    expect(chunked.glow.color).toEqual(sync.glow.color);
    expect(chunked.dust.size).toEqual(sync.dust.size);
  });
});

describe('glowDrawn', () => {
  it('skips the glow pass when its exposure is ~0', () => {
    expect(glowDrawn(0)).toBe(false);
    expect(glowDrawn(1e-5)).toBe(false);
    expect(glowDrawn(0.05)).toBe(true);
    expect(glowDrawn(1.3)).toBe(true);
  });
});
