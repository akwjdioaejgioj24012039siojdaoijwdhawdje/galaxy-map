import { describe, expect, it } from 'vitest';
import { cardName, FpsMeter, legendCounts } from './hud';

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
      real: '1,343,968 real stars shown',
      generated: '',
    });
    expect(legendCounts({ hyg: 109401, gaia: 0, generated: 45210 }).generated).toBe('45,210 invented stars nearby');
  });
  it('handles nothing loaded yet', () => {
    expect(legendCounts({ hyg: 0, gaia: 0, generated: 0 }).real).toBe('Loading stars…');
  });
});

describe('cardName', () => {
  it('leaves only the name of the graphics card', () => {
    expect(cardName('ANGLE (Intel, Intel(R) Arc(TM) Graphics (0x00007D55) Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe('Intel Arc Graphics');
    expect(cardName('Adreno (TM) 840')).toBe('Adreno 840');
  });
});
