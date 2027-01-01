import { describe, expect, it } from 'vitest';
import { STATION_AT, stationDir } from './stationSky';

describe('the Death Star over the Earth', () => {
  it('hangs low in the north-west, where the compass shows it', () => {
    const d = stationDir();
    expect(d.length()).toBeCloseTo(1);
    expect(d.y).toBeGreaterThan(0.1);
    expect(d.y).toBeLessThan(0.2);
    expect(Math.atan2(d.x, -d.z)).toBeCloseTo(STATION_AT);
  });
});
