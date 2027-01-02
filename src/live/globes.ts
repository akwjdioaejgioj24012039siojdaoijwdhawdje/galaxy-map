import type { Sheet, Size } from './cog';

/** Where the real ground of the Moon and Mars comes from, for src/live/globeWorker.ts. Everything lies on public servers that any page may read. */

const sizes = (list: readonly (readonly [number, number, number, number])[]): Size[] => list.map(([w, h, at, len]) => ({ w, h, at, len }));

const MESA = 'https://planetarydems.s3.us-west-2.amazonaws.com/mars/mesa/v1';
/** Heights of all of Mars every 18 m, worked out from photos and laser measurements (MESA, CC BY 4.0). The file never changes, so its plan is kept here. */
const MARS_HEIGHTS: Sheet = {
  url: `${MESA}/dem/mesa_mars_dem_18m_v1.tif`, pack: 'deflate', kind: 'f32', steps: 3, none: -9000,
  sizes: sizes([
    [1185494, 592747, 616, 21456040], [592747, 296373, 32185652, 37549508], [296373, 148186, 40231752, 41575032], [148186, 74093, 42246988, 42583388], [74093, 37046, 42751904, 42836584],
    [37046, 18523, 42879244, 42900852], [18523, 9261, 42911976, 42917600], [9261, 4630, 42920732, 42922252], [4630, 2315, 42923328, 42923728],
  ]),
};
/** Photos of all of Mars, 6 m to a point (the Context Camera of the Mars Reconnaissance Orbiter). */
const MARS_PHOTO: Sheet = {
  url: `${MESA}/ctx_image/mesa_ctx_image_6m_v1.tif`, pack: 'deflate', kind: 'u8', steps: 2, none: 0,
  sizes: sizes([
    [3556482, 1778241, 616, 193071640], [1778241, 889120, 289608652, 337883356], [889120, 444560, 362021024, 374096648], [444560, 222280, 380134780, 383158900], [222280, 111140, 384671280, 385429920],
    [111140, 55570, 385809556, 385999652], [55570, 27785, 386095016, 386142976], [27785, 13892, 386167276, 386179596], [13892, 6946, 386186072, 386189208], [6946, 3473, 386191092, 386191876],
  ]),
};
/** The Moon, 100 m to a point (the wide camera of the Lunar Reconnaissance Orbiter). */
const MOON_PHOTO: Sheet = {
  url: 'https://astrogeo-ard.s3.us-west-2.amazonaws.com/moon/basemaps/lroc_wac_mosaic/lroc_wac_mosaic_global_303ppd_v3/lroc_wac_mosaic_global_303ppd_v3.tif', pack: 'lzw', kind: 'u8', steps: 1, none: -1,
  sizes: sizes([
    [244098, 122049, 2722, 914746], [122049, 61025, 1370758, 1600198], [61025, 30513, 1714918, 1772518], [30513, 15257, 1801318, 1815718], [15257, 7629, 1822918, 1826518], [7629, 3815, 1828318, 1829278],
  ]),
};
/** Heights of the Moon, a point about every 80 m at the equator (the laser of the same orbiter), as the US Geological Survey cut them up for the web. */
export const MOON_HEIGHTS = 'https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/cesium_terrains/Lunar_terrain.tar';

export type GlobeName = 'Moon' | 'Mars';
export interface Window_ { half: number; up: number; speed: number }
export interface Globe {
  name: GlobeName;
  /** m */
  radius: number;
  /** squares of heights round you, as in relief.ts: how fine, tiles along the side, points along a tile, and up to which height (m) and speed (m/s) they are worth it */
  relief: readonly { z: number; tiles: number; n: number; up: number; speed: number }[];
  /** photos of the ground, the finest first */
  windows: readonly Window_[];
  photo: Sheet;
  /** where the photo begins, in turns from 180 degrees west */
  west: number;
  /** null: the Moon's, which come in another form */
  heights: Sheet | null;
}

export const GLOBES: Record<GlobeName, Globe> = {
  Mars: {
    name: 'Mars', radius: 3396190, photo: MARS_PHOTO, heights: MARS_HEIGHTS, west: 0,
    relief: [{ z: 6, tiles: 3, n: 256, up: 1e9, speed: 1e9 }, { z: 8, tiles: 3, n: 256, up: 1e9, speed: 1e9 }, { z: 10, tiles: 3, n: 256, up: 22000, speed: 5000 }, { z: 12, tiles: 3, n: 256, up: 6000, speed: 1400 }],
    windows: [{ half: 5000, up: 4000, speed: 900 }, { half: 20000, up: 16000, speed: 3000 }, { half: 80000, up: 1e9, speed: 1e9 }, { half: 320000, up: 1e9, speed: 1e9 }],
  },
  Moon: {
    name: 'Moon', radius: 1737400, photo: MOON_PHOTO, heights: null, west: 0.5,
    relief: [{ z: 5, tiles: 3, n: 256, up: 1e9, speed: 1e9 }, { z: 7, tiles: 3, n: 256, up: 1e9, speed: 1e9 }, { z: 9, tiles: 3, n: 256, up: 15000, speed: 3000 }],
    windows: [{ half: 50000, up: 1e9, speed: 4000 }, { half: 200000, up: 1e9, speed: 1e9 }],
  },
};
