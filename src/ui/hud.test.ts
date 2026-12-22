import { describe, expect, it } from 'vitest';
import { FpsMeter, legendCounts } from './hud';

describe('FpsMeter', () => {
  it('reports frames per second over each window, null in between', () => {
    const m = new FpsMeter(500);
    expect(m.tick(0)).toBeNull();
    let fps: number | null = null;
    for (let t = 1; t <= 30; t++) fps = m.tick(t * (1000 / 60)) ?? fps; // 60 fps for 0.5 s
    expect(fps).toBeCloseTo(60, 0);
    // a stall: one frame after 2 s -> low fps, never NaN/Infinity
    const slow = m.tick(30 * (1000 / 60) + 2000);
    expect(slow).not.toBeNull();
    expect(slow!).toBeLessThan(1);
  });
  it('ignores non-advancing timestamps', () => {
    const m = new FpsMeter(500);
    m.tick(100);
    expect(m.tick(100)).toBeNull();
    expect(m.tick(50)).toBeNull();
  });
});

describe('legendCounts', () => {
  it('sums real stars (HYG + loaded Gaia) and shows generated stars separately', () => {
    expect(legendCounts({ hyg: 109401, gaia: 1234567, generated: 0 })).toEqual({
      real: 'Real: 1,343,968 stars loaded (HYG + Gaia DR3)',
      generated: 'Generated: the galaxy glow only',
    });
    expect(legendCounts({ hyg: 109401, gaia: 0, generated: 45210 }).generated).toBe('Generated (est.): 45,210 stars shown');
  });
  it('handles nothing loaded yet', () => {
    expect(legendCounts({ hyg: 0, gaia: 0, generated: 0 }).real).toBe('Real: loading…');
  });
});
