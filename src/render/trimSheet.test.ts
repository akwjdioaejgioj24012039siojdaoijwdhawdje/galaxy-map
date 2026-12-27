import { BoxGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { drawSheet, onStrip, SHEET, STRIPS } from './trimSheet';

describe('trim sheet', () => {
  it('has seams, plates of different brightness, and no gaps or spikes', () => {
    const { height, tone } = drawSheet();
    expect(height.every((h) => Number.isFinite(h) && Math.abs(h) < 12)).toBe(true);
    expect(tone.every((t) => t >= 0 && t <= 1)).toBe(true);
    const plates = tone.subarray(0, (SHEET * SHEET) / 2);
    const seams = plates.reduce((n, t) => n + (t < 0.3 ? 1 : 0), 0) / plates.length;
    expect(seams).toBeGreaterThan(0.02);
    expect(seams).toBeLessThan(0.2);
  });
  it('lays a part on one strip only', () => {
    const uv = onStrip(new BoxGeometry(), 'vents', 0.5).getAttribute('uv');
    for (let i = 0; i < uv.count; i++) {
      expect(uv.getY(i)).toBeGreaterThan(STRIPS.vents[0]);
      expect(uv.getY(i)).toBeLessThan(STRIPS.vents[1]);
    }
  });
});
