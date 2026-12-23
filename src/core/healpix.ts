import { equatorialToScene } from './coords';

/** Ring number of the lowest corner of each of the 12 base pixels, and its longitude in units of pi/4. */
const RING = [2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4];
const LON = [1, 3, 5, 7, 0, 2, 4, 6, 1, 3, 5, 7];
/** Gaia source ids start with the order-12 HEALPix number (nested) of where the star was first seen. */
const ORDER = 12;
const GAIA_SHIFT = 35n;

/** Centre (ra, dec in degrees) of a nested HEALPix pixel. */
export function healpixCentre(pix: number, order: number): [number, number] {
  const nside = 2 ** order;
  const face = Math.floor(pix / (nside * nside));
  let rest = pix % (nside * nside);
  let x = 0;
  let y = 0;
  for (let bit = 1; rest > 0; bit *= 2, rest = Math.floor(rest / 4)) {
    x += (rest % 2) * bit;
    y += (Math.floor(rest / 2) % 2) * bit;
  }
  const ring = RING[face] * nside - x - y - 1;
  let perQuarter = nside;
  let z = ((2 * nside - ring) * 2) / (3 * nside);
  let shift = (ring - nside) % 2 === 0 ? 0 : 1;
  if (ring < nside || ring > 3 * nside) {
    perQuarter = ring < nside ? ring : 4 * nside - ring;
    z = (1 - perQuarter ** 2 / (3 * nside * nside)) * (ring < nside ? 1 : -1);
    shift = 0;
  } else shift = (ring - nside) & 1;
  let along = (LON[face] * perQuarter + x - y + 1 + shift) / 2;
  if (along > 4 * perQuarter) along -= 4 * perQuarter;
  if (along < 1) along += 4 * perQuarter;
  const lon = ((along - (shift + 1) / 2) * Math.PI) / (2 * perQuarter);
  return [(lon * 180) / Math.PI, (Math.asin(z) * 180) / Math.PI];
}

/** Direction from the Sun of the star with this Gaia source id, good to about an arcminute. */
export function gaiaDirection(id: bigint): [number, number, number] {
  return equatorialToScene(...healpixCentre(Number(id >> GAIA_SHIFT), ORDER), 1);
}
