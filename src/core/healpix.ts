import { equatorialToScene, sceneToEquatorial } from './coords';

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

/** A pixel by its place in its base pixel. */
interface Cell {
  x: number;
  y: number;
  face: number;
}

/** The order-12 pixel that holds this scene position, seen from the Sun. pipeline/healpix.py does the same sums. */
export function healpixCell(px: number, py: number, pz: number): Cell {
  const nside = 2 ** ORDER;
  const [ex, ey, ez] = sceneToEquatorial(px, py, pz);
  const z = ez / (Math.hypot(ex, ey, ez) || 1);
  let tt = (((Math.atan2(ey, ex) / (Math.PI / 2)) % 4) + 4) % 4;
  if (tt >= 4) tt = 0;
  if (Math.abs(z) <= 2 / 3) {
    const a = nside * (0.5 + tt);
    const b = nside * z * 0.75;
    const jp = Math.floor(a - b);
    const jm = Math.floor(a + b);
    const fp = Math.floor(jp / nside);
    const fm = Math.floor(jm / nside);
    return { face: fp === fm ? (fp % 4) + 4 : fp < fm ? fp % 4 : (fm % 4) + 8, x: jm % nside, y: nside - (jp % nside) - 1 };
  }
  const ntt = Math.min(3, Math.floor(tt));
  const tp = tt - ntt;
  const tmp = nside * Math.sqrt(3 * (1 - Math.abs(z)));
  const jp = Math.min(Math.floor(tp * tmp), nside - 1);
  const jm = Math.min(Math.floor((1 - tp) * tmp), nside - 1);
  return z >= 0 ? { face: ntt, x: nside - jm - 1, y: nside - jp - 1 } : { face: ntt + 8, x: jp, y: jm };
}

/** Nested number of a pixel. */
function pixelOf({ x, y, face }: Cell): number {
  let p = 0;
  for (let k = 0; k < ORDER; k++) p += (((x >> k) & 1) + 2 * ((y >> k) & 1)) * 4 ** k;
  return face * 4 ** ORDER + p;
}

const ELSEWHERE = 15;

/** Gaia source ids of the stars at `pos`, the first of which is star `from` of the pack. The pack (pipeline/healpix.py)
 *  leaves out what the position tells: it is a u32 count of exceptions, as many (u32 star, u32 pixel), then a u32 for each
 *  star, 28 bits of the id with, above them, which pixel around the one of the position it belongs to. */
export function unpackIds(pack: ArrayBuffer, from: number, pos: ArrayLike<number>): bigint[] {
  const dv = new DataView(pack);
  const odd = new Map<number, number>();
  const count = dv.getUint32(0, true);
  for (let i = 0; i < count; i++) odd.set(dv.getUint32(4 + i * 8, true), dv.getUint32(8 + i * 8, true));
  const start = 4 + count * 8;
  const out: bigint[] = [];
  for (let i = 0; i < pos.length / 3; i++) {
    const v = dv.getUint32(start + (from + i) * 4, true);
    const code = v >>> 28;
    let pix = odd.get(from + i) ?? 0;
    if (code !== ELSEWHERE) {
      const cell = healpixCell(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
      pix = pixelOf({ face: cell.face, x: cell.x + Math.floor(code / 3) - 1, y: cell.y + (code % 3) - 1 });
    }
    out.push((BigInt(pix) << GAIA_SHIFT) | (BigInt(v & 0xfffffff) << 7n));
  }
  return out;
}
