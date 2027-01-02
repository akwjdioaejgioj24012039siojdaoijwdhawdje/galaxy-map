import { DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, RedFormat, RepeatWrapping, RGBAFormat, UnsignedByteType } from 'three';
import { ICE_AGES, OLDEST, STEP } from '../core/ages';

/** Heights of the old continents and the ice, and how the ground moved (see pipeline/ages.py). */
export interface AgeMaps {
  /** 0..1, the shore at a half: old continents, then the ice age, then how thick its ice is */
  land: DataArrayTexture;
  moves: DataArrayTexture;
}
const [W, H, ACROSS] = [720, 360, 5];
const [MW, MH, MACROSS] = [90, 45, 12];
/** Longest move in the picture, in radians. */
export const REACH = 0.13;
const OLD = OLDEST / STEP + 1;
export const FIRST_ICE = OLD + ICE_AGES.length;

/** The dots of a picture, four bytes each, just as they are stored. */
async function dots(file: string): Promise<ImageData> {
  const r = await fetch(`data/ages/${file}`);
  if (!r.ok) throw new Error(`${file}: ${r.status}`);
  const pic = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const c = document.createElement('canvas');
  [c.width, c.height] = [pic.width, pic.height];
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(pic, 0, 0);
  pic.close();
  return g.getImageData(0, 0, c.width, c.height);
}

/** One picture of many maps to one layer each; `step` bytes of every dot are kept. */
function cut(from: ImageData, out: Uint8Array, first: number, count: number, w: number, h: number, across: number, step: number): void {
  for (let n = 0; n < count; n++) {
    const [x0, y0] = [(n % across) * w, Math.floor(n / across) * h];
    let o = (first + n) * w * h * step;
    // the texture starts in the south
    for (let y = h - 1; y >= 0; y--) {
      let i = ((y0 + y) * from.width + x0) * 4;
      for (let x = 0; x < w; x++, i += 4) for (let c = 0; c < step; c++) out[o++] = from.data[i + c];
    }
  }
}

let maps: Promise<AgeMaps> | null = null;
export function loadAges(): Promise<AgeMaps> {
  maps ??= (async () => {
    const [a, b, c, ice, go] = await Promise.all(['land-0.webp', 'land-1.webp', 'land-2.webp', 'ice.webp', 'moves.webp'].map(dots));
    const layers = FIRST_ICE + ICE_AGES.length;
    const heights = new Uint8Array(W * H * layers);
    [a, b, c].forEach((p, i) => cut(p, heights, i * 40, Math.min(40, OLD - i * 40), W, H, ACROSS, 1));
    cut(ice, heights, OLD, 2 * ICE_AGES.length, W, H, ACROSS, 1);
    const land = new DataArrayTexture(heights, W, H, layers);
    land.format = RedFormat;
    land.generateMipmaps = true;
    land.minFilter = LinearMipmapLinearFilter;
    const way = new Uint8Array(MW * MH * (OLD - 1) * 4);
    cut(go, way, 0, OLD - 1, MW, MH, MACROSS, 4);
    const moves = new DataArrayTexture(way, MW, MH, OLD - 1);
    moves.format = RGBAFormat;
    moves.minFilter = LinearFilter;
    for (const t of [land, moves]) {
      t.type = UnsignedByteType;
      t.magFilter = LinearFilter;
      t.wrapS = RepeatWrapping;
      t.unpackAlignment = 1;
      t.needsUpdate = true;
    }
    return { land, moves };
  })();
  maps.catch(() => (maps = null)); // the next visit tries again
  return maps;
}
