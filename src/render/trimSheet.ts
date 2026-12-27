import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat, type BufferGeometry, type Texture } from 'three';
import { mulberry32 } from '../gen/rng';

/** Side of the sheet in dots. It repeats along x; each strip of it is used by itself. */
export const SHEET = 1024;
const N = SHEET;

/** The strips, from .. to along y, 0..1. Plates and small plates also repeat along y. */
export const STRIPS = {
  /** big riveted plates, four rows */
  plates: [0, 0.5],
  /** small ones, four rows */
  small: [0.5, 0.75],
  /** slits that let heat out */
  vents: [0.75, 0.875],
  /** a band with rivets along both edges and a cable down the middle */
  band: [0.875, 1],
} as const;
export type Strip = keyof typeof STRIPS;

interface Relief {
  /** how high each dot stands, in dots */
  height: Float32Array;
  /** brightness of the paint, 0.4..1; less than 0.3 in a seam */
  tone: Float32Array;
}

/** Everything small that metal skin has, once: plates with seams and rivets, vents, bands. Ships and spacecraft all take their detail from here. */
export function drawSheet(): Relief {
  const r = mulberry32(77);
  const height = new Float32Array(N * N);
  const tone = new Float32Array(N * N).fill(0.8);
  const wrap = (x: number): number => ((x % N) + N) % N;
  const dent = (cx: number, cy: number, size: number, up: number): void => {
    const s = Math.ceil(size) + 1;
    for (let y = -s; y <= s; y++)
      for (let x = -s; x <= s; x++) {
        const d = Math.hypot(x, y) / size;
        if (d < 1) height[(cy + y) * N + wrap(cx + x)] += up * Math.sqrt(1 - d * d);
      }
  };
  const plates = (from: number, to: number, rows: number, wide: number, seam: number, rivets: number): void => {
    const tall = (to - from) / rows;
    for (let row = 0; row < rows; row++) {
      const cuts: number[] = [];
      for (let x = Math.floor(r() * wide); x < N - wide * 0.45; x += Math.round(wide * (0.55 + 0.9 * r()))) cuts.push(x);
      cuts.forEach((x0, i) => {
        const x1 = i + 1 < cuts.length ? cuts[i + 1] : cuts[0] + N;
        const [y0, y1] = [from + row * tall, from + (row + 1) * tall];
        const [shade, lift] = [0.62 + 0.38 * r(), 0.7 * r()];
        const hatch = r() < 0.16 && x1 - x0 > tall * 0.9;
        for (let y = y0; y < y1; y++)
          for (let x = x0; x < x1; x++) {
            const e = Math.min(x - x0, x1 - 1 - x, y - y0, y1 - 1 - y);
            const k = y * N + wrap(x);
            const edge = Math.min(1, e / seam);
            height[k] = lift + 2.2 * edge * edge * (3 - 2 * edge) - 2.2;
            tone[k] = e < seam * 0.75 ? 0.08 + 0.2 * (e / seam) : shade;
            // a lid let into the plate
            const q = Math.abs(e - tall * 0.2);
            if (hatch && q < seam * 0.6) {
              height[k] -= 1.3;
              tone[k] = 0.3;
            }
          }
        if (!rivets) return;
        for (let x = x0 + rivets; x < x1 - rivets / 2; x += rivets) for (const y of [y0 + rivets * 0.62, y1 - rivets * 0.62]) dent(Math.round(x), Math.round(y), 2.3, 1.5);
        for (let y = y0 + rivets * 1.6; y < y1 - rivets * 1.4; y += rivets) for (const x of [x0 + rivets * 0.62, x1 - rivets * 0.62]) dent(Math.round(x), Math.round(y), 2.3, 1.5);
      });
    }
  };
  plates(0, N / 2, 4, 210, 4, 13);
  plates(N / 2, (N * 3) / 4, 4, 92, 3, 0);
  for (let y = (N * 3) / 4; y < (N * 7) / 8; y++) {
    const v = y - (N * 3) / 4;
    for (let x = 0; x < N; x++) {
      const inside = v > 10 && v < N / 8 - 10 && x % 256 > 14 && x % 256 < 242;
      const slat = (v - 10) % 12;
      height[y * N + x] = inside ? slat * 0.34 - 2 : 0;
      tone[y * N + x] = inside ? 0.32 + 0.045 * slat : 0.82;
    }
  }
  const top = (N * 7) / 8;
  for (let y = top; y < N; y++) {
    const v = (y - top) / (N / 8);
    const c = Math.abs(v - 0.5) / 0.1;
    for (let x = 0; x < N; x++) {
      const k = y * N + x;
      const e = Math.min(v, 1 - v) * (N / 8);
      height[k] = (c < 1 ? 5 * Math.sqrt(1 - c * c) : 0) - (e < 3 ? 2 : 0) + (c < 1.25 && x % 128 < 9 ? 1.6 : 0);
      tone[k] = e < 2 ? 0.2 : c < 1 ? 0.55 : 0.8;
    }
  }
  for (let x = 8; x < N; x += 16) for (const v of [0.18, 0.82]) dent(x, top + Math.round((v * N) / 8), 2.6, 1.7);
  return { height, tone };
}

let sheet: DataTexture | null = null;
/** The sheet as a picture: which way each dot leans (as in any normal map), and its brightness in the fourth value. Made on first use, then shared. */
export function trimSheet(): Texture {
  if (sheet) return sheet;
  const { height, tone } = drawSheet();
  const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const k = y * N + x;
      const row = y * N;
      const dx = (height[row + ((x + N - 1) % N)] - height[row + ((x + 1) % N)]) * 0.35;
      const dy = (height[Math.max(0, y - 1) * N + x] - height[Math.min(N - 1, y + 1) * N + x]) * 0.35;
      const len = Math.hypot(dx, dy, 1);
      data[4 * k] = Math.round(127.5 + (127.5 * dx) / len);
      data[4 * k + 1] = Math.round(127.5 + (127.5 * dy) / len);
      data[4 * k + 2] = Math.round(127.5 + 127.5 / len);
      data[4 * k + 3] = Math.round(255 * tone[k]);
    }
  sheet = new DataTexture(data, N, N, RGBAFormat);
  sheet.wrapS = sheet.wrapT = RepeatWrapping;
  sheet.minFilter = LinearMipmapLinearFilter;
  sheet.magFilter = LinearFilter;
  sheet.generateMipmaps = true;
  sheet.anisotropy = 8;
  sheet.needsUpdate = true;
  return sheet;
}

/** Lay a part, whose own picture coordinates run from 0 to 1, on a strip of the sheet. `along`: how much of the strip's length it takes. */
export function onStrip(g: BufferGeometry, strip: Strip, along: number, start = 0): BufferGeometry {
  const uv = g.getAttribute('uv');
  const [a, b] = STRIPS[strip];
  for (let i = 0; i < uv.count; i++) uv.setXY(i, start + uv.getX(i) * along, a + 0.004 + (b - a - 0.008) * uv.getY(i));
  return g;
}

/** GLSL: the sheet at p, one strip high per unit of p.y. Needs uSheet. */
export const SHEET_GLSL = /* glsl */ `
uniform sampler2D uSheet;
vec4 sheetAt(vec2 p, float from, float tall) {
  vec2 k = vec2(1.0, tall);
  return textureGrad(uSheet, vec2(p.x, from + clamp(fract(p.y), 0.004, 0.996) * tall), dFdx(p) * k, dFdy(p) * k);
}
`;
