import { describe, expect, it } from 'vitest';
import { STATION_AT, stationDir, stationFrom, stationOver } from './stationSky';

describe('the Death Star over the Earth', () => {
  it('hangs low in the north-west, where the compass shows it', () => {
    const d = stationDir();
    expect(d.length()).toBeCloseTo(1);
    expect(d.y).toBeGreaterThan(0.1);
    expect(d.y).toBeLessThan(0.2);
    expect(Math.atan2(d.x, -d.z)).toBeCloseTo(STATION_AT);
  });
  it('hangs over one place: seen there as asked, larger when you come closer, gone behind the globe', () => {
    const at = stationOver(28.6, 77.2);
    const here = stationFrom(at, 28.6, 77.2, 0);
    expect(here.dir.distanceTo(stationDir())).toBeLessThan(1e-6);
    expect(here.up).toBe(true);
    expect(stationFrom(at, 35, 71, 0).wide).toBeGreaterThan(here.wide * 1.5);
    expect(stationFrom(at, -30, -100, 0).up).toBe(false);
    expect((at.length() - 1) * 6371).toBeGreaterThan(300);
  });
});
