import { describe, expect, it } from 'vitest';
import { healpixCentre } from './healpix';

describe('healpixCentre', () => {
  // reference values from astropy_healpix
  it.each([
    [0, 1, 45, 19.47122], [1, 1, 67.5, 41.81031], [17, 1, 22.5, 0], [30, 1, 247.5, 0], [40, 1, 225, -66.44354], [47, 1, 315, -19.47122],
    [12345678, 12, 14.03684, 56.99473], [99999999, 12, 97.73438, 31.02836], [150000000, 12, 45.79102, -16.09203],
    [201326591, 12, 315, -0.00933], [33554431, 12, 135, 89.98858], [67108864, 12, 0, -41.7978], [134217800, 12, 69.54545, -89.87437],
  ])('pixel %i of order %i', (pix, order, ra, dec) => {
    const [a, d] = healpixCentre(pix, order);
    expect(((a - ra + 540) % 360) - 180).toBeCloseTo(0, 4);
    expect(d).toBeCloseTo(dec, 4);
  });
});
