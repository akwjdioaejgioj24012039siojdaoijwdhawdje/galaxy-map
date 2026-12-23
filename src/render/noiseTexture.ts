import { Data3DTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat, UnsignedByteType } from 'three';
import { mulberry32 } from '../gen/rng';

const N = 64;
let texture: Data3DTexture | null = null;
let smooth: Data3DTexture | null = null;

/** Tileable value noise with `cells` cells across, added to `out`. */
function addNoise(out: Float32Array, cells: number, gain: number, rnd: () => number, ridged: boolean): void {
  const g = Float32Array.from({ length: cells ** 3 }, rnd);
  const lo = new Int32Array(N);
  const hi = new Int32Array(N);
  const f = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const x = (i / N) * cells;
    lo[i] = Math.floor(x);
    hi[i] = (lo[i] + 1) % cells;
    const t = x - lo[i];
    f[i] = t * t * (3 - 2 * t);
  }
  let k = 0;
  for (let z = 0; z < N; z++)
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++, k++) {
        const row = (zz: number, yy: number): number => {
          const o = (zz * cells + yy) * cells;
          return g[o + lo[x]] * (1 - f[x]) + g[o + hi[x]] * f[x];
        };
        const near = row(lo[z], lo[y]) * (1 - f[y]) + row(lo[z], hi[y]) * f[y];
        const far = row(hi[z], lo[y]) * (1 - f[y]) + row(hi[z], hi[y]) * f[y];
        const v = near * (1 - f[z]) + far * f[z];
        out[k] += gain * (ridged ? 1 - Math.abs(2 * v - 1) : v);
      }
}

/** A repeating 64³ noise volume, made once: smooth noise in r, b and a, ridges in g. Cheap to sample many times per
 *  pixel, unlike noise worked out in the shader. */
export function noiseVolume(): Data3DTexture {
  if (texture) return texture;
  const rnd = mulberry32(0x0b5e55ed);
  const data = new Uint8Array(N ** 3 * 4);
  for (let c = 0; c < 4; c++) {
    const a = new Float32Array(N ** 3);
    for (const [cells, gain] of c === 1 ? [[4, 0.5], [8, 0.3], [16, 0.2]] : [[4, 0.5], [8, 0.27], [16, 0.15], [32, 0.08]]) addNoise(a, cells, gain, rnd, c === 1);
    let min = Infinity;
    let max = -Infinity;
    for (const v of a) {
      if (v < min) min = v;
      if (v > max) max = v;
    }
    for (let i = 0; i < a.length; i++) data[i * 4 + c] = (255 * (a[i] - min)) / (max - min);
  }
  texture = new Data3DTexture(data, N, N, N);
  texture.format = RGBAFormat;
  texture.type = UnsignedByteType;
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.wrapS = texture.wrapT = texture.wrapR = RepeatWrapping;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}

/** The same volume with mipmaps, for ground seen from near and far at once. */
export function noiseVolumeSmooth(): Data3DTexture {
  if (smooth) return smooth;
  smooth = noiseVolume().clone();
  smooth.generateMipmaps = true;
  smooth.minFilter = LinearMipmapLinearFilter;
  smooth.needsUpdate = true;
  return smooth;
}
