import { describe, expect, it } from 'vitest';
import { STYLES } from '../render/cityStyle';
import { plot } from '../render/townHouses';
import { bearing, COAST, distance, heightOf, Patch, placesNear } from './earth';
import { EARTH_PLACES } from './places';

const paris = { lat: 48.8584, lon: 2.2945 };
const london = { lat: 51.5007, lon: -0.1246 };

describe('the real Earth', () => {
  it('knows distances and directions', () => {
    expect(Math.abs(distance(paris, london) / 1000 - 341)).toBeLessThan(3);
    expect(Math.abs((bearing(paris, london) * 180) / Math.PI + 29)).toBeLessThan(3);
    expect(placesNear(london)[0].place.id).toBe('london');
  });

  it('lays a flat piece of land round a place and finds the way back, also across the date line', () => {
    for (const at of [paris, { lat: -33.9, lon: 151.2 }, { lat: 10, lon: 179.9 }]) {
      const p = new Patch(at);
      const g = p.geo(30000, -40000);
      expect(distance(at, g) / 1000).toBeCloseTo(50, 0);
      const [x, z] = p.local(g);
      expect(x).toBeCloseTo(30000, 0);
      expect(z).toBeCloseTo(-40000, 0);
    }
  });

  it('has the sea below 0 and land above, with no jump at the first hills', () => {
    expect(heightOf(60)).toBeLessThan(-100);
    expect(heightOf(COAST)).toBeCloseTo(0, 5);
    expect(heightOf(130)).toBeCloseTo(9, 5);
    expect(heightOf(255)).toBeGreaterThan(6500);
  });

  it('has a style of houses for every real place', () => {
    for (const p of EARTH_PLACES) expect(STYLES[p.id], p.id).toBeDefined();
  });

  it('spreads the numbers of plots evenly, also west and north of the middle', () => {
    let sum = 0;
    for (let x = -50; x < 50; x++)
      for (let y = -50; y < 50; y++) {
        const v = plot(x, y, 2);
        expect(v >= 0 && v < 1).toBe(true);
        sum += v;
      }
    expect(sum / 10000).toBeCloseTo(0.5, 1);
  });
});
